/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_stm32f4_geometry.h @brief Pure F4 factory-capacity and bank-mode policy. */
#ifndef PROBE_STM32F4_GEOMETRY_H
#define PROBE_STM32F4_GEOMETRY_H
#include <stdbool.h>
#include <stdint.h>

/**
 * @brief Check family-wide capacity before using it to size the F4 map.
 * @param[in] flash_kib Factory capacity in KiB.
 * @return True for 64 KiB or multiples of 128 KiB through 2 MiB.
 * @note This check alone cannot identify a specific part.
 */
static inline bool probe_stm32f4_flash_valid(uint16_t flash_kib)
{
    /* The 64 KiB F410 has only small sectors. Larger parts end on 128 KiB sectors. */
    return (flash_kib == 64U) ||
           ((flash_kib >= 128U) && (flash_kib <= 2048U) && ((flash_kib % 128U) == 0U));
}

/**
 * @brief Select the layout used to convert sector indices to bank-local numbers.
 * @param[in] flash_kib Validated factory capacity in KiB.
 * @param[in] capable Whether this controller supports a second bank.
 * @param[in] db1m DB1M option sampled for a 1 MiB device.
 * @return True for capable 2 MiB devices or capable 1 MiB devices with DB1M set.
 */
static inline bool probe_stm32f4_dual_bank(uint16_t flash_kib, bool capable, bool db1m)
{
    return capable && ((flash_kib == 2048U) || ((flash_kib == 1024U) && db1m));
}
#endif
