# SPDX-License-Identifier: GPL-3.0-or-later
# @file cortexm_source.cmake
# @brief Insert WBA and WL3 detection into the generated Cortex-M scanner.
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
get_filename_component(probe_cortexm_directory "${probe_cortexm_output}" DIRECTORY)
file(MAKE_DIRECTORY "${probe_cortexm_directory}")
file(WRITE "${probe_cortexm_output}" "${probe_cortexm_source}")
