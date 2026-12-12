/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_live_protocol.h @brief Allocation-free ICD v1.1 NDJSON codec. */
#ifndef PROBE_LIVE_PROTOCOL_H
#define PROBE_LIVE_PROTOCOL_H
#include "probe_memory.h"
#define PROBE_LIVE_MAX_LINE_BYTES 4096U
typedef enum
{
    PROBE_LIVE_INVALID,
    PROBE_LIVE_PING,
    PROBE_LIVE_READ
} probe_live_op_t;
/**
 * @brief Parse a bounded JSON request (excluding newline), rejecting duplicate/unknown keys.
 * @param[in] line Borrowed length-delimited JSON bytes, no terminator required.
 * @param[in] length Bytes before newline, strictly below 4096.
 * @param[out] batch Caller-owned decoded ranges; cleared before parsing.
 * @return PING, READ or INVALID. Only READ provides a complete batch.
 * @note A rejected frame may leave partial descriptors. Never queue them for SWD.
 */
probe_live_op_t probe_live_parse(const char *line, size_t length, probe_memory_batch_t *batch);
/**
 * @brief Encode a ping, read or error reply including its terminating newline.
 * @param[in] op Parsed operation; INVALID encodes BAD_REQUEST.
 * @param[in] result Memory job status; ignored for ping/invalid operation.
 * @param[in] batch Read result with valid flags and inline bytes; required for successful read.
 * @param[in] timestamp Monotonic milliseconds, wrapping at 32 bits.
 * @param[out] output Caller-owned output including space for NUL.
 * @param[in] capacity Output byte capacity.
 * @return Sendable length excluding NUL, or zero on invalid/truncated output.
 * @note A failed item is encoded as null in its original array position.
 */
size_t probe_live_encode(probe_live_op_t op, probe_memory_result_t result,
                         const probe_memory_batch_t *batch, uint32_t timestamp, char *output,
                         size_t capacity);
#endif
