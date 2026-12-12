/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_target.h @brief Copied target identity; factory flash size never implies RAM size.
 */
#ifndef PROBE_TARGET_H
#define PROBE_TARGET_H
#include <stdbool.h>
#include <stdint.h>

typedef enum
{
    /* This diagnostic path covers F1/F4. The monitor uses the broader magic_info profiles. */
    PROBE_TARGET_OTHER,
    PROBE_TARGET_STM32F1,
    PROBE_TARGET_F1_COMPATIBLE,
    PROBE_TARGET_STM32F4
} probe_target_family_t;

typedef enum
{
    PROBE_TARGET_GROUP_UNKNOWN,
    PROBE_TARGET_F1_LOW,
    PROBE_TARGET_F1_MEDIUM,
    PROBE_TARGET_F1_HIGH,
    PROBE_TARGET_F1_XL,
    PROBE_TARGET_F1_CONNECTIVITY,
    PROBE_TARGET_F1_VALUE_LOW_MEDIUM,
    PROBE_TARGET_F1_VALUE_HIGH,
    PROBE_TARGET_F1_COMPATIBLE_MEDIUM,
    PROBE_TARGET_F4_40X_41X,
    PROBE_TARGET_F4_42X_43X,
    PROBE_TARGET_F4_401_BC,
    PROBE_TARGET_F4_401_DE,
    PROBE_TARGET_F4_410,
    PROBE_TARGET_F4_411,
    PROBE_TARGET_F4_412,
    PROBE_TARGET_F4_413_423,
    PROBE_TARGET_F4_446,
    PROBE_TARGET_F4_469_479
} probe_target_group_t;

typedef struct
{
    /* Use flash_kib and uid only when signature_valid is true. */
    uint32_t cpuid;
    uint32_t idcode;
    probe_target_family_t family;
    probe_target_group_t group;
    uint16_t flash_kib;
    uint8_t uid[12];
    bool signature_valid;
} probe_target_info_t;

/**
 * @brief Format a diagnostic family name without accessing the target.
 * @param[in] family Classification from a copied target snapshot.
 * @return Static string, or "OTHER" for unrecognized values.
 * @note The caller must leave the string unchanged.
 */
const char *probe_target_family_name(probe_target_family_t family);

/**
 * @brief Format a diagnostic group name without accessing the target.
 * @param[in] group Classification from a copied target snapshot.
 * @return Static string, or "UNKNOWN" for unrecognized values.
 * @note The caller must leave the string unchanged.
 */
const char *probe_target_group_name(probe_target_group_t group);

/**
 * @brief Format a 96-bit UID in W0, W1, W2 order using lowercase hexadecimal.
 * @param[in] uid Twelve bytes in target memory order, little-endian within each word.
 * @param[out] output Caller buffer of 25 bytes including the terminator.
 * @return False on NULL, all-zero or all-ones input. Clears output when possible.
 * @pre Input and output storage must be disjoint.
 * @note Pure conversion. Neither pointer is retained.
 */
bool probe_target_uid_format(const uint8_t uid[12], char output[25]);
#endif
