# SPDX-License-Identifier: GPL-3.0-or-later

# @file CMakeLists.txt
# @brief Build adapter for the pinned Black Magic Debug backend and libc shim.
#
# Compiles the selected upstream core/STM32 sources and force-includes the compatibility ABI
# without editing the submodule.

get_filename_component(bmd_dir "${CMAKE_CURRENT_LIST_DIR}/../../external/blackmagic" ABSOLUTE)
set(bmd_src "${bmd_dir}/src")
set(core command.c crc32.c exception.c gdb_main.c gdb_packet.c hex_utils.c maths_utils.c
    morse.c remote.c timing.c)
set(targets adi.c adiv5.c adiv5_jtag.c adiv5_swd.c adiv6.c gdb_reg.c jtag_devs.c
    jtag_scan.c onboard_flash.c semihosting.c sfdp.c spi.c target.c target_flash.c target_probe.c
    cortex.c cortexm.c stm32_common.c stm32f1.c stm32f4.c stm32g0.c stm32h5.c stm32h7.c
    stm32h7rs.c stm32l0.c stm32l4.c stm32mp15.c stm32wb0.c)
list(TRANSFORM core PREPEND "${bmd_src}/")
list(TRANSFORM targets PREPEND "${bmd_src}/target/")
set(probe_f4_input "${bmd_src}/target/stm32f4.c")
set(probe_f4_output "${CMAKE_CURRENT_BINARY_DIR}/generated/stm32f4_probe.c")
include("${CMAKE_CURRENT_LIST_DIR}/f4_source.cmake")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${probe_f4_input}")
list(REMOVE_ITEM targets "${probe_f4_input}")
list(APPEND targets "${probe_f4_output}")
set(probe_wb0_input "${bmd_src}/target/stm32wb0.c")
set(probe_wb0_output "${CMAKE_CURRENT_BINARY_DIR}/generated/stm32wb0_probe.c")
include("${CMAKE_CURRENT_LIST_DIR}/wb0_source.cmake")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${probe_wb0_input}")
list(REMOVE_ITEM targets "${probe_wb0_input}")
list(APPEND targets "${probe_wb0_output}")
set(probe_cortexm_input "${bmd_src}/target/cortexm.c")
set(probe_cortexm_output "${CMAKE_CURRENT_BINARY_DIR}/generated/cortexm_probe.c")
include("${CMAKE_CURRENT_LIST_DIR}/cortexm_source.cmake")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${probe_cortexm_input}")
list(REMOVE_ITEM targets "${probe_cortexm_input}")
list(APPEND targets "${probe_cortexm_output}")
set(VCS_TAG "v2.1.0-449730f8 MAGIC-${PROJECT_VER}")
configure_file("${bmd_src}/include/version.h.in"
    "${CMAKE_CURRENT_BINARY_DIR}/generated/version.h" @ONLY)
idf_component_register(
    SRCS ${core} ${targets} "port/libc_compat.c"
         "targets/probe_stm32wba.c" "targets/probe_stm32wl3.c"
    INCLUDE_DIRS "port" "${bmd_src}/include" "${bmd_src}" "${bmd_src}/target"
    PRIV_INCLUDE_DIRS "${CMAKE_CURRENT_BINARY_DIR}/generated"
    WHOLE_ARCHIVE)
target_compile_definitions(${COMPONENT_LIB} PUBLIC
    CONFIG_POINTER_SIZE=4 NO_LIBOPENCM3=1 ADVERTISE_NOACKMODE=1)
target_compile_definitions(${COMPONENT_LIB} PRIVATE CONFIG_CORTEXM=1 CONFIG_STM=1)
target_compile_options(${COMPONENT_LIB} PUBLIC
    -include "${CMAKE_CURRENT_LIST_DIR}/port/libc_compat.h")
