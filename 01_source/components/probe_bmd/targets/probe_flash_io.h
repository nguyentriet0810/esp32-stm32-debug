/* SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * @file probe_flash_io.h
 * @brief Translate BMD memory errors and exceptions into a single success flag.
 *
 * The SWD owner runs each transfer inside a BMD exception frame. The volatile result
 * survives a nonlocal exit from TRY. Only a completed, error-free transfer returns true.
 */
#ifndef PROBE_FLASH_IO_H
#define PROBE_FLASH_IO_H
#include "general.h"
#include "target_internal.h"
#include "exception.h"
#include <string.h>

/**
 * @brief Read one 32-bit target value in a controller transaction.
 * @param[in] target Borrowed BMD target with an active memory interface.
 * @param[in] address Target byte address aligned to 4 bytes.
 * @param[out] value Caller storage, usable only on success.
 * @return False on bus error or backend exception.
 * @pre Call from the SWD owner with valid arguments.
 */
static inline bool probe_flash_read(target_s *target, uint32_t address, uint32_t *value)
{
    *value = 0U;
    volatile bool success = false;
    TRY(EXCEPTION_ALL)
    {
        success = !target_mem32_read(target, value, address, sizeof(*value));
    }
    CATCH()
    {
    default:
        break;
    }
    return success;
}

/**
 * @brief Write one 32-bit target value in a controller transaction.
 * @param[in] target Borrowed BMD target with an active memory interface.
 * @param[in] address Target byte address aligned to 4 bytes.
 * @param[in] value Word to transfer.
 * @return False on bus error or backend exception.
 * @pre Call from the SWD owner with valid arguments.
 */
static inline bool probe_flash_write(target_s *target, uint32_t address, uint32_t value)
{
    volatile bool success = false;
    TRY(EXCEPTION_ALL)
    {
        success = !target_mem32_write(target, address, &value, sizeof(value));
    }
    CATCH()
    {
    default:
        break;
    }
    return success;
}

/**
 * @brief Read one 16-bit target value in a controller transaction.
 * @param[in] target Borrowed BMD target with an active memory interface.
 * @param[in] address Target byte address aligned to 2 bytes.
 * @param[out] value Caller storage, usable only on success.
 * @return False on bus error or backend exception.
 * @pre Call from the SWD owner with valid arguments.
 */
static inline bool probe_flash_read16(target_s *target, uint32_t address, uint16_t *value)
{
    *value = 0U;
    volatile bool success = false;
    TRY(EXCEPTION_ALL)
    {
        success = !target_mem32_read(target, value, address, sizeof(*value));
    }
    CATCH()
    {
    default:
        break;
    }
    return success;
}

/**
 * @brief Validate a complete Flash request before the first controller write.
 * @param[in] flash Registered region, borrowed for the duration of the check.
 * @param[in] address First target byte address.
 * @param[in] length Request length in bytes.
 * @param[in] alignment Erase or program granularity in bytes.
 * @return True if the request is nonempty, aligned and entirely inside the region.
 * @note Widen both exclusive ends so a 32-bit address wrap cannot pass the bounds check.
 */
static inline bool probe_flash_contains(const target_flash_s *flash, uint32_t address,
                                        size_t length, size_t alignment)
{
    return length != 0U && alignment != 0U && (address % alignment) == 0U &&
           (length % alignment) == 0U && address >= flash->start &&
           (uint64_t)address + length <= (uint64_t)flash->start + flash->length;
}
#endif
