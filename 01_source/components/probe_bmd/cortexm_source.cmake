# SPDX-License-Identifier: GPL-3.0-or-later
# @file cortexm_source.cmake
# @brief Extend STM32 discovery and handle erased boot vectors during initial attach.
# Both anchors must still match the pinned upstream source before WB0 dispatch is extended.
file(READ "${probe_cortexm_input}" probe_cortexm_source)
foreach(probe_anchor IN ITEMS "#include \"target_probe.h\"" "\t\tPROBE(stm32wb0_probe);")
    string(FIND "${probe_cortexm_source}" "${probe_anchor}" probe_position)
    if(probe_position LESS 0)
        message(FATAL_ERROR "Cortex-M dispatch anchor changed; review new controller integration")
    endif()
endforeach()
string(REPLACE "#include \"target_probe.h\"" "#include \"target_probe.h\"\n#include \"probe_stm32_extra.h\"" probe_cortexm_source "${probe_cortexm_source}")
string(REPLACE "\t\tPROBE(stm32wb0_probe);" "\t\tPROBE(stm32wba_probe);\n\t\tPROBE(stm32wl3_probe);\n\t\tPROBE(stm32wb0_probe);" probe_cortexm_source "${probe_cortexm_source}")

# Keep the upstream file intact. Only intercept a confirmed fault on an already
# halted core, before the backend can pop a nonexistent exception frame.
set(probe_fault_anchor [=[	if (fault && cortexm_fault_unwind(target))
		return TARGET_HALT_FAULT;]=])
set(probe_fault_guard [=[	if (fault) {
		const probe_attach_fault_e action = probe_stm32_attach_fault(target);
		if (action == PROBE_ATTACH_READ_ERROR)
			return TARGET_HALT_ERROR;
		if (action == PROBE_ATTACH_ERASED) {
			priv->on_bkpt = false;
			return TARGET_HALT_REQUEST;
		}
		if (cortexm_fault_unwind(target))
			return TARGET_HALT_FAULT;
	}]=])
foreach(probe_anchor IN ITEMS "#include \"cortexm.h\"" "${probe_fault_anchor}")
    string(FIND "${probe_cortexm_source}" "${probe_anchor}" probe_first)
    string(FIND "${probe_cortexm_source}" "${probe_anchor}" probe_last REVERSE)
    if(probe_first LESS 0 OR NOT probe_first EQUAL probe_last)
        message(FATAL_ERROR "Cortex-M fault handling changed; review the attach guard")
    endif()
endforeach()
string(REPLACE "#include \"cortexm.h\"" "#include \"cortexm.h\"\n#include \"probe_stm32_attach.h\""
    probe_cortexm_source "${probe_cortexm_source}")
string(REPLACE "${probe_fault_anchor}" "${probe_fault_guard}" probe_cortexm_source "${probe_cortexm_source}")
get_filename_component(probe_cortexm_directory "${probe_cortexm_output}" DIRECTORY)
file(MAKE_DIRECTORY "${probe_cortexm_directory}")
file(WRITE "${probe_cortexm_output}" "${probe_cortexm_source}")
