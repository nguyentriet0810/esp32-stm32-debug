/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_target_model.h @brief Pure F1/F4 decoding and conservative F1 flash map limits. */
#ifndef PROBE_TARGET_MODEL_H
#define PROBE_TARGET_MODEL_H
#include <stddef.h>
#include "probe_target.h"

/**
 * @brief Decode F1 groups only on Cortex-M3 cores.
 * @param[in] cpuid Raw ARM CPUID register.
 * @param[in] idcode DBGMCU IDCODE with DEV_ID in its low twelve bits.
 * @return Device group or PROBE_TARGET_GROUP_UNKNOWN on a core or device mismatch.
 */
probe_target_group_t probe_target_f1_group(uint32_t cpuid, uint32_t idcode);

/**
 * @brief Decode F4 groups only on Cortex-M4 cores.
 * @param[in] cpuid Raw ARM CPUID register.
 * @param[in] idcode DBGMCU IDCODE with DEV_ID in its low twelve bits.
 * @return Device group or PROBE_TARGET_GROUP_UNKNOWN on a core or device mismatch.
 */
probe_target_group_t probe_target_f4_group(uint32_t cpuid, uint32_t idcode);

/**
 * @brief Check the core class before attempting the F1/F4 DBGMCU read.
 * @param[in] cpuid Raw ARM CPUID register.
 * @return True for a recognized Cortex-M3 or Cortex-M4 core.
 */
bool probe_target_model_core(uint32_t cpuid);

/**
 * @brief Locate the Flash capacity field in the factory signature.
 * @param[in] family Previously identified device family.
 * @return Target byte address or zero for an unknown family.
 */
uint32_t probe_target_model_flash_address(probe_target_family_t family);

/**
 * @brief Locate the first 96-bit UID word field in the factory signature.
 * @param[in] family Previously identified device family.
 * @return Target byte address or zero for an unknown family.
 */
uint32_t probe_target_model_uid_address(probe_target_family_t family);

/**
 * @brief Check the F1/F4 fallback windows when no inspected map is required.
 * @param[in] address First target byte address.
 * @param[in] length Number of bytes requested.
 * @return True for a nonempty range within one permitted window.
 * @note A permitted window may contain unimplemented addresses.
 */
bool probe_target_model_read_range(uint32_t address, size_t length);

/**
 * @brief Classify a core without reading any factory registers.
 * @param[out] info Caller snapshot reset to an unread signature. NULL is ignored.
 * @param[in] cpuid Raw ARM CPUID register.
 * @param[in] idcode Raw DBGMCU IDCODE or zero when unavailable.
 */
void probe_target_model_identify(probe_target_info_t *info, uint32_t cpuid, uint32_t idcode);

/**
 * @brief Validate and copy a factory signature into an identified snapshot.
 * @param[in,out] info Caller snapshot with CPUID, device ID, family and group.
 * @param[in] flash_kib Factory capacity in KiB.
 * @param[in] uid Twelve independent bytes in target address order.
 * @return True on a consistent signature. Failure clears signature_valid when possible.
 * @pre Keep the UID input separate from the snapshot being updated.
 */
bool probe_target_model_signature(probe_target_info_t *info, uint16_t flash_kib,
                                  const uint8_t uid[12]);

/**
 * @brief Check family-wide F1 capacity limits.
 * @param[in] flash_kib Factory capacity in KiB.
 * @return True for multiples of 16 KiB from 16 through 1024 KiB.
 */
bool probe_target_f1_flash_valid(uint16_t flash_kib);

/**
 * @brief Limit a driver region to the factory capacity of F1 main Flash.
 * @param[in] start First byte address of the region.
 * @param[in] length Original byte length.
 * @param[in] flash_kib Factory capacity in KiB.
 * @return Remaining bytes, possibly zero. Other regions and invalid sizes leave length intact.
 */
size_t probe_target_f1_flash_clip(uint32_t start, size_t length, uint16_t flash_kib);
#endif
