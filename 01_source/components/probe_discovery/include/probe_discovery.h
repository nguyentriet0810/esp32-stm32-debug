/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_discovery.h
 * @brief Target-independent LAN discovery for the MAGIC VS Code extension.
 *
 * A reply describes this ESP32 even when the SWD connector is empty. Its ID stays
 * stable across DHCP changes and is independent of the connected MCU's factory UID.
 */
#ifndef PROBE_DISCOVERY_H
#define PROBE_DISCOVERY_H

#include "esp_err.h"

/**
 * @brief Bind the UDP discovery port and start its core-0 owner task.
 * @pre Call once after Wi-Fi and the debug service have started, from task context.
 * @return ESP_OK on success; MAC, socket or task allocation error otherwise.
 * @note Replies use the factory eFuse MAC for identity. The service never touches SWD,
 *       reserves the debug backend or changes Wi-Fi configuration. Its task owns the socket
 *       for the remainder of the boot and recreates it after terminal network errors.
 */
esp_err_t probe_discovery_start(void);

#endif
