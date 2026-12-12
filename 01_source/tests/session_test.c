/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file session_test.c @brief Drive real listener, byte transport and mailbox at event boundaries.
 */
#include "session_backend.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#define ESP_ERR_H
#include "session_under_test.inc"

static int64_t now_us, release_us;
static unsigned int closes, accepted, queued, reads, identifies, packets, owner_calls, cases;
static unsigned int events[6], owner_mode, queue_receives, frees, recoveries, state_errors,
    invalidates;
static int select_result, recv_result, sem_mode, send_mode;
static bool queue_ok, mutex_free, done_available, slow_work;
static jmp_buf listener_exit;
static jmp_buf owner_exit;
static gdb_packet_s packet;
static target_s target = {.driver = "STM32F4"};
target_s *cur_target;
bool gdb_target_running;

int64_t esp_timer_get_time(void)
{
    return now_us;
}
void vTaskDelay(uint32_t ticks)
{
    now_us += (int64_t)ticks * 1000;
    if (release_us >= 0 && now_us >= release_us)
        atomic_store(&debug_busy, false);
}
int socket(int family, int type, int protocol)
{
    (void)family;
    (void)type;
    (void)protocol;
    return 7;
}
int setsockopt(int fd, int level, int option, const void *value, size_t size)
{
    (void)fd;
    (void)level;
    (void)option;
    (void)value;
    (void)size;
    return 0;
}
int bind(int fd, const struct sockaddr *address, size_t size)
{
    (void)fd;
    (void)address;
    (void)size;
    return 0;
}
int listen(int fd, int backlog)
{
    (void)fd;
    (void)backlog;
    return 0;
}
int accept(int fd, void *address, void *size)
{
    (void)fd;
    (void)address;
    (void)size;
    if (accepted++ != 0U)
        longjmp(listener_exit, 1);
    return 88;
}
int close(int fd)
{
    (void)fd;
    ++closes;
    return 0;
}
int shutdown(int fd, int how)
{
    (void)fd;
    (void)how;
    return 0;
}
int select(int count, fd_set *read_set, void *write_set, void *error_set, struct timeval *timeout)
{
    (void)count;
    (void)read_set;
    (void)write_set;
    (void)error_set;
    (void)timeout;
    return select_result;
}
ssize_t recv(int fd, void *data, size_t size, int flags)
{
    (void)fd;
    (void)flags;
    if (recv_result > 0)
    {
        assert(size >= 3U);
        (void)memcpy(data, "abc", 3U);
    }
    if (recv_result < 0)
        errno = ECONNRESET;
    return recv_result;
}
ssize_t send(int fd, const void *data, size_t size, int flags)
{
    (void)fd;
    (void)data;
    (void)flags;
    if (send_mode == 1)
    {
        send_mode = 0;
        errno = EINTR;
        return -1;
    }
    if (send_mode == 2)
    {
        errno = ECONNRESET;
        return -1;
    }
    return size > 2U ? 2 : (ssize_t)size;
}
int xQueueSend(QueueHandle_t queue, const void *command, uint32_t timeout)
{
    (void)timeout;
    if (queue == startup_queue)
    {
        assert(*(const esp_err_t *)command == ESP_OK);
        return pdTRUE;
    }
    const debug_command_t *item = command;
    if (item->socket >= 0)
    {
        assert(atomic_load(&debug_busy));
        ++queued;
    }
    return queue_ok ? pdTRUE : pdFALSE;
}
int xQueueReceive(QueueHandle_t queue, void *command, uint32_t timeout)
{
    (void)timeout;
    assert(queue == command_queue);
    if (queue_receives++ != 0U)
        longjmp(owner_exit, 1);
    *(debug_command_t *)command = (debug_command_t){.socket = 77};
    return pdTRUE;
}
esp_err_t probe_port_init(void)
{
    return ESP_OK;
}
uint32_t probe_swd_get_frequency(void)
{
    return 400000U;
}
void probe_state_clock(uint32_t hz)
{
    assert(hz == 400000U);
}
void platform_max_frequency_set(uint32_t hz)
{
    (void)hz;
}
void vTaskDelete(void *task)
{
    (void)task;
    assert(false);
}
void probe_swd_drive(bool enabled)
{
    (void)enabled;
}
void probe_mem_ap_invalidate(void)
{
    ++invalidates;
}
void probe_mem_ap_release_scan(void)
{
}
void target_list_free(void)
{
    ++frees;
}
void gdb_set_noackmode(bool enabled)
{
    assert(!enabled);
}
void gdb_put_packet_error(uint8_t error)
{
    assert(error == 0xffU);
}
void probe_diagnostics_gdb_recovery(void)
{
    ++recoveries;
}
void probe_state_error(void)
{
    ++state_errors;
}
int xSemaphoreGive(SemaphoreHandle_t semaphore)
{
    if (semaphore == live_done)
        done_available = true;
    else
    {
        assert(semaphore == live_mutex);
        mutex_free = true;
    }
    return pdTRUE;
}
int xSemaphoreTake(SemaphoreHandle_t semaphore, uint32_t timeout)
{
    if (semaphore == live_mutex)
    {
        if (!mutex_free)
            return pdFALSE;
        mutex_free = false;
        return pdTRUE;
    }
    assert(semaphore == live_done);
    if (timeout != 0U && timeout != portMAX_DELAY)
    {
        if (sem_mode == 1)
            now_us += 10001;
        if (sem_mode == 2)
            now_us += 10000;
        if (sem_mode != 3)
            debug_live_process();
        if (sem_mode == 3 || slow_work)
            return pdFALSE;
    }
    if (done_available)
    {
        done_available = false;
        return pdTRUE;
    }
    return pdFALSE;
}
void probe_diagnostics_connection(probe_diagnostics_service_t service,
                                  probe_diagnostics_event_t event)
{
    assert(service == PROBE_DIAGNOSTICS_GDB);
    ++events[event];
}
void probe_diagnostics_gdb_transfer(uint32_t count, bool transmit)
{
    (void)count;
    (void)transmit;
}
void probe_diagnostics_gdb_packet(void)
{
    ++packets;
}
void probe_diagnostics_live_owner(uint64_t wait, uint64_t execution)
{
    (void)wait;
    (void)execution;
    ++owner_calls;
}
void probe_state_debug(bool connected, bool running, const char *driver)
{
    (void)connected;
    (void)running;
    (void)driver;
}
probe_memory_result_t probe_mem_ap_read(probe_memory_batch_t *value, bool standalone)
{
    (void)standalone;
    ++reads;
    assert(atomic_load(&live_state) == LIVE_RUNNING);
    assert(value != NULL);
    value->data[0] = 0x5aU;
    value->items[0].valid = true;
    if (slow_work)
        now_us += 20000;
    return PROBE_MEMORY_OK;
}
probe_memory_result_t probe_mem_ap_identify(probe_target_info_t *info, bool standalone)
{
    (void)standalone;
    ++identifies;
    info->signature_valid = true;
    return PROBE_MEMORY_OK;
}
void probe_mem_ap_refine_f1_map(void)
{
}
void target_halt_request(target_s *value)
{
    (void)value;
    gdb_target_running = false;
}
void gdb_poll_target(void)
{
    gdb_target_running = false;
}
const gdb_packet_s *gdb_packet_receive(void)
{
    if (owner_mode == 1U)
    {
        recv_result = 0;
        assert(gdb_if_getchar() == '\x04');
        packet = (gdb_packet_s){.size = 1U, .data = "\x04"};
    }
    return &packet;
}
void gdb_main(const gdb_packet_s *value)
{
    if (owner_mode == 2U)
    {
        owner_mode = 1U;
        raise_exception(EXCEPTION_ERROR, "injected backend failure");
    }
    if (value->data[0] == 'D')
        cur_target = NULL;
    else if (value->data[0] == 'v')
        cur_target = &target;
}
static void reset(void)
{
    now_us = 0;
    release_us = -1;
    closes = accepted = queued = reads = identifies = packets = owner_calls = 0U;
    owner_mode = queue_receives = frees = recoveries = state_errors = invalidates = 0U;
    (void)memset(events, 0, sizeof(events));
    select_result = 1;
    recv_result = 3;
    sem_mode = send_mode = 0;
    queue_ok = mutex_free = true;
    done_available = slow_work = false;
    atomic_store(&debug_busy, false);
    atomic_store(&debug_handoff_pending, false);
    atomic_store(&live_state, LIVE_IDLE);
    client_socket = -1;
    eot_pending = false;
    cur_target = NULL;
    gdb_target_running = false;
    target.flash_mode = false;
    live_safe_window = false;
    handshake_deadline_us = packet_deadline_us = 0;
    rx_index = rx_length = tx_length = 0U;
    command_queue = (void *)1;
    startup_queue = (void *)2;
    live_mutex = (void *)3;
    live_done = (void *)4;
}
static probe_memory_batch_t batch(void)
{
    probe_memory_batch_t value = {.count = 1U, .total = 4U};
    value.items[0] = (probe_memory_item_t){.address = UINT32_C(0x20000000), .length = 4U};
    return value;
}
static void listener_case(bool pending, int64_t release, bool queue_success)
{
    reset();
    atomic_store(&debug_busy, true);
    atomic_store(&debug_handoff_pending, pending);
    release_us = release;
    queue_ok = queue_success;
    if (setjmp(listener_exit) == 0)
        debug_listener(NULL);
    const bool released = pending && release >= 0 && release <= 200000;
    assert(queued == (released ? 1U : 0U));
    if (released && queue_success)
        assert(closes == 0U && atomic_load(&debug_busy));
    else
        assert(closes == 1U);
    if (released && !queue_success)
        assert(!atomic_load(&debug_busy) && events[PROBE_DIAGNOSTICS_HANDOFF_ERROR] == 1U);
    if (!released)
        assert(atomic_load(&debug_busy) && events[PROBE_DIAGNOSTICS_REJECT] == 1U);
    assert(now_us <= 200000);
    ++cases;
}
int main(void);
int main(void)
{
    const int64_t releases[] = {-1,    0,      1000,   49000,  50000, 51000,
                                79000, 125000, 199000, 200000, 201000};
    for (size_t i = 0U; i < sizeof(releases) / sizeof(releases[0]); ++i)
        for (unsigned int pending = 0U; pending < 2U; ++pending)
            for (unsigned int success = 0U; success < 2U; ++success)
                listener_case(pending != 0U, releases[i], success != 0U);
    reset();
    packet = (gdb_packet_s){.size = 10U, .data = "qSupported"};
    debug_poll();
    assert(atomic_load(&debug_handoff_pending));
    ++cases;
    packet = (gdb_packet_s){.size = 1U, .data = "v"};
    debug_poll();
    assert(!atomic_load(&debug_handoff_pending) && cur_target == &target);
    ++cases;
    packet = (gdb_packet_s){.size = 1U, .data = "D"};
    debug_poll();
    assert(atomic_load(&debug_handoff_pending) && cur_target == NULL);
    ++cases;
    for (unsigned int mode = 0U; mode < 5U; ++mode)
    {
        reset();
        probe_memory_batch_t value = batch();
        if (mode < 4U)
            sem_mode = (int)mode;
        else
            slow_work = true;
        const probe_memory_result_t result = probe_debug_live_read(&value);
        const bool success = mode == 0U || mode == 2U || mode == 4U;
        assert(result == (success ? PROBE_MEMORY_OK : PROBE_MEMORY_BUSY));
        assert(reads == (success ? 1U : 0U));
        if (success)
            assert(value.data[0] == 0x5aU && value.items[0].valid);
        assert(atomic_load(&live_state) == LIVE_IDLE && mutex_free);
        debug_live_process();
        assert(reads == (success ? 1U : 0U));
        ++cases;
    }
    for (unsigned int guard = 0U; guard < 3U; ++guard)
    {
        reset();
        probe_memory_batch_t value = batch();
        if (guard == 0U)
        {
            cur_target = &target;
            target.flash_mode = true;
            client_socket = 7;
        }
        else if (guard == 1U)
            assert(probe_debug_configuration_lock());
        else
            mutex_free = false;
        assert(probe_debug_live_read(&value) == PROBE_MEMORY_BUSY && reads == 0U);
        ++cases;
    }
    reset();
    probe_target_info_t info;
    assert(probe_debug_target_info(&info) == PROBE_MEMORY_OK && info.signature_valid);
    assert(identifies == 1U && owner_calls == 0U);
    ++cases;
    reset();
    assert(probe_debug_configuration_lock());
    assert(!probe_debug_configuration_lock());
    probe_debug_configuration_unlock();
    assert(probe_debug_configuration_lock());
    ++cases;
    for (unsigned int invalid = 0U; invalid < 5U; ++invalid)
    {
        reset();
        probe_memory_batch_t value = batch();
        if (invalid == 0U)
            value.count = 0U;
        if (invalid == 1U)
            value.items[0].length = 0U;
        if (invalid == 2U)
            value.items[0].length = 257U;
        if (invalid == 3U)
            value.items[0].offset = 4U;
        if (invalid == 4U)
            value.items[0].address = UINT32_MAX;
        assert(probe_debug_live_read(&value) == PROBE_MEMORY_BAD_REQUEST && reads == 0U);
        ++cases;
    }
    for (unsigned int terminal = 0U; terminal < 4U; ++terminal)
    {
        reset();
        client_socket = 7;
        rx_length = rx_index = 2U;
        tx_length = 2U;
        if (terminal == 0U)
            recv_result = 0;
        if (terminal == 1U)
            recv_result = -1;
        if (terminal == 2U)
        {
            handshake_deadline_us = 1;
            now_us = 1;
        }
        if (terminal == 3U)
        {
            packet_deadline_us = 1;
            now_us = 1;
        }
        assert(gdb_if_getchar() == '\x04');
        assert(client_socket == -1 && !eot_pending && rx_length == 0U && tx_length == 0U &&
               closes == 1U);
        ++cases;
    }
    reset();
    client_socket = 7;
    rx_length = rx_index = 2U;
    assert(gdb_if_getchar() == 'a' && gdb_if_getchar_to(0U) == 'b');
    ++cases;
    reset();
    client_socket = 7;
    live_safe_window = true;
    rx_buffer[0] = '$';
    rx_length = 1U;
    assert(gdb_if_getchar() == '$' && packet_deadline_us == INT64_C(5000000));
    ++cases;
    for (unsigned int mode = 0U; mode < 3U; ++mode)
    {
        reset();
        client_socket = 7;
        send_mode = (int)mode;
        gdb_if_putchar('x', false);
        gdb_if_putchar('y', false);
        gdb_if_putchar('z', true);
        assert(tx_length == 0U);
        assert((client_socket < 0) == (mode == 2U));
        ++cases;
    }
    for (unsigned int mode = 1U; mode <= 2U; ++mode)
    {
        reset();
        owner_mode = mode;
        atomic_store(&debug_busy, true);
        packet = (gdb_packet_s){.size = 10U, .data = "qSupported"};
        if (setjmp(owner_exit) == 0)
            debug_owner(NULL);
        assert(closes == 1U && events[PROBE_DIAGNOSTICS_OPEN] == 1U &&
               events[PROBE_DIAGNOSTICS_CLOSE] == 1U);
        assert(!atomic_load(&debug_busy) && !atomic_load(&debug_handoff_pending));
        assert(client_socket < 0 && !eot_pending && cur_target == NULL && invalidates == 2U);
        assert(recoveries == mode - 1U && state_errors == mode - 1U && frees == mode);
        assert(innermost_exception == NULL);
        ++cases;
    }
    assert(gdb_if_init() == 0);
    (void)printf("PASS production session: %u controlled ACK/FIN, reconnect, deadline, "
                 "cancellation, ownership and transport cases\n",
                 cases);
    return 0;
}
