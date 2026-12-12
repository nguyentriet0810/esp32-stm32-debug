/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_diagnostics.h @brief Copied service counters; no target access or allocation. */
#ifndef PROBE_DIAGNOSTICS_H
#define PROBE_DIAGNOSTICS_H
#include <stdbool.h>
#include <stdint.h>

typedef enum
{
    PROBE_DIAGNOSTICS_GDB,
    PROBE_DIAGNOSTICS_LIVE
} probe_diagnostics_channel_t;

typedef enum
{
    PROBE_DIAGNOSTICS_OPEN,
    PROBE_DIAGNOSTICS_CLOSE,
    PROBE_DIAGNOSTICS_REJECT,
    PROBE_DIAGNOSTICS_HANDOFF_ERROR,
    PROBE_DIAGNOSTICS_IO_ERROR,
    PROBE_DIAGNOSTICS_IDLE_TIMEOUT,
    PROBE_DIAGNOSTICS_PROTOCOL_TIMEOUT
} probe_diagnostics_connection_event_t;

/** @brief Frame outcome; SLEEP is distinct from actual SWD-owner contention. */
typedef enum
{
    PROBE_DIAGNOSTICS_PING,
    PROBE_DIAGNOSTICS_INVALID,
    PROBE_DIAGNOSTICS_READ_OK,
    PROBE_DIAGNOSTICS_READ_BUSY,
    PROBE_DIAGNOSTICS_READ_SLEEP,
    PROBE_DIAGNOSTICS_READ_NO_TARGET,
    PROBE_DIAGNOSTICS_READ_FAULT,
    PROBE_DIAGNOSTICS_READ_BAD_REQUEST
} probe_diagnostics_live_result_t;

/** @brief Counts since boot; OPEN/CLOSE refer to worker/owner sessions, not accept attempts. */
typedef struct
{
    uint64_t opened;
    uint64_t closed;
    uint64_t rejected;
    uint64_t handoff_errors;
    uint64_t io_errors;
    uint64_t idle_timeouts;
    uint64_t protocol_timeouts;
    bool active;
} probe_diagnostics_connection_t;

/** @brief Microsecond durations, accumulated across completed operations. */
typedef struct
{
    uint64_t count;
    uint64_t total_us;
    uint64_t last_us;
    uint64_t max_us;
} probe_diagnostics_timing_t;

typedef struct
{
    probe_diagnostics_connection_t gdb;
    probe_diagnostics_connection_t live;
    uint64_t gdb_packets;
    uint64_t gdb_rx_bytes;
    uint64_t gdb_tx_bytes;
    uint64_t gdb_recoveries;
    uint64_t gdb_scan_releases;
    uint64_t live_frames;
    uint64_t live_pings;
    uint64_t live_invalid;
    uint64_t live_oversized;
    uint64_t read_ok;
    uint64_t read_busy;
    uint64_t read_sleep;
    uint64_t read_no_target;
    uint64_t read_fault;
    uint64_t read_bad_request;
    uint64_t valid_items;
    uint64_t null_items;
    uint64_t sample_bytes;
    probe_diagnostics_timing_t read;  /**< Worker time inside the read API, including wait. */
    probe_diagnostics_timing_t owner; /**< MEM-AP work for reads actually started. */
    probe_diagnostics_timing_t wait;  /**< Submission to owner start, excluding cancellations. */
} probe_diagnostics_t;

/**
 * @brief Copy a coherent snapshot of boot-lifetime, saturating uint64 counters.
 * @param[out] snapshot Caller storage; NULL is ignored.
 * @note Task context only. Lock covers only fixed-size memory; no SWD, I/O or heap.
 *       Counters reset only on boot. Durations exclude encoding/socket transmission.
 */
void probe_diagnostics_get(probe_diagnostics_t *snapshot);
/**
 * @brief Record a service connection event after its outcome is known.
 * @param[in] channel GDB or Live Watch; invalid enum values are ignored.
 * @param[in] event One connection outcome; invalid values are ignored.
 * @note Task context only, outside SWD bit timing. CLOSE follows completed cleanup.
 */
void probe_diagnostics_connection(probe_diagnostics_channel_t channel,
                                  probe_diagnostics_connection_event_t event);

/**
 * @brief Count a dispatched RSP packet, excluding transport EOT.
 * @note Called by the SWD owner outside the pin timing loop.
 */
void probe_diagnostics_gdb_packet(void);

/**
 * @brief Count a backend exception after recovery.
 * @note Called by the SWD owner outside the pin timing loop.
 */
void probe_diagnostics_gdb_recovery(void);

/**
 * @brief Count a successful detach of residual scan state.
 * @note Called by the SWD owner outside the pin timing loop.
 */
void probe_diagnostics_gdb_scan_release(void);
/**
 * @brief Count bytes actually transferred by the GDB socket, including RSP framing/ACK.
 * @param[in] bytes Positive transferred bytes.
 * @param[in] transmit true for send, false for receive.
 * @note Owner task only, after socket I/O and outside SWD timing.
 */
void probe_diagnostics_gdb_transfer(uint32_t bytes, bool transmit);
/**
 * @brief Record a processed Live Watch frame, independently of delivery to its socket.
 * @param[in] result Frame classification; read failures have disjoint outcome counters.
 * @param[in] oversized true only for an INVALID frame discarded through its newline.
 * @param[in] valid_items Valid regions in an OK batch; ignored for all other outcomes.
 * @param[in] null_items Null regions in an OK batch; ignored for all other outcomes.
 * @param[in] bytes Valid payload bytes in an OK batch; ignored for other outcomes.
 * @param[in] elapsed_us Duration of the read API, including scheduling/owner wait;
 *                       ignored for PING/INVALID frames.
 * @note Worker task only. Each frame is recorded once before encoding/sending.
 */
void probe_diagnostics_live_result(probe_diagnostics_live_result_t result, bool oversized,
                                   uint32_t valid_items, uint32_t null_items, uint32_t bytes,
                                   uint64_t elapsed_us);
/**
 * @brief Record an executed owner read job, including failed/no-target/sleep jobs.
 * @param[in] wait_us Time from mailbox submission to starting the owner read.
 * @param[in] elapsed_us Time inside the MEM-AP read adapter, including DP/AP setup.
 * @note SWD owner only, after the adapter returns. Cancelled/busy jobs are excluded.
 */
void probe_diagnostics_live_owner(uint64_t wait_us, uint64_t elapsed_us);
#endif
