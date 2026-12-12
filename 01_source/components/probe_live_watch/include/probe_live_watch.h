/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_live_watch.h @brief Read-only TCP Live Watch service lifecycle. */
#ifndef PROBE_LIVE_WATCH_H
#define PROBE_LIVE_WATCH_H
#include <stdbool.h>
#include "esp_err.h"
/**
 * @brief Bind TCP Live Watch and create its listener and single-client worker.
 * @pre Call once from startup after probe_debug_start succeeds.
 * @return ESP_OK or socket/task allocation error; failure releases startup resources.
 * @note The core-0 worker owns network buffers; SWD reads are copied to the core-1 owner.
 */
esp_err_t probe_live_watch_start(void);

/**
 * @brief Read the capability flag shared with LAN discovery.
 * @return True after both the listener and client worker have started.
 * @note Atomic snapshot only. A ready service can already have an active client.
 */
bool probe_live_watch_ready(void);
#endif
