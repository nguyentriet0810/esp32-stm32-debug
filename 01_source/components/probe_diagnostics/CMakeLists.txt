# SPDX-License-Identifier: GPL-3.0-or-later
# @file CMakeLists.txt
# @brief Boot-lifetime service counters, with short task-context snapshot locking.
idf_component_register(SRCS "probe_diagnostics.c" INCLUDE_DIRS "include" PRIV_REQUIRES freertos)
if(NOT CMAKE_BUILD_EARLY_EXPANSION)
    include("${CMAKE_CURRENT_LIST_DIR}/../../cmake/project_options.cmake")
    probe_apply_c_options(${COMPONENT_LIB} SDK_ADAPTER)
endif()
