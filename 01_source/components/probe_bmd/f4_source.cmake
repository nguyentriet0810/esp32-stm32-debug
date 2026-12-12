# SPDX-License-Identifier: GPL-3.0-or-later
# @file f4_source.cmake
# @brief Apply the local capacity and bank selection rules to the F4 build copy.
# Generate a guarded integration copy of the pinned driver; never edit the submodule.
# Inputs: probe_f4_input, probe_f4_output. Reconfigure must fail if upstream anchors drift.

function(probe_f4_replace_once needle replacement)
    string(FIND "${probe_f4_content}" "${needle}" probe_f4_position)
    if(probe_f4_position EQUAL -1)
        message(FATAL_ERROR "Pinned STM32F4 integration anchor missing; review backend update")
    endif()
    string(LENGTH "${needle}" probe_f4_length)
    math(EXPR probe_f4_after "${probe_f4_position} + ${probe_f4_length}")
    string(SUBSTRING "${probe_f4_content}" ${probe_f4_after} -1 probe_f4_tail)
    string(FIND "${probe_f4_tail}" "${needle}" probe_f4_duplicate)
    if(NOT probe_f4_duplicate EQUAL -1)
        message(FATAL_ERROR "Ambiguous STM32F4 integration anchor; review backend update")
    endif()
    string(REPLACE "${needle}" "${replacement}" probe_f4_content "${probe_f4_content}")
    set(probe_f4_content "${probe_f4_content}" PARENT_SCOPE)
endfunction()

file(READ "${probe_f4_input}" probe_f4_content)
probe_f4_replace_once("#include \"stm32_common.h\""
    "#include \"stm32_common.h\"\n#include \"probe_stm32f4_geometry.h\"")

set(probe_f4_anchor [=[	/* And then grab back all the part properties used to configure the memory map */]=])
set(probe_f4_capacity [=[	/* Probe integration: size F4 geometry from the factory signature after halt.
	 * F2/F7 retain their pinned driver behavior. Invalid F4 signatures fail closed. */
	if (!stm32f4_device_is_f7(target->part_id) && target->part_id != ID_STM32F20X) {
		uint16_t factory_kib = 0U;
		if (target_mem32_read(target, &factory_kib, STM32F4_FLASH_SIZE, sizeof(factory_kib)) ||
			!probe_stm32f4_flash_valid(factory_kib)) {
			DEBUG_WARN("F4 factory flash signature unavailable or invalid\n");
			return false;
		}
		max_flashsize = factory_kib;
	}
]=])
probe_f4_replace_once("${probe_f4_anchor}" "${probe_f4_capacity}\n${probe_f4_anchor}")

set(probe_f4_old_bank [=[		if (dual_bank && max_flashsize < 2048U) {
			/* Check the dual-bank status on 1MiB Flash devices */
			const uint32_t option_ctrl = target_mem32_read32(target, STM32F4_FPEC_OPTION_CTRL);
			use_dual_bank = !(option_ctrl & STM32F4_FPEC_OPTION_CTRL_DB1M);
		}]=])
set(probe_f4_new_bank [=[		if (dual_bank) {
			/* RM0090/RM0386: DB1M=1 selects two banks on a 1 MiB F4. */
			uint32_t option_ctrl = 0U;
			if (max_flashsize == 1024U && target_mem32_read(target, &option_ctrl,
				STM32F4_FPEC_OPTION_CTRL, sizeof(option_ctrl)))
				return false;
			use_dual_bank = probe_stm32f4_dual_bank(max_flashsize, true,
				(option_ctrl & STM32F4_FPEC_OPTION_CTRL_DB1M) != 0U);
		}]=])
probe_f4_replace_once("${probe_f4_old_bank}" "${probe_f4_new_bank}")

set(probe_f4_write TRUE)
if(EXISTS "${probe_f4_output}")
    file(READ "${probe_f4_output}" probe_f4_previous)
    if(probe_f4_previous STREQUAL probe_f4_content)
        set(probe_f4_write FALSE)
    endif()
endif()
if(probe_f4_write)
    file(WRITE "${probe_f4_output}" "${probe_f4_content}")
endif()
