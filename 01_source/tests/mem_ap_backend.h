/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file mem_ap_backend.h @brief Controlled ADIv5 boundary for production MEM-AP tests. */
#ifndef MEM_AP_BACKEND_H
#define MEM_AP_BACKEND_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include "probe_target.h"
#define ESP_LOGI(...) ((void)0)
#define ESP_LOGW(...) ((void)0)
#define DEBUG_ERROR(...) ((void)0)
#define CORTEXM_CPUID UINT32_C(0xe000ed00)
#define CORTEXM_DHCSR UINT32_C(0xe000edf0)
#define CORTEXM_DHCSR_C_DEBUGEN 1U
#define CORTEXM_DHCSR_S_SLEEP (1U << 18U)
#define CORTEXM_DHCSR_S_HALT (1U << 17U)
#define ADIV5_DP_DPIDR_VERSION_MASK 0xf000U
#define ADIV5_DP_DPIDR_VERSION_OFFSET 12U
#define ADIV5_DP_SELECT 8U
#define ADIV5_DP_CTRLSTAT 4U
#define ADIV5_DP_ABORT_ORUNERRCLR 16U
#define ADIV5_DP_ABORT_WDERRCLR 8U
#define ADIV5_DP_ABORT_STKERRCLR 4U
#define ADIV5_DP_ABORT_STKCMPCLR 2U
#define ADIV5_DP_CTRLSTAT_CDBGPWRUPREQ (1U << 28U)
#define ADIV5_DP_CTRLSTAT_CDBGPWRUPACK (1U << 29U)
#define ADIV5_DP_CTRLSTAT_CSYSPWRUPREQ (1U << 30U)
#define ADIV5_DP_CTRLSTAT_CSYSPWRUPACK (1U << 31U)
#define ADIV5_JTAG_TO_SWD_SELECT_SEQUENCE 0xe79eU
#define ADIV5_AP_IDR_CLASS(id) (((id) >> 13U) & 15U)
#define ADIV5_AP_IDR_CLASS_MEM 8U
typedef uint64_t target_addr64_t;
typedef struct adiv5_debug_port
{
    uint8_t version;
    uint8_t fault;
    void (*write_no_check)(void);
    void (*read_no_check)(void);
    void (*dp_read)(void);
    void (*low_access)(void);
    void (*error)(void);
    void (*abort)(void);
    void (*ap_read)(void);
    void (*ap_write)(void);
    void (*mem_read)(void);
    void (*mem_write)(void);
} adiv5_debug_port_s;
typedef struct
{
    adiv5_debug_port_s *dp;
    uint32_t idr;
    uint32_t csw;
    uint8_t apsel;
} adiv5_access_port_s;
typedef struct target_ram
{
    uint32_t start;
    size_t length;
    struct target_ram *next;
} target_ram_s;
typedef struct target_flash
{
    uint32_t start;
    size_t length;
    void *buf;
    struct target_flash *next;
} target_flash_s;
typedef struct target
{
    uint32_t cpuid;
    uint16_t part_id;
    bool attached;
    bool flash_mode;
    bool cortexm;
    size_t map_transfer_offset;
    struct target *next;
    target_flash_s *flash;
    target_ram_s *ram;
    adiv5_access_port_s *ap;
} target_s;
extern target_s *target_list;
extern target_s *cur_target;
extern bool gdb_target_running;
typedef struct
{
    void (*seq_out)(uint32_t, size_t);
} swd_proc_s;
extern swd_proc_s swd_proc;
void mem_ap_test_nop(void);
#define adiv5_swd_write_no_check mem_ap_test_nop
#define adiv5_swd_read_no_check mem_ap_test_nop
#define adiv5_swd_read mem_ap_test_nop
#define adiv5_swd_raw_access mem_ap_test_nop
#define adiv5_swd_clear_error mem_ap_test_nop
#define adiv5_swd_abort mem_ap_test_nop
#define adiv5_ap_reg_read mem_ap_test_nop
#define adiv5_ap_reg_write mem_ap_test_nop
#define adiv5_mem_read_bytes mem_ap_test_nop
#define adiv5_mem_write_bytes mem_ap_test_nop
void swdptap_init(void);
void probe_swd_drive(bool enabled);
uint32_t platform_time_ms(void);
uint32_t adiv5_dp_read_dpidr(adiv5_debug_port_s *dp);
void adiv5_dp_write(adiv5_debug_port_s *dp, uint16_t address, uint32_t value);
void adiv5_dp_abort(adiv5_debug_port_s *dp, uint32_t value);
uint32_t adiv5_dp_read(adiv5_debug_port_s *dp, uint16_t address);
uint32_t adiv5_dp_error(adiv5_debug_port_s *dp);
bool adi_configure_ap(adiv5_access_port_s *ap);
uint32_t adi_mem_read32(adiv5_access_port_s *ap, uint32_t address);
void adiv5_mem_read(adiv5_access_port_s *ap, void *destination, target_addr64_t address,
                    size_t size);
bool target_is_cortexm(const target_s *target);
adiv5_access_port_s *cortex_ap(target_s *target);
void target_detach(target_s *target);
void probe_diagnostics_gdb_scan_release(void);
#endif
