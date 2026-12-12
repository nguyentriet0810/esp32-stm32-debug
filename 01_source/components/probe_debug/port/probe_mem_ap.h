/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_mem_ap.h @brief Owner-only non-intrusive ADIv5 memory access. */
#ifndef PROBE_MEM_AP_H
#define PROBE_MEM_AP_H
#include "probe_memory.h"
#include "probe_target.h"
struct target;
/** @brief Discard the last inspected map/AP/UID before a new identity attempt. Owner only. */
void probe_mem_ap_forget_target(void);

/**
 * @brief Bind the standalone RAM map and access port to one inspected chip.
 * @param[in] target Borrowed Cortex-M target with its RAM and Flash lists.
 * @param[in] cpuid ARM CPUID read during inspection.
 * @param[in] device_address Aligned byte address of the device ID register.
 * @param[in] device_id Expected complete register value.
 * @param[in] uid_address Byte address of the first factory UID word.
 * @param[in] uid_words Number of meaningful 32-bit words, two or three.
 * @param[in] uid Twelve readable bytes, including unused storage for a shorter UID.
 * @pre SWD owner only, after successful identity reads.
 * @note Copies values only. A rejected map or AP disables standalone reuse until reinspection.
 */
void probe_mem_ap_remember_target(struct target *target, uint32_t cpuid, uint32_t device_address,
                                  uint32_t device_id, uint32_t uid_address, uint8_t uid_words,
                                  const uint8_t uid[12]);

/** @brief Invalidate the private standalone AP after GDB changes the bus context. */
void probe_mem_ap_invalidate(void);
/** @brief Release debug state left by unattached scans before freeing their targets. */
void probe_mem_ap_release_scan(void);
/** @brief Refine an attached F1 flash map from its factory size; owner only, never in flash mode.
 */
void probe_mem_ap_refine_f1_map(void);

/**
 * @brief Read core and F1/F4 diagnostic data without a scan or a forced halt.
 * @param[out] info Non-NULL owner storage cleared before selecting the access port.
 * @param[in] standalone Allow private AP setup outside a GDB session.
 * @return OK, NO_TARGET, FAULT or SLEEP. Check signature_valid before using UID or size.
 * @pre SWD owner only, between complete backend operations.
 * @note OTHER can be a successful core read without any family signature.
 */
probe_memory_result_t probe_mem_ap_identify(probe_target_info_t *info, bool standalone);
/**
 * @brief Read a bounded batch through MEM-AP, without scanning or halting the core.
 * @param[in,out] batch Owner-private job with validated ranges and inline result storage.
 * @param[in] standalone Permit DP/AP-only initialization when no GDB session is open.
 * @return Protocol result; individual inaccessible ranges have valid=false.
 * @pre Call only on core 1 between complete GDB backend operations.
 */
probe_memory_result_t probe_mem_ap_read(probe_memory_batch_t *batch, bool standalone);
#endif
