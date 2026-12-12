/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_debug.h
 * @brief Single-owner GDB and SWD service API.
 *
 * The core-0 listener transfers accepted sockets to a core-1 owner. Only that owner touches the
 * Black Magic Debug backend and the target GPIO.
 */
#ifndef PROBE_DEBUG_H
#define PROBE_DEBUG_H
#include <stdint.h>
#include <stdbool.h>
#include "esp_err.h"
#include "probe_memory.h"
#include "probe_target.h"
/**
 * @brief Initialize the core-1 SWD owner before starting the TCP listener.
 * @pre Call once after network initialization, in task context.
 * @return ESP_OK when the owner initialized; allocation, GPIO or startup timeout error otherwise.
 * @note TCP bind/listen readiness is reported asynchronously through the log.
 */
esp_err_t probe_debug_start(void);
/**
 * @brief Queue a nominal SWD clock for the owner to apply between sessions.
 * @param[in] hz Requested frequency, 1000..8000000 Hz; the port also clamps to its limit.
 * @retval ESP_OK The request was queued, not necessarily applied before return.
 * @retval ESP_ERR_INVALID_STATE A configuration reservation or GDB session is active.
 * @retval ESP_ERR_INVALID_ARG The clock is out of range or the command queue is unavailable.
 * @retval ESP_ERR_TIMEOUT The nonblocking queue send failed.
 * @pre probe_debug_start has completed. Call from task context.
 * @note Does not persist the selection in NVS.
 */
esp_err_t probe_debug_set_clock(uint32_t hz);
/**
 * @brief Read the shared reservation without acquiring it or accessing SWD.
 * @return true while a GDB client or configuration operation owns the probe.
 * @note Task context only. This is a momentary snapshot, not permission to access the target.
 */
bool probe_debug_is_busy(void);
/**
 * @brief Submit a copied, read-only MEM-AP job to the core-1 owner.
 * @param[in,out] batch Valid bounded ranges; successful reads fill inline data/valid flags.
 * @return OK, SWD busy, no target, memory fault or bad request.
 * @pre Debug startup completed. Call from a task other than the SWD owner.
 * @note A job not claimed within 10 ms is cancelled without later SWD access. Once claimed,
 *       the caller waits for bounded owner work to settle; its pointers are never queued.
 *       No scan, core halt, reset or target-memory write is performed by this API.
 */
probe_memory_result_t probe_debug_live_read(probe_memory_batch_t *batch);
/**
 * @brief Read a copied core/F1/F4 identity and factory signature through the SWD owner.
 * @param[out] info Caller storage, never retained by the service; NULL is rejected.
 * @return Memory status; OK with family OTHER identifies an unsupported family without
 *         reading family signature registers. SLEEP leaves signature_valid=false.
 * @pre Debug startup completed. Call from another task, never ISR/owner context.
 * @note Shares the bounded mailbox with Live Watch; no scan, halt, reset or target write.
 */
probe_memory_result_t probe_debug_target_info(probe_target_info_t *info);

/**
 * @brief Publish listener readiness for the monitor capability list.
 * @param[in] ready True once the service can accept a Live Watch connection.
 * @note Atomic metadata only. The listener can update this without owning SWD.
 */
void probe_debug_publish_live_watch(bool ready);
/**
 * @brief Reserve idle state for NVS/network configuration from task context.
 * @return true if acquired; false when another configuration or GDB session owns the probe.
 * @note A successful acquisition must be paired with unlock even if configuration fails.
 */
bool probe_debug_configuration_lock(void);
/**
 * @brief Release the idle-state reservation acquired for configuration.
 * @pre The calling task successfully acquired probe_debug_configuration_lock.
 * @note Task context only. Pair every successful lock with exactly one unlock, including
 *       configuration error paths. The reservation is not a recursive mutex.
 */
void probe_debug_configuration_unlock(void);
#endif
