/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_stm32_attach.h @brief Distinguish an erased M4 boot table from an application fault. */
#ifndef PROBE_STM32_ATTACH_H
#define PROBE_STM32_ATTACH_H

#include <stdint.h>
#include <string.h>

typedef enum
{
    PROBE_ATTACH_UNWIND,
    PROBE_ATTACH_ERASED,
    PROBE_ATTACH_READ_ERROR
} probe_attach_fault_e;

/**
 * @brief Keep a halted STM32 available for programming when boot vectors are erased.
 * @pre The Cortex-M halt poll has observed S_HALT and a fault vector catch.
 * @return The normal unwind path, an erased-vector halt, or a failed SWD read.
 *
 * After an erased reset the initial MSP is invalid. Popping an exception frame
 * can then read beyond the address space and destroy the original fault state.
 * Inspect only the active boot table, never a relocated application table.
 * This test says nothing about the rest of Flash or permission to write it.
 */
static inline probe_attach_fault_e probe_stm32_attach_fault(target_s *target)
{
    if (target->attached || target->driver == NULL || strncmp(target->driver, "STM32", 5U) != 0 ||
        (target->cpuid & CORTEX_CPUID_PARTNO_MASK) != CORTEX_M4)
        return PROBE_ATTACH_UNWIND;

    uint32_t icsr, vtor;
    if (target_mem32_read(target, &icsr, CORTEXM_ICSR, sizeof(icsr)))
        return PROBE_ATTACH_READ_ERROR;
    if (CORTEXM_ICSR_VEC_ACTIVE(icsr) != 3U) /* HardFault */
        return PROBE_ATTACH_UNWIND;
    if (target_mem32_read(target, &vtor, 0xe000ed08U, sizeof(vtor)))
        return PROBE_ATTACH_READ_ERROR;
    if (vtor != 0U && vtor != 0x08000000U)
        return PROBE_ATTACH_UNWIND;

    /* Check MSP, Reset, NMI and HardFault together, including the alias at zero. */
    uint32_t vectors[4];
    if (target_mem32_read(target, vectors, vtor, sizeof(vectors)))
        return PROBE_ATTACH_READ_ERROR;
    for (size_t i = 0U; i < 4U; ++i)
        if (vectors[i] != UINT32_MAX)
            return PROBE_ATTACH_UNWIND;
    return PROBE_ATTACH_ERASED;
}
#endif
