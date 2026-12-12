/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_discovery.c
 * @brief UDP discovery owner; reads metadata without touching the debug target.
 */
#include "probe_discovery.h"
#include <errno.h>
#include <string.h>
#include "esp_app_desc.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
/* Load the SDK's unsigned BIT macro before Wi-Fi's legacy fallback definition. */
#include "esp_wifi.h"
#include "lwip/sockets.h"
#include "sdkconfig.h"
#include "probe_debug.h"
#include "probe_live_watch.h"
#include "probe_discovery_protocol.h"

static const char discovery_tag[] = "probe_discovery";
static uint8_t discovery_mac[6];
static int discovery_socket = -1;

/** @brief Open one bounded UDP socket on both AP and STA; close it on setup failure. */
static int discovery_open_socket(void)
{
    int descriptor = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (descriptor >= 0)
    {
        const struct timeval timeout = {.tv_sec = 1, .tv_usec = 0};
        const struct sockaddr_in address = {.sin_family = AF_INET,
                                            .sin_port = htons(CONFIG_PROBE_DISCOVERY_PORT),
                                            .sin_addr.s_addr = htonl(INADDR_ANY)};
        if ((setsockopt(descriptor, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout)) != 0) ||
            (setsockopt(descriptor, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout)) != 0) ||
            (bind(descriptor, (const struct sockaddr *)&address, sizeof(address)) != 0))
        {
            (void)close(descriptor);
            descriptor = -1;
        }
    }
    return descriptor;
}

/** @brief Copy Wi-Fi and ownership metadata into a bounded protocol response. */
static size_t discovery_reply(char *reply, size_t capacity)
{
    probe_discovery_info_t info = {.firmware = esp_app_get_description()->version,
                                   .port = CONFIG_PROBE_GDB_PORT};
    (void)memcpy(info.mac, discovery_mac, sizeof(info.mac));
    wifi_mode_t mode = WIFI_MODE_NULL;
    if (esp_wifi_get_mode(&mode) == ESP_OK)
    {
        if (mode == WIFI_MODE_AP)
        {
            info.mode = "ap";
        }
        else if (mode == WIFI_MODE_STA)
        {
            info.mode = "sta";
        }
        else if (mode == WIFI_MODE_APSTA)
        {
            info.mode = "apsta";
        }
    }
    /* ID-bound clients ask before every socket. Fetch only the signal strength. */
    int rssi = 0;
    if (((mode == WIFI_MODE_STA) || (mode == WIFI_MODE_APSTA)) &&
        (esp_wifi_sta_get_rssi(&rssi) == ESP_OK) && (rssi >= -120) && (rssi <= 0))
    {
        info.rssi_valid = true;
        info.rssi = (int8_t)rssi;
    }
    /* Sample ownership after the Wi-Fi calls so a closing GDB session is visible. */
    info.live_watch_port = probe_live_watch_ready() ? CONFIG_PROBE_LIVE_WATCH_PORT : 0U;
    info.busy = probe_debug_is_busy();
    return probe_discovery_encode(&info, reply, capacity);
}

/** @brief Serve exact requests and recover terminal socket failures on core 0. */
static void discovery_owner(void *context)
{
    (void)context;
    for (;;)
    {
        if (discovery_socket < 0)
        {
            vTaskDelay(pdMS_TO_TICKS(1000U));
            discovery_socket = discovery_open_socket();
        }
        else
        {
            /* One extra byte prevents accepting an oversized datagram's matching prefix. */
            uint8_t request[18] = {0};
            struct sockaddr_in source = {0};
            socklen_t source_length = sizeof(source);
            const ssize_t count = recvfrom(discovery_socket, request, sizeof(request), 0,
                                           (struct sockaddr *)&source, &source_length);
            if (count >= 0)
            {
                if ((source.sin_family == AF_INET) &&
                    probe_discovery_is_request(request, (size_t)count))
                {
                    char reply[PROBE_DISCOVERY_MAX_REPLY_BYTES + 1U] = {0};
                    const size_t length = discovery_reply(reply, sizeof(reply));
                    if (length > 0U)
                    {
                        (void)sendto(discovery_socket, reply, length, 0,
                                     (const struct sockaddr *)&source, source_length);
                    }
                }
                /* Bound work during packet floods without delaying SWD or its owner. */
                vTaskDelay(1U);
            }
            else if ((errno != EAGAIN) && (errno != EWOULDBLOCK) && (errno != EINTR) &&
                     (errno != ETIMEDOUT))
            {
                ESP_LOGW(discovery_tag, "UDP receive failed (%d); reopening socket", errno);
                (void)close(discovery_socket);
                discovery_socket = -1;
            }
        }
    }
}

/** @brief Read the permanent probe ID and bind UDP before transferring the socket to core 0. */
esp_err_t probe_discovery_start(void)
{
    esp_err_t result = esp_efuse_mac_get_default(discovery_mac);
    if (result == ESP_OK)
    {
        discovery_socket = discovery_open_socket();
        if (discovery_socket < 0)
        {
            result = ESP_FAIL;
        }
    }
    if (result == ESP_OK)
    {
        if (xTaskCreatePinnedToCore(discovery_owner, "lan_discovery", 4096U, NULL, 2U, NULL, 0) !=
            pdPASS)
        {
            (void)close(discovery_socket);
            discovery_socket = -1;
            result = ESP_ERR_NO_MEM;
        }
        else
        {
            ESP_LOGI(discovery_tag, "LAN Discovery v1 ready on UDP %d; firmware %s",
                     CONFIG_PROBE_DISCOVERY_PORT, esp_app_get_description()->version);
        }
    }
    return result;
}
