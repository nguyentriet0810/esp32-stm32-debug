/*
 * SPDX-FileCopyrightText: 2026 Piotr Wasilewski
 * SPDX-FileCopyrightText: 2011 Black Sphere Technologies Ltd.
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 * TCP/GDB poll loop adapted from MCUViewer-probe at 02755f4.
 */
/**
 * @file probe_debug.c
 * @brief Single-owner GDB and SWD service.
 *
 * The core-0 listener transfers accepted sockets to a core-1 owner. Only that owner touches the
 * Black Magic Debug backend and the target GPIO.
 */
#include "probe_debug.h"
#include <errno.h>
#include <limits.h>
#include <stdatomic.h>
#include <stddef.h>
#include "driver/gpio.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_timer.h"
#include "lwip/sockets.h"
#include "sdkconfig.h"
#include "probe_state.h"
#include "probe_diagnostics.h"
#include "probe_port.h"
#include "general.h"
#include "exception.h"
#include "gdb_if.h"
#include "gdb_main.h"
#include "gdb_packet.h"
#include "target_internal.h"
#include "probe_mem_ap.h"
/** @brief Route socket handoff, clock changes and mailbox wakeups to one owner. */
typedef struct
{
    int socket;        /**< Client descriptor, -1 for a clock change or -2 to poll the mailbox. */
    uint32_t clock_hz; /**< Requested Hz, used only for the -1 command. */
} debug_command_t;
static QueueHandle_t command_queue;
static QueueHandle_t startup_queue;
/* Shared atomic reservation excludes concurrent GDB sessions and configuration changes. */
static atomic_bool debug_busy;
/* A control-only reply or detach may be followed immediately by a new client. */
static atomic_bool debug_handoff_pending;
/* One copied mailbox; only the owner changes RUNNING jobs or touches their SWD state. */
enum
{
    LIVE_IDLE,
    LIVE_PENDING,
    LIVE_RUNNING,
    LIVE_DONE
};
static atomic_int live_state;
static SemaphoreHandle_t live_mutex;
static SemaphoreHandle_t live_done;
static probe_memory_batch_t live_batch;
static probe_memory_result_t live_result;
static bool live_target_query;
static probe_target_info_t live_target_info;
static int64_t live_deadline_us;
static bool live_safe_window;
/* Owner-only protocol budgets; zero means inactive, independent of target run state. */
static int64_t handshake_deadline_us;
static int64_t packet_deadline_us;
static void debug_live_process(void);
/* The socket and all transport buffers below belong exclusively to the core-1 owner. */
static int client_socket = -1;
static bool eot_pending;
static uint8_t rx_buffer[1024];
static size_t rx_length;
static size_t rx_index;
static uint8_t tx_buffer[1024];
static size_t tx_length;
/**
 * @brief Close the owner-held socket, discard buffered bytes and signal end of transport.
 */
static void debug_disconnect(void)
{
    if (client_socket >= 0)
    {
        (void)shutdown(client_socket, SHUT_RDWR);
        (void)close(client_socket);
    }
    client_socket = -1;
    rx_length = 0U;
    rx_index = 0U;
    tx_length = 0U;
    eot_pending = true;
}
/**
 * @brief Wait for one TCP chunk and refill the owner-private receive buffer.
 * @param[in] timeout_ms Maximum select wait in milliseconds.
 * @return true when bytes were read; false on timeout, interruption or disconnect.
 * @note A terminal socket error closes the session and leaves an EOT for the backend.
 */
static bool debug_receive(uint32_t timeout_ms)
{
    bool received = false;
    const int64_t now = esp_timer_get_time();
    if ((client_socket >= 0) && (((handshake_deadline_us != 0) && (now >= handshake_deadline_us)) ||
                                 ((packet_deadline_us != 0) && (now >= packet_deadline_us))))
    {
        probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_PROTOCOL_TIMEOUT);
        debug_disconnect();
    }
    if (live_safe_window)
    {
        debug_live_process();
        if (timeout_ms > 5U)
        {
            timeout_ms = 5U;
        }
    }
    if (client_socket >= 0)
    {
        fd_set sockets;
        FD_ZERO(&sockets);
        FD_SET(client_socket, &sockets);
        struct timeval timeout = {.tv_sec = (time_t)(timeout_ms / 1000U),
                                  .tv_usec = (suseconds_t)((timeout_ms % 1000U) * 1000U)};
        const int ready = select(client_socket + 1, &sockets, NULL, NULL, &timeout);
        if (ready > 0)
        {
            const ssize_t count = recv(client_socket, rx_buffer, sizeof(rx_buffer), 0);
            if (count > 0)
            {
                probe_diagnostics_gdb_transfer((uint32_t)count, false);
                rx_length = (size_t)count;
                rx_index = 0U;
                received = true;
            }
            else
            {
                if (count < 0)
                {
                    probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_IO_ERROR);
                }
                debug_disconnect();
            }
        }
        else if ((ready < 0) && (errno != EINTR))
        {
            probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_IO_ERROR);
            debug_disconnect();
        }
    }
    return received;
}
/**
 * @brief Satisfy the BMD initialization hook; sockets are owned by the service tasks.
 * @return Zero; this hook does not allocate or open a transport.
 */
int gdb_if_init(void)
{
    return 0;
}
/**
 * @brief Read a buffered GDB byte, waiting while the session remains connected.
 * @return The next byte, or EOT (0x04) when the connection ends.
 * @note Core-1 owner only; consuming pending EOT lets the owner release the session.
 */
char gdb_if_getchar(void)
{
    while ((!eot_pending) && (rx_index >= rx_length) && (client_socket >= 0))
    {
        (void)debug_receive(1000U);
    }
    char value = '\x04';
    if (eot_pending)
    {
        eot_pending = false;
    }
    else if (rx_index < rx_length)
    {
        value = (char)rx_buffer[rx_index++];
        if (live_safe_window && (value == '$') && (packet_deadline_us == 0))
        {
            packet_deadline_us =
                esp_timer_get_time() + (int64_t)CONFIG_PROBE_FRAME_TIMEOUT_MS * INT64_C(1000);
        }
    }
    return value;
}
/**
 * @brief Read a GDB byte with a bounded receive wait.
 * @param[in] timeout Wait in milliseconds, clamped to INT32_MAX.
 * @return The next byte, EOT on disconnect, or (char)-1 when no byte is available.
 * @note Pending EOT remains set for the blocking receive path to consume.
 */
char gdb_if_getchar_to(uint32_t timeout)
{
    char value = (char)-1;
    if (eot_pending)
    {
        value = '\x04';
    }
    else
    {
        if ((rx_index >= rx_length) && (client_socket >= 0))
        {
            (void)debug_receive((timeout > (uint32_t)INT32_MAX) ? (uint32_t)INT32_MAX : timeout);
        }
        if (eot_pending)
        {
            value = '\x04';
        }
        else if (rx_index < rx_length)
        {
            value = (char)rx_buffer[rx_index++];
        }
    }
    return value;
}
/**
 * @brief Drain the owner-private transmit buffer to the connected socket.
 * @param[in] force Backend hint; this transport flushes identically for either value.
 * @note Handles partial writes and EINTR; a terminal send error disconnects the client.
 */
void gdb_if_flush(bool force)
{
    (void)force;
    size_t sent = 0U;
    while ((client_socket >= 0) && (sent < tx_length))
    {
        const ssize_t count = send(client_socket, &tx_buffer[sent], tx_length - sent, 0);
        if (count > 0)
        {
            probe_diagnostics_gdb_transfer((uint32_t)count, true);
            sent += (size_t)count;
        }
        else if ((count == 0) || (errno != EINTR))
        {
            probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_IO_ERROR);
            debug_disconnect();
        }
    }
    tx_length = 0U;
}
/**
 * @brief Buffer one GDB byte and flush on request or when the buffer is full.
 * @param[in] value Byte to send; ignored when no client is connected.
 * @param[in] flush True to send buffered output before returning.
 * @note Core-1 owner only; socket send may block up to its configured timeout.
 */
void gdb_if_putchar(char value, bool flush)
{
    if (client_socket >= 0)
    {
        tx_buffer[tx_length++] = (uint8_t)value;
        if (flush || (tx_length == sizeof(tx_buffer)))
        {
            gdb_if_flush(false);
        }
    }
}
/**
 * @brief Poll a running target, honor interrupt/EOT and dispatch the next RSP packet.
 */
static void debug_poll(void)
{
    while (gdb_target_running && (cur_target != NULL))
    {
        gdb_poll_target();
        debug_live_process();
        if (gdb_target_running && (cur_target != NULL))
        {
            const char command = gdb_if_getchar_to(0U);
            if ((command == '\x03') || (command == '\x04'))
            {
                target_halt_request(cur_target);
            }
            vTaskDelay(1U);
        }
    }
    /* While waiting for a packet the backend is idle. Close this window before
     * dispatch so a nested ACK wait cannot interleave SWD reads with a Flash write. */
    live_safe_window = true;
    const gdb_packet_s *packet = gdb_packet_receive();
    live_safe_window = false;
    handshake_deadline_us = 0;
    packet_deadline_us = 0;
    bool detaching = false;
    if ((packet->size > 0U) && (packet->data[0] != '\x04'))
    {
        probe_diagnostics_gdb_packet();
        detaching = (packet->data[0] == 'D') && ((packet->size == 1U) || (packet->data[1] == ';'));
        atomic_store(&debug_handoff_pending, detaching || (cur_target == NULL));
    }
    gdb_main(packet);
    if ((cur_target != NULL) && !detaching)
    {
        atomic_store(&debug_handoff_pending, false);
    }
    probe_mem_ap_refine_f1_map();
    probe_state_debug(client_socket >= 0, gdb_target_running,
                      (cur_target != NULL) ? cur_target->driver : "");
}
/**
 * @brief Own SWD GPIO, backend state and each accepted GDB session on core 1.
 * @param[in] context Unused FreeRTOS task argument.
 * @note Publishes GPIO initialization before accepting work. BMD exception recovery stays
 *       inside this task so non-local jumps never cross project locks or task boundaries.
 */
static void debug_owner(void *context)
{
    (void)context;
    esp_err_t result = probe_port_init();
#if CONFIG_PROBE_NRST_GPIO >= 0
    if (result == ESP_OK)
    {
        (void)gpio_set_level((gpio_num_t)CONFIG_PROBE_NRST_GPIO, 1U);
        const gpio_config_t reset = {.pin_bit_mask = UINT64_C(1) << CONFIG_PROBE_NRST_GPIO,
                                     .mode = GPIO_MODE_INPUT_OUTPUT_OD,
                                     .pull_up_en = GPIO_PULLUP_ENABLE,
                                     .pull_down_en = GPIO_PULLDOWN_DISABLE,
                                     .intr_type = GPIO_INTR_DISABLE};
        result = gpio_config(&reset);
    }
#endif
    /* Publish the real GPIO initialization result before the listener may start. */
    (void)xQueueSend(startup_queue, &result, portMAX_DELAY);
    if (result != ESP_OK)
    {
        ESP_LOGE("probe_debug", "SWD init failed: %s", esp_err_to_name(result));
        probe_state_error();
        vTaskDelete(NULL);
    }
    probe_state_clock(probe_swd_get_frequency());
    for (;;)
    {
        debug_command_t command = {.socket = -1, .clock_hz = 0U};
        if (xQueueReceive(command_queue, &command, portMAX_DELAY) == pdTRUE)
        {
            if (command.socket == -2)
            {
                debug_live_process();
            }
            else if (command.socket < 0)
            {
                platform_max_frequency_set(command.clock_hz);
            }
            else
            {
                probe_mem_ap_invalidate();
                atomic_store(&debug_handoff_pending, false);
                client_socket = command.socket;
                rx_length = 0U;
                rx_index = 0U;
                tx_length = 0U;
                eot_pending = false;
                handshake_deadline_us =
                    esp_timer_get_time() +
                    (int64_t)CONFIG_PROBE_GDB_CONNECT_TIMEOUT_MS * INT64_C(1000);
                packet_deadline_us = 0;
                /* Each RSP client negotiates acknowledgements independently of the last client. */
                gdb_set_noackmode(false);
                probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_OPEN);
                probe_state_debug(true, false, "");
                ESP_LOGI("probe_debug", "GDB session opened");
                while ((client_socket >= 0) || eot_pending)
                {
                    /* BMD-001: upstream non-local recovery, confined to this owner. */
                    TRY(EXCEPTION_ALL)
                    {
                        debug_poll();
                    }
                    CATCH()
                    {
                    default:
                        live_safe_window = false;
                        handshake_deadline_us = 0;
                        packet_deadline_us = 0;
                        gdb_put_packet_error(0xffU);
                        target_list_free();
                        cur_target = NULL;
                        gdb_target_running = false;
                        probe_state_error();
                        probe_diagnostics_gdb_recovery();
                        ESP_LOGW("probe_debug", "Target error recovered");
                        break;
                    }
                }
                /* Cleanup needs the scan list. Keep the reservation until pins are released. */
                probe_mem_ap_release_scan();
                target_list_free();
                cur_target = NULL;
                gdb_target_running = false;
                probe_swd_drive(false);
                probe_mem_ap_invalidate();
                probe_state_debug(false, false, "");
                probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_CLOSE);
                atomic_store(&debug_busy, false);
                atomic_store(&debug_handoff_pending, false);
                ESP_LOGI("probe_debug", "GDB session closed");
            }
        }
    }
}
/**
 * @brief Accept TCP clients on core 0 and transfer exclusive session ownership.
 * @param[in] context Unused FreeRTOS task argument.
 * @note Rejects competing clients and closes sockets whose queue handoff fails.
 */
static void debug_listener(void *context)
{
    (void)context;
    int listener = -1;
    while (listener < 0)
    {
        listener = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
        if (listener >= 0)
        {
            const int one = 1;
            (void)setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
            const struct sockaddr_in address = {.sin_family = AF_INET,
                                                .sin_port = htons(CONFIG_PROBE_GDB_PORT),
                                                .sin_addr.s_addr = htonl(INADDR_ANY)};
            if ((bind(listener, (const struct sockaddr *)&address, sizeof(address)) != 0) ||
                (listen(listener, 2) != 0))
            {
                (void)close(listener);
                listener = -1;
            }
        }
        if (listener < 0)
        {
            vTaskDelay(pdMS_TO_TICKS(1000U));
        }
    }
    ESP_LOGI("probe_debug", "GDB ready on TCP %d", CONFIG_PROBE_GDB_PORT);
    for (;;)
    {
        const int socket_fd = accept(listener, NULL, NULL);
        if (socket_fd >= 0)
        {
            bool expected = false;
            bool reserved = atomic_compare_exchange_strong(&debug_busy, &expected, true);
            if (!reserved && atomic_load(&debug_handoff_pending))
            {
                /* Control-only and detach clients can reconnect while their ACK/FIN
                 * is still being consumed by core 1. Attached sessions remain exclusive.
                 * Never steal the old socket/backend or admit two owners; a retained
                 * control session is rejected after this bounded handoff window. */
                /* LAN RTT/FIN spikes exceeded 50 ms during real immediate reconnect.
                 * Wait at most 200 ms for normal owner release; never preempt it. */
                const int64_t deadline = esp_timer_get_time() + INT64_C(200000);
                while (!reserved && (esp_timer_get_time() < deadline))
                {
                    vTaskDelay(1U);
                    expected = false;
                    reserved = atomic_compare_exchange_strong(&debug_busy, &expected, true);
                }
            }
            if (reserved)
            {
                const int one = 1;
                const int idle = 5;
                const int interval = 2;
                const int count = 3;
                const struct timeval send_timeout = {.tv_sec = 5, .tv_usec = 0};
                (void)setsockopt(socket_fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
                (void)setsockopt(socket_fd, SOL_SOCKET, SO_KEEPALIVE, &one, sizeof(one));
                (void)setsockopt(socket_fd, IPPROTO_TCP, TCP_KEEPIDLE, &idle, sizeof(idle));
                (void)setsockopt(socket_fd, IPPROTO_TCP, TCP_KEEPINTVL, &interval,
                                 sizeof(interval));
                (void)setsockopt(socket_fd, IPPROTO_TCP, TCP_KEEPCNT, &count, sizeof(count));
                (void)setsockopt(socket_fd, SOL_SOCKET, SO_SNDTIMEO, &send_timeout,
                                 sizeof(send_timeout));
                const debug_command_t command = {.socket = socket_fd, .clock_hz = 0U};
                if (xQueueSend(command_queue, &command, 0U) != pdTRUE)
                {
                    probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB,
                                                 PROBE_DIAGNOSTICS_HANDOFF_ERROR);
                    (void)close(socket_fd);
                    atomic_store(&debug_busy, false);
                }
            }
            else
            {
                probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_REJECT);
                (void)close(socket_fd);
                ESP_LOGW("probe_debug", "Second client rejected: busy");
            }
        }
        else
        {
            vTaskDelay(pdMS_TO_TICKS(100U));
        }
    }
}
/**
 * @brief Allocate command queues, await SWD initialization and launch the TCP listener.
 */
esp_err_t probe_debug_start(void)
{
    command_queue = xQueueCreate(4U, sizeof(debug_command_t));
    startup_queue = xQueueCreate(1U, sizeof(esp_err_t));
    live_mutex = xSemaphoreCreateMutex();
    live_done = xSemaphoreCreateBinary();
    esp_err_t result = ((command_queue == NULL) || (startup_queue == NULL) ||
                        (live_mutex == NULL) || (live_done == NULL))
                           ? ESP_ERR_NO_MEM
                           : ESP_OK;
    if (result == ESP_OK)
    {
        if (xTaskCreatePinnedToCore(debug_owner, "swd_owner", 16384U, NULL, 5U, NULL, 1) != pdPASS)
        {
            result = ESP_ERR_NO_MEM;
        }
    }
    if (result == ESP_OK)
    {
        if (xQueueReceive(startup_queue, &result, pdMS_TO_TICKS(5000U)) != pdTRUE)
        {
            result = ESP_ERR_TIMEOUT;
        }
    }
    if (result == ESP_OK)
    {
        if (xTaskCreatePinnedToCore(debug_listener, "gdb_accept", 4096U, NULL, 3U, NULL, 0) !=
            pdPASS)
        {
            result = ESP_ERR_NO_MEM;
        }
    }
    return result;
}
/**
 * @brief Validate and enqueue a clock request while the debug service is idle.
 */
esp_err_t probe_debug_set_clock(uint32_t hz)
{
    esp_err_t result = ESP_ERR_INVALID_ARG;
    if ((hz >= 1000U) && (hz <= 8000000U) && (command_queue != NULL))
    {
        if (atomic_load(&debug_busy))
        {
            result = ESP_ERR_INVALID_STATE;
        }
        else
        {
            const debug_command_t command = {.socket = -1, .clock_hz = hz};
            result = (xQueueSend(command_queue, &command, 0U) == pdTRUE) ? ESP_OK : ESP_ERR_TIMEOUT;
        }
    }
    return result;
}
/**
 * @brief Read reservation state without touching the backend or acquiring ownership.
 */
bool probe_debug_is_busy(void)
{
    return atomic_load(&debug_busy);
}
/** @brief Claim only fresh jobs at owner-defined safe boundaries. */
static void debug_live_process(void)
{
    int expected = LIVE_PENDING;
    if (atomic_compare_exchange_strong(&live_state, &expected, LIVE_RUNNING))
    {
        if ((esp_timer_get_time() > live_deadline_us) ||
            ((client_socket < 0) && atomic_load(&debug_busy)) ||
            ((cur_target != NULL) && cur_target->flash_mode))
        {
            live_result = PROBE_MEMORY_BUSY;
        }
        else
        {
            if (live_target_query)
            {
                live_result = probe_mem_ap_identify(&live_target_info, client_socket < 0);
            }
            else
            {
                const int64_t started = esp_timer_get_time();
                live_result = probe_mem_ap_read(&live_batch, client_socket < 0);
                probe_diagnostics_live_owner(
                    (uint64_t)(started - (live_deadline_us - INT64_C(10000))),
                    (uint64_t)(esp_timer_get_time() - started));
            }
        }
        atomic_store(&live_state, LIVE_DONE);
        (void)xSemaphoreGive(live_done);
    }
}

/** @brief Submit one copied job; cancellation and completion share one mailbox policy. */
static probe_memory_result_t debug_live_submit(probe_memory_batch_t *batch,
                                               probe_target_info_t *info)
{
    if ((batch == NULL) == (info == NULL))
    {
        return PROBE_MEMORY_BAD_REQUEST;
    }
    probe_memory_result_t result = PROBE_MEMORY_BUSY;
    if ((live_mutex != NULL) && (xSemaphoreTake(live_mutex, 0U) == pdTRUE))
    {
        (void)xSemaphoreTake(live_done, 0U);
        live_target_query = info != NULL;
        if (info != NULL)
        {
            live_target_info = (probe_target_info_t){0};
        }
        else if (batch != NULL)
        {
            live_batch = *batch;
            for (size_t index = 0U; index < live_batch.count; ++index)
            {
                live_batch.items[index].valid = false;
            }
        }
        live_deadline_us = esp_timer_get_time() + INT64_C(10000);
        atomic_store(&live_state, LIVE_PENDING);
        /* The queue wakes an idle owner. An active GDB loop also polls the mailbox,
         * so a delayed wakeup must check the current state before doing any work. */
        const debug_command_t wake = {.socket = -2, .clock_hz = 0U};
        (void)xQueueSend(command_queue, &wake, 0U);
        if (xSemaphoreTake(live_done, pdMS_TO_TICKS(10U)) != pdTRUE)
        {
            int expected = LIVE_PENDING;
            if (!atomic_compare_exchange_strong(&live_state, &expected, LIVE_IDLE))
            {
                /* Claimed work owns the mailbox until completion, even after 10 ms. */
                (void)xSemaphoreTake(live_done, portMAX_DELAY);
            }
        }
        if (atomic_load(&live_state) == LIVE_DONE)
        {
            result = live_result;
            if (info != NULL)
            {
                *info = live_target_info;
            }
            else if (batch != NULL)
            {
                *batch = live_batch;
            }
        }
        atomic_store(&live_state, LIVE_IDLE);
        (void)xSemaphoreGive(live_mutex);
    }
    return result;
}

/** @brief Validate target spans and local offsets before copying the batch to core 1. */
probe_memory_result_t probe_debug_live_read(probe_memory_batch_t *batch)
{
    probe_memory_result_t result = PROBE_MEMORY_BAD_REQUEST;
    if ((batch != NULL) && (batch->count > 0U) && (batch->count <= PROBE_MEMORY_MAX_ITEMS) &&
        (batch->total <= PROBE_MEMORY_MAX_BYTES))
    {
        bool valid = true;
        for (size_t index = 0U; index < batch->count; ++index)
        {
            const probe_memory_item_t *item = &batch->items[index];
            if ((item->length == 0U) || (item->length > PROBE_MEMORY_MAX_ITEM_BYTES) ||
                ((size_t)item->offset + item->length > batch->total) ||
                ((uint64_t)item->address + item->length > UINT64_C(0x100000000)))
            {
                valid = false;
            }
        }
        if (valid)
        {
            result = debug_live_submit(batch, NULL);
        }
    }
    return result;
}
/**
 * @brief Submit a copied identity job using the shared cancellation policy.
 */
probe_memory_result_t probe_debug_target_info(probe_target_info_t *info)
{
    probe_memory_result_t result = PROBE_MEMORY_BAD_REQUEST;
    if (info != NULL)
    {
        *info = (probe_target_info_t){0};
        result = debug_live_submit(NULL, info);
    }
    return result;
}

/** @brief Atomically reserve the same idle flag used by incoming GDB sessions. */
bool probe_debug_configuration_lock(void)
{
    bool expected = false;
    return atomic_compare_exchange_strong(&debug_busy, &expected, true);
}
/**
 * @brief Release a successfully acquired configuration reservation.
 */
void probe_debug_configuration_unlock(void)
{
    atomic_store(&debug_busy, false);
}
