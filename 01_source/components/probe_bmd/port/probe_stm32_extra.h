/* SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * @file probe_stm32_extra.h
 * @brief Extra target probes called from the project build of the Cortex-M scanner.
 */
#ifndef PROBE_STM32_EXTRA_H
#define PROBE_STM32_EXTRA_H
#include "target.h"

/**
 * @brief Identify WBA silicon and register the regions the driver can expose.
 * @param[in,out] target BMD-owned Cortex-M candidate with an active debug connection.
 * @return True for a recognized part, even if only RAM could be registered.
 * @pre Called by the SWD owner during target detection.
 * @note TrustZone, protection or unsupported bank geometry can leave Flash unavailable.
 */
bool stm32wba_probe(target_s *target);

/**
 * @brief Identify WL3 silicon and register the regions the driver can expose.
 * @param[in,out] target BMD-owned Cortex-M candidate with an active debug connection.
 * @return True for a recognized part, even if only RAM could be registered.
 * @pre Called by the SWD owner during target detection.
 * @note Protection or allocation failure can leave Flash unavailable.
 */
bool stm32wl3_probe(target_s *target);
#endif
