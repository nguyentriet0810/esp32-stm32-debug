# SPDX-License-Identifier: GPL-3.0-or-later
# @file wb0_source.cmake
# @brief Correct the WB0 programmable base address in the generated driver.
# Guarded integration copy: ST CMSIS NVM_BASE is 0x10040000, not boot ROM 0x10000000.
file(READ "${probe_wb0_input}" probe_wb0_source)
set(probe_wb0_anchor "#define STM32WB0_FLASH_BANK_BASE 0x10000000U")
string(REGEX MATCHALL "#define STM32WB0_FLASH_BANK_BASE 0x[0-9a-fA-F]+U" probe_wb0_matches "${probe_wb0_source}")
list(LENGTH probe_wb0_matches probe_wb0_count)
if(NOT probe_wb0_count EQUAL 1 OR NOT "${probe_wb0_source}" MATCHES "${probe_wb0_anchor}")
    message(FATAL_ERROR "WB0 flash-base integration anchor missing; review the pinned upstream driver")
endif()
string(REPLACE "${probe_wb0_anchor}" "#define STM32WB0_FLASH_BANK_BASE 0x10040000U" probe_wb0_source "${probe_wb0_source}")
get_filename_component(probe_wb0_directory "${probe_wb0_output}" DIRECTORY)
file(MAKE_DIRECTORY "${probe_wb0_directory}")
file(WRITE "${probe_wb0_output}" "${probe_wb0_source}")
