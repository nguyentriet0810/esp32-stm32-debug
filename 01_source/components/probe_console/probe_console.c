/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_console.c
 * @brief Bounded serial command console.
 *
 * Consumes ESP-IDF stdin/stdout, so the selected UART or USB console is shared with diagnostics.
 * Commands run in the console task; input is not echoed.
 */
#include "probe_console.h"
#include <errno.h>
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "esp_app_desc.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "sdkconfig.h"
#include "probe_debug.h"
#include "probe_diagnostics.h"
#include "probe_live_watch.h"
#include "probe_network.h"
#include "probe_state.h"
#include "probe_sd.h"
#include "probe_wifi_setup.h"
/**
 * @brief Print a serialized card-state snapshot or its diagnostic error.
 */
static void console_sd_status(void)
{
    probe_sd_status_t sd = {0};
    const esp_err_t result = probe_sd_get_status(&sd);
    if (result == ESP_OK)
    {
        (void)printf("SD_STATUS enabled=%s present=%s mounted=%s bytes=%" PRIu64 " last=%s\n",
                     sd.enabled ? "YES" : "NO", sd.present ? "YES" : "NO",
                     sd.mounted ? "YES" : "NO", sd.capacity_bytes, esp_err_to_name(sd.last_error));
    }
    else
    {
        (void)printf("SD_STATUS %s\n", esp_err_to_name(result));
    }
}
/**
 * @brief Parse local SD commands and print bounded, escaped results.
 * @param[in,out] argument Mutable NUL-terminated suffix of the console command.
 * @note Splits name|payload in place; file operations retain the SD component limits.
 */
static void console_sd_command(char *argument)
{
    if ((argument[0] == '\0') || (strcmp(argument, "status") == 0))
    {
        console_sd_status();
    }
    else if (strcmp(argument, "mount") == 0)
    {
        (void)printf("SD_MOUNT %s\n", esp_err_to_name(probe_sd_mount()));
        console_sd_status();
    }
    else if (strcmp(argument, "unmount") == 0)
    {
        (void)printf("SD_UNMOUNT %s\n", esp_err_to_name(probe_sd_unmount()));
    }
    else if (strcmp(argument, "ls") == 0)
    {
        probe_sd_entry_t entries[PROBE_SD_MAX_LIST_ENTRIES] = {0};
        size_t count = 0U;
        bool truncated = false;
        const esp_err_t result =
            probe_sd_list(entries, PROBE_SD_MAX_LIST_ENTRIES, &count, &truncated);
        (void)printf("SD_LIST %s count=%zu truncated=%s\n", esp_err_to_name(result), count,
                     truncated ? "YES" : "NO");
        if (result == ESP_OK)
        {
            for (size_t index = 0U; index < count; ++index)
            {
                (void)printf("SD_ENTRY %s %s %" PRIu64 "\n",
                             entries[index].directory ? "DIR" : "FILE", entries[index].name,
                             entries[index].size_bytes);
            }
        }
    }
    else if (strncmp(argument, "read ", 5U) == 0)
    {
        uint8_t data[PROBE_SD_MAX_IO_BYTES] = {0};
        size_t length = 0U;
        bool truncated = false;
        const esp_err_t result =
            probe_sd_read(&argument[5], data, sizeof(data), &length, &truncated);
        (void)printf("SD_READ %s bytes=%zu truncated=%s\n", esp_err_to_name(result), length,
                     truncated ? "YES" : "NO");
        if (result == ESP_OK)
        {
            (void)printf("SD_DATA ");
            for (size_t index = 0U; index < length; ++index)
            {
                if ((data[index] >= 0x20U) && (data[index] <= 0x7eU) && (data[index] != '\\'))
                {
                    (void)putchar((int)data[index]);
                }
                else
                {
                    (void)printf("\\x%02x", (unsigned int)data[index]);
                }
            }
            (void)putchar('\n');
        }
    }
    else if (strncmp(argument, "write ", 6U) == 0)
    {
        char *separator = strchr(&argument[6], '|');
        esp_err_t result = ESP_ERR_INVALID_ARG;
        if (separator != NULL)
        {
            *separator = '\0';
            result = probe_sd_write(&argument[6], separator + 1, strlen(separator + 1));
        }
        (void)printf("SD_WRITE %s\n", esp_err_to_name(result));
    }
    else
    {
        (void)printf("SD_COMMANDS: sd [status|mount|unmount|ls] | sd read <8.3-name> | "
                     "sd write <8.3-name>|<text>\n");
    }
}
/**
 * @brief Combine service snapshots, SD state and free internal heap for diagnostics.
 */
static void console_status(void)
{
    probe_state_t state = {0};
    probe_state_get(&state);
    probe_sd_status_t sd = {0};
    const esp_err_t sd_result = probe_sd_get_status(&sd);
    const char *sd_status = "ERROR";
    if (sd_result == ESP_ERR_NOT_SUPPORTED)
    {
        sd_status = "DISABLED";
    }
    else if (sd_result == ESP_OK)
    {
        sd_status = sd.mounted ? "MOUNTED" : (sd.present ? "UNMOUNTED" : "ABSENT");
    }
    (void)printf("STATUS wifi=%s ssid=%s ip=%s gdb=%s target=%s swd=%" PRIu32
                 " oled=%s errors=%" PRIu32 " heap=%zu sd=%s fw=%s\n",
                 state.station_connected ? "STA" : "AP", state.ssid, state.ip,
                 state.gdb_connected ? "BUSY" : "IDLE",
                 (state.target[0] != '\0') ? state.target : "NONE", state.swd_hz,
                 state.oled_present ? "ONLINE" : "OFFLINE", state.target_errors,
                 heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT), sd_status,
                 esp_app_get_description()->version);
}
/** @brief Compute a mean from the copied timing record; a cold service reports zero. */
static uint64_t console_mean(const probe_diagnostics_timing_t *timing)
{
    return (timing->count == 0U) ? 0U : timing->total_us / timing->count;
}
/** @brief Print one copied snapshot; no service lock is held during console or heap I/O. */
static void console_diagnostics(void)
{
    probe_diagnostics_t snapshot = {0};
    probe_diagnostics_get(&snapshot);
    const uint32_t heap_caps = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
    (void)printf("DIAG uptime_ms=%" PRIu64 " heap_free=%zu heap_min=%zu heap_largest=%zu fw=%s\n",
                 (uint64_t)esp_timer_get_time() / UINT64_C(1000),
                 heap_caps_get_free_size(heap_caps), heap_caps_get_minimum_free_size(heap_caps),
                 heap_caps_get_largest_free_block(heap_caps), esp_app_get_description()->version);
    (void)printf("DIAG_GDB active=%s opened=%" PRIu64 " closed=%" PRIu64 " rejected=%" PRIu64
                 " handoff_errors=%" PRIu64 " io_errors=%" PRIu64 " protocol_timeouts=%" PRIu64
                 " recoveries=%" PRIu64 " scan_releases=%" PRIu64 " packets=%" PRIu64
                 " rx_bytes=%" PRIu64 " tx_bytes=%" PRIu64 "\n",
                 snapshot.gdb.active ? "YES" : "NO", snapshot.gdb.opened, snapshot.gdb.closed,
                 snapshot.gdb.rejected, snapshot.gdb.handoff_errors, snapshot.gdb.io_errors,
                 snapshot.gdb.protocol_timeouts, snapshot.gdb_recoveries,
                 snapshot.gdb_scan_releases, snapshot.gdb_packets, snapshot.gdb_rx_bytes,
                 snapshot.gdb_tx_bytes);
    (void)printf("DIAG_LIVE ready=%s active=%s opened=%" PRIu64 " closed=%" PRIu64
                 " rejected=%" PRIu64 " handoff_errors=%" PRIu64 " io_errors=%" PRIu64
                 " idle_timeouts=%" PRIu64 " protocol_timeouts=%" PRIu64 " frames=%" PRIu64
                 " pings=%" PRIu64 " invalid=%" PRIu64 " oversized=%" PRIu64 "\n",
                 probe_live_watch_ready() ? "YES" : "NO", snapshot.live.active ? "YES" : "NO",
                 snapshot.live.opened, snapshot.live.closed, snapshot.live.rejected,
                 snapshot.live.handoff_errors, snapshot.live.io_errors, snapshot.live.idle_timeouts,
                 snapshot.live.protocol_timeouts, snapshot.live_frames, snapshot.live_pings,
                 snapshot.live_invalid, snapshot.live_oversized);
    (void)printf("DIAG_READ reads=%" PRIu64 " ok=%" PRIu64 " busy=%" PRIu64 " sleep=%" PRIu64
                 " no_target=%" PRIu64 " fault=%" PRIu64 " bad_request=%" PRIu64
                 " valid_items=%" PRIu64 " null_items=%" PRIu64 " bytes=%" PRIu64 "\n",
                 snapshot.read.count, snapshot.read_ok, snapshot.read_busy, snapshot.read_sleep,
                 snapshot.read_no_target, snapshot.read_fault, snapshot.read_bad_request,
                 snapshot.valid_items, snapshot.null_items, snapshot.sample_bytes);
    (void)printf("DIAG_TIME read_last_us=%" PRIu64 " read_mean_us=%" PRIu64 " read_max_us=%" PRIu64
                 " owner_calls=%" PRIu64 " owner_last_us=%" PRIu64 " owner_mean_us=%" PRIu64
                 " owner_max_us=%" PRIu64 " wait_last_us=%" PRIu64 " wait_mean_us=%" PRIu64
                 " wait_max_us=%" PRIu64 "\n",
                 snapshot.read.last_us, console_mean(&snapshot.read), snapshot.read.max_us,
                 snapshot.owner.count, snapshot.owner.last_us, console_mean(&snapshot.owner),
                 snapshot.owner.max_us, snapshot.wait.last_us, console_mean(&snapshot.wait),
                 snapshot.wait.max_us);
    (void)printf("DIAG_END\n");
}
/**
 * @brief Read factory identity through the owner, without direct console SWD access.
 */
static void console_target(void)
{
    probe_target_info_t info = {0};
    const probe_memory_result_t result = probe_debug_target_info(&info);
    const char *status = "BAD_REQUEST";
    switch (result)
    {
    case PROBE_MEMORY_OK:
        status = "OK";
        break;
    case PROBE_MEMORY_BUSY:
        status = "SWD_BUSY";
        break;
    case PROBE_MEMORY_SLEEP:
        status = "SLEEP";
        break;
    case PROBE_MEMORY_NO_TARGET:
        status = "NO_TARGET";
        break;
    case PROBE_MEMORY_FAULT:
        status = "MEM_FAULT";
        break;
    default:
        break;
    }
    (void)printf("TARGET_INFO result=%s family=%s group=%s cpuid=0x%08" PRIx32
                 " idcode=0x%08" PRIx32 " dev=0x%03" PRIx32 " rev=0x%04" PRIx32
                 " flash_kib=%u signature=%s uid=",
                 status, probe_target_family_name(info.family), probe_target_group_name(info.group),
                 info.cpuid, info.idcode, info.idcode & UINT32_C(0xfff), info.idcode >> 16U,
                 (unsigned int)info.flash_kib, info.signature_valid ? "VALID" : "UNREAD");
    char uid[25] = {0};
    if (info.signature_valid && probe_target_uid_format(info.uid, uid))
    {
        (void)printf("%s uid_format=stm32-u32-words-hex", uid);
    }
    else
    {
        (void)printf("UNREAD");
    }
    (void)putchar('\n');
}

/** @brief Dispatch one complete command; input storage belongs to the console task. */
static void console_command(char *line)
{
    if (strcmp(line, "status") == 0)
    {
        console_status();
    }
    else if (strcmp(line, "diag") == 0)
    {
        console_diagnostics();
    }
    else if (strcmp(line, "target") == 0)
    {
        console_target();
    }
    else if (strcmp(line, "ping") == 0)
    {
        (void)printf("PING_START %s\n", esp_err_to_name(probe_wifi_setup_ping_router()));
    }
    else if (strcmp(line, "scan") == 0)
    {
        (void)printf("SCAN_START %s\n", esp_err_to_name(probe_wifi_setup_scan()));
    }
    else if ((strcmp(line, "web on") == 0) || (strcmp(line, "web off") == 0))
    {
        (void)printf("WEB_SETUP %s\n",
                     esp_err_to_name(probe_wifi_setup_set_enabled(strcmp(line, "web on") == 0)));
    }
    else if (strcmp(line, "net") == 0)
    {
        probe_wifi_setup_status_t status;
        probe_wifi_setup_get_status(&status);
        (void)printf("NET_STATUS ready=%s web=%s busy=%s ping=%u gateway=%s sent=%" PRIu32
                     " replies=%" PRIu32 " mean_ms=%" PRIu32
                     " config=%s scan=%u networks=%u scan_result=%s\n",
                     status.ready ? "YES" : "NO", status.enabled ? "ON" : "OFF",
                     status.busy ? "YES" : "NO", (unsigned int)status.ping, status.gateway,
                     status.sent, status.received, status.mean_ms,
                     esp_err_to_name(status.configure_result), (unsigned int)status.scan,
                     (unsigned int)status.scan_count, esp_err_to_name(status.scan_result));
    }
    else if (strcmp(line, "ap") == 0)
    {
        char ssid[33] = {0};
        char password[64] = {0};
        const esp_err_t result = probe_network_ap_credentials(ssid, password);
        if (result == ESP_OK)
        {
            /* Explicit local request only; never included in automatic diagnostics. */
            (void)printf("AP ssid=%s password=%s ip=192.168.4.1\n", ssid, password);
        }
        else
        {
            (void)printf("AP_CONFIG %s\n", esp_err_to_name(result));
        }
        (void)memset(password, 0, sizeof(password));
    }
    else if (strcmp(line, "pins") == 0)
    {
        (void)printf("PINS SWDIO=%d SWCLK=%d SWO=%d NRST=%d OLED=%d,%d ENC=%d,%d,%d\n",
                     CONFIG_PROBE_SWDIO_GPIO, CONFIG_PROBE_SWCLK_GPIO, CONFIG_PROBE_SWO_GPIO,
                     CONFIG_PROBE_NRST_GPIO, CONFIG_PROBE_OLED_SDA_GPIO, CONFIG_PROBE_OLED_SCL_GPIO,
                     CONFIG_PROBE_ENCODER_A_GPIO, CONFIG_PROBE_ENCODER_B_GPIO,
                     CONFIG_PROBE_ENCODER_SW_GPIO);
        (void)printf("PINS SD_CS=%d SD_MOSI=%d SD_SCK=%d SD_MISO=%d SD_CD=%d\n",
                     CONFIG_PROBE_SD_CS_GPIO, CONFIG_PROBE_SD_MOSI_GPIO, CONFIG_PROBE_SD_SCK_GPIO,
                     CONFIG_PROBE_SD_MISO_GPIO, CONFIG_PROBE_SD_DETECT_GPIO);
    }
    else if (strcmp(line, "sd") == 0)
    {
        console_sd_command(&line[2]);
    }
    else if (strncmp(line, "sd ", 3U) == 0)
    {
        console_sd_command(&line[3]);
    }
    else if (strncmp(line, "wifi ", 5U) == 0)
    {
        char *separator = strchr(&line[5], '|');
        esp_err_t result = ESP_ERR_INVALID_ARG;
        if (separator != NULL)
        {
            /* A station change can drop the TCP path of an active debugging session. */
            if (probe_debug_configuration_lock())
            {
                *separator = '\0';
                result = probe_network_provision(&line[5], separator + 1);
                probe_debug_configuration_unlock();
            }
            else
            {
                result = ESP_ERR_INVALID_STATE;
            }
        }
        (void)printf("WIFI_CONFIG %s\n", esp_err_to_name(result));
    }
    else if (strncmp(line, "clock ", 6U) == 0)
    {
        char *end = NULL;
        errno = 0;
        const unsigned long hz = strtoul(&line[6], &end, 10);
        esp_err_t result = ESP_ERR_INVALID_ARG;
        if ((errno == 0) && (end != &line[6]) && (*end == '\0') && (hz <= 8000000UL))
        {
            result = probe_debug_set_clock((uint32_t)hz);
        }
        (void)printf("CLOCK_CONFIG %s\n", esp_err_to_name(result));
    }
    else
    {
        (void)printf(
            "COMMANDS: status | diag | target | net | ping | scan | web on|off | pins | ap | clock "
            "<Hz> | wifi "
            "<ssid>|<password> | "
            "sd [status|mount|unmount|ls] | sd read <8.3-name> | "
            "sd write <8.3-name>|<text>\n");
    }
    (void)fflush(stdout);
}
/**
 * @brief Collect bounded input lines from the configured ESP-IDF console.
 * @param[in] context Unused FreeRTOS task argument.
 * @note Drops an overflowing line until its terminator; input is never echoed and the
 *       line buffer is cleared after each command to discard credential text.
 */
static void console_task(void *context)
{
    (void)context;
    char line[384] = {0};
    size_t length = 0U;
    bool overflow = false;
    (void)printf("CONSOLE_READY\n");
    for (;;)
    {
        const int character = fgetc(stdin);
        if (character == EOF)
        {
            /* A temporarily empty serial input must not terminate the console task. */
            clearerr(stdin);
            vTaskDelay(pdMS_TO_TICKS(10U));
        }
        else if ((character == '\n') || (character == '\r'))
        {
            if ((length > 0U) && !overflow)
            {
                line[length] = '\0';
                console_command(line);
            }
            (void)memset(line, 0, sizeof(line));
            length = 0U;
            overflow = false;
        }
        else if ((length < (sizeof(line) - 1U)) && !overflow)
        {
            line[length++] = (char)character;
        }
        else
        {
            overflow = true;
        }
    }
}
/**
 * @brief Create the core-0 console task after required services are initialized.
 */
esp_err_t probe_console_start(void)
{
    return (xTaskCreatePinnedToCore(console_task, "console", 6144U, NULL, 2U, NULL, 0) == pdPASS)
               ? ESP_OK
               : ESP_ERR_NO_MEM;
}
