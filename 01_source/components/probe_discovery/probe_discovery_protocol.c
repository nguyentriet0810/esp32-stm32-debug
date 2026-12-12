/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_discovery_protocol.c
 * @brief Exact request matching and bounded JSON replies for LAN Discovery v1.
 */
#include "probe_discovery_protocol.h"
#include <stdio.h>
#include <string.h>

static const char discovery_request[] = "MAGIC_DISCOVER_V1";

/** @brief Accept bounded printable firmware text that needs no JSON escaping. */
static bool discovery_version_valid(const char *version)
{
    bool valid = false;
    if (version != NULL)
    {
        for (size_t index = 0U; index <= 32U; ++index)
        {
            const unsigned char value = (unsigned char)version[index];
            if (value == 0U)
            {
                valid = (index > 0U);
                break;
            }
            if ((index == 32U) || (value < 0x20U) || (value > 0x7eU) ||
                (value == (unsigned char)'"') || (value == (unsigned char)'\\'))
            {
                break;
            }
        }
    }
    return valid;
}

/** @brief Match the entire datagram without expecting a C terminator. */
bool probe_discovery_is_request(const void *data, size_t length)
{
    return (data != NULL) && (length == (sizeof(discovery_request) - 1U)) &&
           (memcmp(data, discovery_request, sizeof(discovery_request) - 1U) == 0);
}

/** @brief Build one bounded reply with optional signal and Live Watch fields. */
size_t probe_discovery_encode(const probe_discovery_info_t *info, char *reply, size_t capacity)
{
    size_t length = 0U;
    if ((reply != NULL) && (capacity > 0U))
    {
        reply[0] = '\0';
        if ((info != NULL) && (info->port != 0U) && discovery_version_valid(info->firmware) &&
            (info->mode != NULL) &&
            ((strcmp(info->mode, "ap") == 0) || (strcmp(info->mode, "sta") == 0) ||
             (strcmp(info->mode, "apsta") == 0)) &&
            ((!info->rssi_valid) || ((info->rssi >= -120) && (info->rssi <= 0))))
        {
            static const char hex[] = "0123456789abcdef";
            /* Use one factory ID whether the request arrived over AP or STA. */
            char suffix[13] = {0};
            for (size_t index = 0U; index < sizeof(info->mac); ++index)
            {
                suffix[index * 2U] = hex[info->mac[index] >> 4U];
                suffix[(index * 2U) + 1U] = hex[info->mac[index] & 0x0fU];
            }
            char signal[16] = {0};
            char live[128] = {0};
            if (info->live_watch_port != 0U)
            {
                (void)snprintf(live, sizeof(live),
                               ",\"caps\":[\"swd\",\"connect-rst\",\"memory-map\",\"magic-info\","
                               "\"live-watch\"],\"liveWatchPort\":%u",
                               (unsigned int)info->live_watch_port);
            }
            else
            {
                (void)snprintf(live, sizeof(live),
                               ",\"caps\":[\"swd\",\"connect-rst\",\"memory-map\",\"magic-info\"]");
            }
            if (info->rssi_valid)
            {
                (void)snprintf(signal, sizeof(signal), ",\"rssi\":%d", (int)info->rssi);
            }
            const int count =
                snprintf(reply, capacity,
                         "{\"proto\":1,\"id\":\"magic-%s\",\"name\":\"MAGIC Probe %s\",\"port\":%u,"
                         "\"fw\":\"%s\",\"mode\":\"%s\",\"busy\":%s%s%s}",
                         suffix, suffix, (unsigned int)info->port, info->firmware, info->mode,
                         info->busy ? "true" : "false", signal, live);
            if ((count > 0) && ((size_t)count < capacity) &&
                ((size_t)count <= PROBE_DISCOVERY_MAX_REPLY_BYTES))
            {
                length = (size_t)count;
            }
            else
            {
                reply[0] = '\0';
            }
        }
    }
    return length;
}
