/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_diagnostics.c @brief Short, task-only counter updates and copied snapshots. */
#include "probe_diagnostics.h"
#include <stddef.h>
#include "freertos/FreeRTOS.h"
#include "freertos/portmacro.h"

static portMUX_TYPE diagnostics_lock = portMUX_INITIALIZER_UNLOCKED;
static probe_diagnostics_t diagnostics;

/** @brief Preserve monotonic counters even if a test or very long uptime reaches the limit. */
static void diagnostics_add(uint64_t *value, uint64_t increment)
{
    *value = (increment > UINT64_MAX - *value) ? UINT64_MAX : *value + increment;
}

/** @brief Accumulate one duration in microseconds while the caller holds the lock. */
static void diagnostics_time(probe_diagnostics_timing_t *timing, uint64_t elapsed_us)
{
    diagnostics_add(&timing->count, 1U);
    diagnostics_add(&timing->total_us, elapsed_us);
    timing->last_us = elapsed_us;
    if (elapsed_us > timing->max_us)
    {
        timing->max_us = elapsed_us;
    }
}

/** @brief Copy all counters together so a reader cannot see torn 64-bit values. */
void probe_diagnostics_get(probe_diagnostics_t *snapshot)
{
    if (snapshot != NULL)
    {
        portENTER_CRITICAL(&diagnostics_lock);
        *snapshot = diagnostics;
        portEXIT_CRITICAL(&diagnostics_lock);
    }
}

/** @brief Track session ownership separately from rejected sockets. */
void probe_diagnostics_connection(probe_diagnostics_channel_t channel,
                                  probe_diagnostics_connection_event_t event)
{
    if ((channel == PROBE_DIAGNOSTICS_GDB) || (channel == PROBE_DIAGNOSTICS_LIVE))
    {
        portENTER_CRITICAL(&diagnostics_lock);
        probe_diagnostics_connection_t *connection =
            (channel == PROBE_DIAGNOSTICS_GDB) ? &diagnostics.gdb : &diagnostics.live;
        switch (event)
        {
        case PROBE_DIAGNOSTICS_OPEN:
            diagnostics_add(&connection->opened, 1U);
            connection->active = true;
            break;
        case PROBE_DIAGNOSTICS_CLOSE:
            diagnostics_add(&connection->closed, 1U);
            connection->active = false;
            break;
        case PROBE_DIAGNOSTICS_REJECT:
            diagnostics_add(&connection->rejected, 1U);
            break;
        case PROBE_DIAGNOSTICS_HANDOFF_ERROR:
            diagnostics_add(&connection->handoff_errors, 1U);
            break;
        case PROBE_DIAGNOSTICS_IO_ERROR:
            diagnostics_add(&connection->io_errors, 1U);
            break;
        case PROBE_DIAGNOSTICS_IDLE_TIMEOUT:
            diagnostics_add(&connection->idle_timeouts, 1U);
            break;
        case PROBE_DIAGNOSTICS_PROTOCOL_TIMEOUT:
            diagnostics_add(&connection->protocol_timeouts, 1U);
            break;
        default:
            break;
        }
        portEXIT_CRITICAL(&diagnostics_lock);
    }
}

/** @brief Count one packet dispatched to the backend. */
void probe_diagnostics_gdb_packet(void)
{
    portENTER_CRITICAL(&diagnostics_lock);
    diagnostics_add(&diagnostics.gdb_packets, 1U);
    portEXIT_CRITICAL(&diagnostics_lock);
}

/** @brief Count backend exceptions handled by the owner. */
void probe_diagnostics_gdb_recovery(void)
{
    portENTER_CRITICAL(&diagnostics_lock);
    diagnostics_add(&diagnostics.gdb_recoveries, 1U);
    portEXIT_CRITICAL(&diagnostics_lock);
}

/** @brief Count residual scan targets successfully detached. */
void probe_diagnostics_gdb_scan_release(void)
{
    portENTER_CRITICAL(&diagnostics_lock);
    diagnostics_add(&diagnostics.gdb_scan_releases, 1U);
    portEXIT_CRITICAL(&diagnostics_lock);
}

/** @brief Account for actual socket bytes in the selected direction. */
void probe_diagnostics_gdb_transfer(uint32_t bytes, bool transmit)
{
    portENTER_CRITICAL(&diagnostics_lock);
    diagnostics_add(transmit ? &diagnostics.gdb_tx_bytes : &diagnostics.gdb_rx_bytes, bytes);
    portEXIT_CRITICAL(&diagnostics_lock);
}

/** @brief Classify a frame once, adding payload bytes only for valid items. */
void probe_diagnostics_live_result(probe_diagnostics_live_result_t result, bool oversized,
                                   uint32_t valid_items, uint32_t null_items, uint32_t bytes,
                                   uint64_t elapsed_us)
{
    if ((unsigned int)result <= (unsigned int)PROBE_DIAGNOSTICS_READ_BAD_REQUEST)
    {
        portENTER_CRITICAL(&diagnostics_lock);
        diagnostics_add(&diagnostics.live_frames, 1U);
        switch (result)
        {
        case PROBE_DIAGNOSTICS_PING:
            diagnostics_add(&diagnostics.live_pings, 1U);
            break;
        case PROBE_DIAGNOSTICS_INVALID:
            diagnostics_add(&diagnostics.live_invalid, 1U);
            if (oversized)
            {
                diagnostics_add(&diagnostics.live_oversized, 1U);
            }
            break;
        case PROBE_DIAGNOSTICS_READ_OK:
            diagnostics_add(&diagnostics.read_ok, 1U);
            diagnostics_add(&diagnostics.valid_items, valid_items);
            diagnostics_add(&diagnostics.null_items, null_items);
            diagnostics_add(&diagnostics.sample_bytes, bytes);
            break;
        case PROBE_DIAGNOSTICS_READ_BUSY:
            diagnostics_add(&diagnostics.read_busy, 1U);
            break;
        case PROBE_DIAGNOSTICS_READ_SLEEP:
            diagnostics_add(&diagnostics.read_sleep, 1U);
            break;
        case PROBE_DIAGNOSTICS_READ_NO_TARGET:
            diagnostics_add(&diagnostics.read_no_target, 1U);
            break;
        case PROBE_DIAGNOSTICS_READ_FAULT:
            diagnostics_add(&diagnostics.read_fault, 1U);
            break;
        case PROBE_DIAGNOSTICS_READ_BAD_REQUEST:
            diagnostics_add(&diagnostics.read_bad_request, 1U);
            break;
        default:
            break;
        }
        if ((result != PROBE_DIAGNOSTICS_PING) && (result != PROBE_DIAGNOSTICS_INVALID))
        {
            diagnostics_time(&diagnostics.read, elapsed_us);
        }
        portEXIT_CRITICAL(&diagnostics_lock);
    }
}

/** @brief Separate time waiting for the owner from time spent on MEM-AP. */
void probe_diagnostics_live_owner(uint64_t wait_us, uint64_t elapsed_us)
{
    portENTER_CRITICAL(&diagnostics_lock);
    diagnostics_time(&diagnostics.owner, elapsed_us);
    diagnostics_time(&diagnostics.wait, wait_us);
    portEXIT_CRITICAL(&diagnostics_lock);
}
