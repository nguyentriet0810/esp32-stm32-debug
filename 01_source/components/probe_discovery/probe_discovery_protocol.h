/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_discovery_protocol.h
 * @brief Bounded, SDK-independent MAGIC LAN Discovery v1 codec.
 */
#ifndef PROBE_DISCOVERY_PROTOCOL_H
#define PROBE_DISCOVERY_PROTOCOL_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PROBE_DISCOVERY_MAX_REPLY_BYTES 512U

/** @brief Caller-owned reply inputs; strings are borrowed NUL-terminated ASCII text. */
typedef struct
{
    uint8_t mac[6]; /**< Complete factory MAC; all six bytes contribute to the ID. */
    const char
        *firmware;    /**< Firmware version, 1..32 printable bytes without quotes/backslashes. */
    const char *mode; /**< One of ap, sta or apsta. */
    uint16_t port;    /**< Nonzero TCP GDB port. */
    uint16_t live_watch_port; /**< Nonzero only while the Live Watch listener is ready. */
    bool busy;                /**< GDB or configuration reservation is held. */
    bool rssi_valid;          /**< True only when associated with a station access point. */
    int8_t rssi;              /**< Station RSSI in dBm, -120..0 when valid. */
} probe_discovery_info_t;

/**
 * @brief Match only the exact 17-byte discovery request, without a trailing terminator.
 * @param[in] data Borrowed datagram bytes; NULL is rejected.
 * @param[in] length Received datagram length in bytes.
 * @return true only for MAGIC_DISCOVER_V1.
 * @note Pass the received byte count. An oversized datagram with a valid prefix is invalid.
 */
bool probe_discovery_is_request(const void *data, size_t length);

/**
 * @brief Serialize one protocol-v1 response without allocating memory.
 * @param[in] info Borrowed reply metadata; NULL or invalid fields are rejected.
 * @param[out] reply Caller-owned JSON output, NUL-terminated when capacity permits.
 * @param[in] capacity Output capacity including the terminator.
 * @return JSON byte length, excluding NUL, or zero on invalid input/insufficient capacity.
 * @note Failure clears reply[0] when possible; no partial response may be sent. Successful
 *       output is at most 512 bytes and omits RSSI when there is no station association.
 */
size_t probe_discovery_encode(const probe_discovery_info_t *info, char *reply, size_t capacity);

#endif
