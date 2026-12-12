/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_live_watch.c @brief Bounded, single-client NDJSON service on core 0. */
#include "probe_live_watch.h"
#include <errno.h>
#include <stdatomic.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "sdkconfig.h"
#include "probe_debug.h"
#include "probe_diagnostics.h"
#include "probe_live_protocol.h"

static atomic_bool service_ready;
static atomic_bool client_owned;
static QueueHandle_t client_queue;
static int listener = -1;
/* These buffers belong only to the single client worker, never to the listener or SWD task. */
static char request_line[PROBE_LIVE_MAX_LINE_BYTES];
static char response_line[PROBE_LIVE_MAX_LINE_BYTES + 1U];
static probe_memory_batch_t request_batch;

/** @brief Handle partial TCP writes until the response is complete or the link fails. */
static bool live_send(int descriptor, size_t length)
{
    size_t sent = 0U;
    while (sent < length)
    {
        const ssize_t count = send(descriptor, &response_line[sent], length - sent, 0);
        if (count > 0)
        {
            sent += (size_t)count;
        }
        else if ((count == 0) || (errno != EINTR))
        {
            break;
        }
    }
    if (sent != length)
    {
        probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE, PROBE_DIAGNOSTICS_IO_ERROR);
    }
    return sent == length;
}

/** @brief Classify the completed frame without coupling diagnostics to the wire protocol. */
static void live_record(probe_live_op_t op, probe_memory_result_t result, bool oversized,
                        uint64_t elapsed_us)
{
    probe_diagnostics_live_result_t outcome = PROBE_DIAGNOSTICS_READ_BAD_REQUEST;
    uint32_t valid = 0U;
    uint32_t invalid = 0U;
    uint32_t bytes = 0U;
    if (op == PROBE_LIVE_PING)
    {
        outcome = PROBE_DIAGNOSTICS_PING;
    }
    else if (op == PROBE_LIVE_INVALID)
    {
        outcome = PROBE_DIAGNOSTICS_INVALID;
    }
    else
    {
        switch (result)
        {
        case PROBE_MEMORY_OK:
            outcome = PROBE_DIAGNOSTICS_READ_OK;
            for (size_t index = 0U; index < request_batch.count; ++index)
            {
                if (request_batch.items[index].valid)
                {
                    ++valid;
                    bytes += request_batch.items[index].length;
                }
                else
                {
                    ++invalid;
                }
            }
            break;
        case PROBE_MEMORY_BUSY:
            outcome = PROBE_DIAGNOSTICS_READ_BUSY;
            break;
        case PROBE_MEMORY_SLEEP:
            outcome = PROBE_DIAGNOSTICS_READ_SLEEP;
            break;
        case PROBE_MEMORY_NO_TARGET:
            outcome = PROBE_DIAGNOSTICS_READ_NO_TARGET;
            break;
        case PROBE_MEMORY_FAULT:
            outcome = PROBE_DIAGNOSTICS_READ_FAULT;
            break;
        default:
            break;
        }
    }
    probe_diagnostics_live_result(outcome, oversized, valid, invalid, bytes, elapsed_us);
}

/** @brief Submit only valid read operations to SWD and reply once per input line. */
static bool live_line(int descriptor, size_t length, bool oversized)
{
    const probe_live_op_t op =
        oversized ? PROBE_LIVE_INVALID : probe_live_parse(request_line, length, &request_batch);
    const int64_t started = esp_timer_get_time();
    const probe_memory_result_t result =
        (op == PROBE_LIVE_READ) ? probe_debug_live_read(&request_batch) : PROBE_MEMORY_BAD_REQUEST;
    live_record(op, result, oversized, (uint64_t)(esp_timer_get_time() - started));
    const uint32_t timestamp = (uint32_t)((uint64_t)esp_timer_get_time() / UINT64_C(1000));
    const size_t count = probe_live_encode(op, result, &request_batch, timestamp, response_line,
                                           sizeof(response_line));
    return (count > 0U) && live_send(descriptor, count);
}

/** @brief Assemble newline-delimited frames across arbitrary TCP receive boundaries. */
static void live_client(void *context)
{
    (void)context;
    for (;;)
    {
        int descriptor = -1;
        if (xQueueReceive(client_queue, &descriptor, portMAX_DELAY) == pdTRUE)
        {
            probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE, PROBE_DIAGNOSTICS_OPEN);
            size_t used = 0U;
            bool oversized = false;
            bool connected = true;
            int64_t last_input = esp_timer_get_time();
            int64_t frame_deadline = 0;
            while (connected)
            {
                char chunk[512];
                const ssize_t count = recv(descriptor, chunk, sizeof(chunk), 0);
                /* Check after recv as well as between frames: a late newline must not
                 * rescue a frame whose absolute assembly budget has already expired. */
                if ((frame_deadline != 0) && (esp_timer_get_time() >= frame_deadline))
                {
                    probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE,
                                                 PROBE_DIAGNOSTICS_PROTOCOL_TIMEOUT);
                    break;
                }
                if (count > 0)
                {
                    last_input = esp_timer_get_time();
                    for (size_t index = 0U; (index < (size_t)count) && connected; ++index)
                    {
                        if (chunk[index] == '\n')
                        {
                            connected = live_line(descriptor, used, oversized);
                            used = 0U;
                            oversized = false;
                            frame_deadline = 0;
                        }
                        else if (used < sizeof(request_line) - 1U)
                        {
                            /* Later bytes refresh idle time only, never this deadline. */
                            if (frame_deadline == 0)
                            {
                                frame_deadline =
                                    esp_timer_get_time() +
                                    (int64_t)CONFIG_PROBE_FRAME_TIMEOUT_MS * INT64_C(1000);
                            }
                            request_line[used++] = chunk[index];
                        }
                        else
                        {
                            /* Discard to newline so a suffix cannot become a command. */
                            oversized = true;
                        }
                    }
                }
                else if (count == 0)
                {
                    connected = false;
                }
                else if ((errno != EAGAIN) && (errno != EWOULDBLOCK) && (errno != EINTR) &&
                         (errno != ETIMEDOUT))
                {
                    probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE,
                                                 PROBE_DIAGNOSTICS_IO_ERROR);
                    connected = false;
                }
                else if (esp_timer_get_time() - last_input > INT64_C(30000000))
                {
                    probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE,
                                                 PROBE_DIAGNOSTICS_IDLE_TIMEOUT);
                    connected = false;
                }
                /* Keep yielding during traffic, but release the slot immediately on FIN/error. */
                if (connected)
                {
                    vTaskDelay(1U);
                }
            }
            (void)shutdown(descriptor, SHUT_RDWR);
            (void)close(descriptor);
            probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE, PROBE_DIAGNOSTICS_CLOSE);
            atomic_store(&client_owned, false);
        }
    }
}

/** @brief Reserve the single worker before handing off an accepted descriptor. */
static void live_accept(void *context)
{
    (void)context;
    for (;;)
    {
        const int descriptor = accept(listener, NULL, NULL);
        if (descriptor >= 0)
        {
            bool reserved = false;
            for (unsigned int attempt = 0U; (attempt < 3U) && !reserved; ++attempt)
            {
                bool expected = false;
                reserved = atomic_compare_exchange_strong(&client_owned, &expected, true);
                if (!reserved && (attempt < 2U))
                {
                    /* A sequential ping/read client can reconnect before the worker has
                     * consumed the preceding FIN. Give that cleanup up to 20 ms;
                     * an actually concurrent client is still rejected. */
                    vTaskDelay(pdMS_TO_TICKS(10U));
                }
            }
            if (reserved)
            {
                const int one = 1;
                const struct timeval timeout = {.tv_sec = 1, .tv_usec = 0};
                (void)setsockopt(descriptor, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
                (void)setsockopt(descriptor, SOL_SOCKET, SO_KEEPALIVE, &one, sizeof(one));
                (void)setsockopt(descriptor, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
                (void)setsockopt(descriptor, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
                if (xQueueSend(client_queue, &descriptor, 0U) != pdTRUE)
                {
                    probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE,
                                                 PROBE_DIAGNOSTICS_HANDOFF_ERROR);
                    (void)close(descriptor);
                    atomic_store(&client_owned, false);
                }
            }
            else
            {
                probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE, PROBE_DIAGNOSTICS_REJECT);
                (void)close(descriptor);
            }
        }
        else
        {
            vTaskDelay(pdMS_TO_TICKS(100U));
        }
    }
}

/** @brief Read the capability flag without taking the client slot. */
bool probe_live_watch_ready(void)
{
    return atomic_load(&service_ready);
}

/** @brief Publish readiness only after the worker and listener both exist. */
esp_err_t probe_live_watch_start(void)
{
    if (listener >= 0)
    {
        return ESP_ERR_INVALID_STATE;
    }
    listener = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    esp_err_t result = (listener >= 0) ? ESP_OK : ESP_FAIL;
    const struct sockaddr_in address = {.sin_family = AF_INET,
                                        .sin_port = htons(CONFIG_PROBE_LIVE_WATCH_PORT),
                                        .sin_addr.s_addr = htonl(INADDR_ANY)};
    if (result == ESP_OK)
    {
        const int one = 1;
        (void)setsockopt(listener, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
        if ((bind(listener, (const struct sockaddr *)&address, sizeof(address)) != 0) ||
            (listen(listener, 2) != 0))
        {
            result = ESP_FAIL;
        }
    }
    TaskHandle_t worker = NULL;
    if (result == ESP_OK)
    {
        client_queue = xQueueCreate(1U, sizeof(int));
        if ((client_queue == NULL) || (xTaskCreatePinnedToCore(live_client, "live_watch", 4096U,
                                                               NULL, 2U, &worker, 0) != pdPASS))
        {
            result = ESP_ERR_NO_MEM;
        }
    }
    if (result == ESP_OK)
    {
        if (xTaskCreatePinnedToCore(live_accept, "live_accept", 3072U, NULL, 2U, NULL, 0) != pdPASS)
        {
            result = ESP_ERR_NO_MEM;
        }
    }
    if (result != ESP_OK)
    {
        if (worker != NULL)
        {
            vTaskDelete(worker);
        }
        if (client_queue != NULL)
        {
            vQueueDelete(client_queue);
            client_queue = NULL;
        }
        if (listener >= 0)
        {
            (void)close(listener);
            listener = -1;
        }
    }
    else
    {
        atomic_store(&service_ready, true);
        probe_debug_publish_live_watch(true);
        ESP_LOGI("probe_live_watch", "Live Watch MEM-AP ready on TCP %d",
                 CONFIG_PROBE_LIVE_WATCH_PORT);
    }
    return result;
}
