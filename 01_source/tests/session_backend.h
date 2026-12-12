/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file session_backend.h @brief Deterministic RTOS/socket boundaries, without real threads or
 * I/O. */
#ifndef SESSION_BACKEND_H
#define SESSION_BACKEND_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdatomic.h>
#include <time.h>
#include <errno.h>
#include <setjmp.h>
#include <stdlib.h>
#include "exception.h"
#define DEBUG_ERROR(...) ((void)0)
#ifndef ECONNRESET
#define ECONNRESET 104
#endif
#include "probe_memory.h"
#include "probe_target.h"
typedef int esp_err_t;
#define ESP_OK 0
#define pdTRUE 1
#define pdFALSE 0
#define pdMS_TO_TICKS(value) (value)
#define portMAX_DELAY UINT32_MAX
#define CONFIG_PROBE_GDB_PORT 2022U
#define CONFIG_PROBE_GDB_CONNECT_TIMEOUT_MS 5000U
#define CONFIG_PROBE_FRAME_TIMEOUT_MS 5000U
#define CONFIG_PROBE_NRST_GPIO (-1)
#define ESP_LOGI(...) ((void)0)
#define ESP_LOGW(...) ((void)0)
#define ESP_LOGE(...) ((void)0)
typedef void *QueueHandle_t;
typedef void *SemaphoreHandle_t;
typedef intptr_t ssize_t;
typedef long suseconds_t;
typedef struct
{
    int unused;
} fd_set;
struct timeval
{
    time_t tv_sec;
    suseconds_t tv_usec;
};
struct sockaddr
{
    unsigned short family;
};
struct sockaddr_in
{
    unsigned short sin_family, sin_port;
    struct
    {
        uint32_t s_addr;
    } sin_addr;
};
#define FD_ZERO(value) ((void)(value))
#define FD_SET(fd, value) ((void)(fd), (void)(value))
#define AF_INET 2
#define SOCK_STREAM 1
#define IPPROTO_TCP 6
#define SOL_SOCKET 1
#define SO_REUSEADDR 2
#define SO_KEEPALIVE 3
#define SO_SNDTIMEO 4
#define TCP_NODELAY 1
#define TCP_KEEPIDLE 2
#define TCP_KEEPINTVL 3
#define TCP_KEEPCNT 4
#define INADDR_ANY 0U
#define SHUT_RDWR 2
#define htons(value) ((uint16_t)(value))
#define htonl(value) ((uint32_t)(value))
typedef struct
{
    bool flash_mode;
    const char *driver;
} target_s;
extern target_s *cur_target;
extern bool gdb_target_running;
typedef struct
{
    size_t size;
    const char *data;
} gdb_packet_s;
typedef enum
{
    PROBE_DIAGNOSTICS_GDB,
    PROBE_DIAGNOSTICS_LIVE
} probe_diagnostics_service_t;
typedef enum
{
    PROBE_DIAGNOSTICS_PROTOCOL_TIMEOUT,
    PROBE_DIAGNOSTICS_IO_ERROR,
    PROBE_DIAGNOSTICS_HANDOFF_ERROR,
    PROBE_DIAGNOSTICS_REJECT,
    PROBE_DIAGNOSTICS_OPEN,
    PROBE_DIAGNOSTICS_CLOSE
} probe_diagnostics_event_t;
int socket(int family, int type, int protocol);
int setsockopt(int fd, int level, int option, const void *value, size_t size);
int bind(int fd, const struct sockaddr *address, size_t size);
int listen(int fd, int backlog);
int accept(int fd, void *address, void *size);
int close(int fd);
int shutdown(int fd, int how);
int select(int count, fd_set *read_set, void *write_set, void *error_set, struct timeval *timeout);
ssize_t recv(int fd, void *data, size_t size, int flags);
ssize_t send(int fd, const void *data, size_t size, int flags);
int64_t esp_timer_get_time(void);
void vTaskDelay(uint32_t ticks);
int xQueueSend(QueueHandle_t queue, const void *command, uint32_t timeout);
int xQueueReceive(QueueHandle_t queue, void *command, uint32_t timeout);
int xSemaphoreTake(SemaphoreHandle_t semaphore, uint32_t timeout);
int xSemaphoreGive(SemaphoreHandle_t semaphore);
void probe_diagnostics_connection(probe_diagnostics_service_t service,
                                  probe_diagnostics_event_t event);
void probe_diagnostics_gdb_transfer(uint32_t count, bool transmit);
void probe_diagnostics_gdb_packet(void);
void probe_diagnostics_gdb_recovery(void);
void probe_diagnostics_live_owner(uint64_t wait, uint64_t execution);
void probe_state_debug(bool connected, bool running, const char *driver);
void probe_state_error(void);
void probe_state_clock(uint32_t hz);
esp_err_t probe_port_init(void);
uint32_t probe_swd_get_frequency(void);
void platform_max_frequency_set(uint32_t hz);
void vTaskDelete(void *task);
void probe_swd_drive(bool enabled);
void probe_mem_ap_invalidate(void);
void probe_mem_ap_release_scan(void);
void target_list_free(void);
void gdb_set_noackmode(bool enabled);
void gdb_put_packet_error(uint8_t error);
probe_memory_result_t probe_mem_ap_read(probe_memory_batch_t *batch, bool standalone);
probe_memory_result_t probe_mem_ap_identify(probe_target_info_t *info, bool standalone);
void probe_mem_ap_refine_f1_map(void);
void target_halt_request(target_s *target);
void gdb_poll_target(void);
const gdb_packet_s *gdb_packet_receive(void);
void gdb_main(const gdb_packet_s *packet);
int gdb_if_init(void);
char gdb_if_getchar(void);
char gdb_if_getchar_to(uint32_t timeout);
void gdb_if_flush(bool force);
void gdb_if_putchar(char value, bool flush);
#endif
