# SPDX-License-Identifier: GPL-3.0-or-later
# @file CMakeLists.txt
# @brief Bounded NDJSON Live Watch listener and pure protocol codec.
idf_component_register(
    SRCS "probe_live_watch.c" "probe_live_protocol.c"
    INCLUDE_DIRS "include" REQUIRES esp_common
    PRIV_REQUIRES probe_debug probe_diagnostics lwip freertos esp_timer log)
if(NOT CMAKE_BUILD_EARLY_EXPANSION)
    include("${CMAKE_CURRENT_LIST_DIR}/../../cmake/project_options.cmake")
    probe_apply_c_options(${COMPONENT_LIB} SDK_ADAPTER)
endif()
