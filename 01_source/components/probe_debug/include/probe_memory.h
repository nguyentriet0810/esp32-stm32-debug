/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_memory.h @brief Fixed-size, pointer-free Live Watch job values. */
#ifndef PROBE_MEMORY_H
#define PROBE_MEMORY_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define PROBE_MEMORY_MAX_ITEMS 32U
#define PROBE_MEMORY_MAX_BYTES 1024U
#define PROBE_MEMORY_MAX_ITEM_BYTES 256U

typedef enum
{
    /* OK describes the batch. Check each item separately before reading its bytes. */
    PROBE_MEMORY_OK,
    PROBE_MEMORY_BUSY,
    PROBE_MEMORY_NO_TARGET,
    PROBE_MEMORY_FAULT,
    PROBE_MEMORY_BAD_REQUEST,
    PROBE_MEMORY_SLEEP
} probe_memory_result_t;

/** @brief One range and its position in the inline batch buffer. */
typedef struct
{
    uint32_t address; /**< First target byte address. */
    uint16_t length; /**< Number of consecutive bytes requested. */
    uint16_t offset; /**< First byte in the local batch data array. */
    bool valid; /**< True only when the owner read the entire range. */
} probe_memory_item_t;

/** @brief Copied job; no caller pointers cross the SWD task boundary. */
typedef struct
{
    size_t count; /**< Number of populated item descriptors. */
    size_t total; /**< Extent of the inline data buffer reserved for this job. */
    probe_memory_item_t items[PROBE_MEMORY_MAX_ITEMS];
    uint8_t data[PROBE_MEMORY_MAX_BYTES];
} probe_memory_batch_t;

#endif
