# SPDX-License-Identifier: GPL-3.0-or-later
# @file CMakeLists.txt
# @brief LAN discovery service and SDK-independent protocol codec.

idf_component_register(
    SRCS "probe_discovery.c" "probe_discovery_protocol.c"
    INCLUDE_DIRS "include" REQUIRES esp_common
    PRIV_REQUIRES probe_debug probe_live_watch esp_wifi esp_hw_support esp_app_format lwip freertos log)

if(NOT CMAKE_BUILD_EARLY_EXPANSION)
    include("${CMAKE_CURRENT_LIST_DIR}/../../cmake/project_options.cmake")
    probe_apply_c_options(${COMPONENT_LIB} SDK_ADAPTER)
endif()
