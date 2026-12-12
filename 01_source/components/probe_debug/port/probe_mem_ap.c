/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
/**
 * @file probe_mem_ap.c
 * @brief Read-only ADIv5 sampling plus owner-only cleanup of scan debug state.
 *
 * Uses the pinned BMD DP/AP primitives, but deliberately bypasses adiv5_dp_init and
 * cortexm_prepare: those enumerate ROM tables and can halt the CPU. All backend state,
 * including exception frames, stays in the existing SWD owner task.
 */
#include "probe_mem_ap.h"
#include <string.h>
#include <stdlib.h>
#include "esp_log.h"
#include "probe_target_model.h"
#include "probe_port.h"
#include "general.h"
#include "exception.h"
#include "adiv5.h"
#include "adi.h"
#include "cortex.h"
#include "cortexm.h"
#include "target_internal.h"
#include "gdb_main.h"
#include "probe_diagnostics.h"

static adiv5_debug_port_s memory_dp;
static adiv5_access_port_s memory_ap;
static bool memory_ready;
static bool memory_stm32;
static target_s *refined_target;
typedef struct
{
    uint32_t start;
    uint32_t length;
} memory_region_s;
static struct
{
    memory_region_s ram[64];
    size_t count;
    uint32_t cpuid, device_address, device_id, uid_address, csw;
    uint8_t uid[12], words, apsel;
    /* After explicit inspection, required stays set even on failure. This prevents
     * a stale or rejected map from silently falling back to the default AP. */
    bool required, valid;
} remembered;
static bool memory_clean(adiv5_access_port_s *ap);

/** @brief Check peripheral and private peripheral bus (PPB) windows. */
static bool memory_architecture_range(uint32_t address, size_t length)
{
    const uint64_t end = (uint64_t)address + length;
    return length != 0U && end <= UINT64_C(0x100000000) &&
           ((address >= UINT32_C(0x40000000) && end <= UINT64_C(0x60000000)) ||
            (address >= UINT32_C(0xe0000000) && end <= UINT64_C(0xe0100000)));
}

/** @brief Detect any request outside the core-local PPB window. */
static bool memory_bus_items(const probe_memory_batch_t *batch)
{
    for (size_t index = 0U; index < batch->count; ++index)
        if (batch->items[index].address < UINT32_C(0xe0000000) ||
            (uint64_t)batch->items[index].address + batch->items[index].length >
                UINT64_C(0xe0100000))
            return true;
    return false;
}

/** Validate the complete bounded list before trusting any RAM entry. */

/** @brief Copy bounded RAM ranges after excluding overlap with RAM or Flash. */
static bool memory_copy_map(target_s *target, memory_region_s regions[64], size_t *count)
{
    *count = 0U;
    for (const target_ram_s *ram = target->ram; ram != NULL; ram = ram->next)
    {
        if (*count >= 64U || ram->length == 0U || ram->length > UINT32_MAX ||
            (uint64_t)ram->start + ram->length > UINT64_C(0x100000000))
            return false;
        for (size_t index = 0U; index < *count; ++index)
            if ((uint64_t)ram->start < (uint64_t)regions[index].start + regions[index].length &&
                (uint64_t)regions[index].start < (uint64_t)ram->start + ram->length)
                return false;
        size_t flashes = 0U;
        for (const target_flash_s *flash = target->flash; flash != NULL; flash = flash->next)
        {
            if (++flashes > 64U || flash->length == 0U ||
                (uint64_t)flash->start + flash->length > UINT64_C(0x100000000) ||
                ((uint64_t)ram->start < (uint64_t)flash->start + flash->length &&
                 (uint64_t)flash->start < (uint64_t)ram->start + ram->length))
                return false;
        }
        regions[(*count)++] = (memory_region_s){ram->start, (uint32_t)ram->length};
    }
    return *count != 0U;
}

/** @brief Require fresh inspection before reusing standalone access. */
void probe_mem_ap_forget_target(void)
{
    remembered.required = true;
    remembered.valid = false;
    memory_ready = false;
    remembered.count = 0U;
}

/** @brief Save map, AP selection and identity without retaining BMD pointers. */
void probe_mem_ap_remember_target(target_s *target, uint32_t cpuid, uint32_t device_address,
                                  uint32_t device_id, uint32_t uid_address, uint8_t uid_words,
                                  const uint8_t uid[12])
{
    probe_mem_ap_forget_target();
    if (target == NULL || !target_is_cortexm(target) || uid == NULL ||
        (uid_words != 2U && uid_words != 3U) || uid_address % 4U != 0U ||
        (uint64_t)uid_address + uid_words * 4U > UINT64_C(0x100000000) ||
        device_address % 4U != 0U || !memory_copy_map(target, remembered.ram, &remembered.count))
        return;
    const adiv5_access_port_s *ap = cortex_ap(target);
    if (ap == NULL || ap->dp == NULL || ap->dp->version >= 3U)
        return; /* An attached ADIv6 AP still uses the backend directly; no AP address guessing. */
    remembered.cpuid = cpuid;
    remembered.device_address = device_address;
    remembered.device_id = device_id;
    remembered.uid_address = uid_address;
    remembered.words = uid_words;
    remembered.apsel = ap->apsel;
    remembered.csw = ap->csw;
    (void)memcpy(remembered.uid, uid, sizeof(remembered.uid));
    remembered.valid = true;
}

/** @brief Drop transient bus state while preserving the copied identity. */
void probe_mem_ap_invalidate(void)
{
    memory_ready = false;
    memory_stm32 = false;
    refined_target = NULL;
}

/** @brief Match all F1 density/line groups recognized by the pinned backend. */
static bool memory_target_f1(const target_s *target)
{
    return target_is_cortexm(target) &&
           (probe_target_f1_group(target->cpuid, target->part_id) != PROBE_TARGET_GROUP_UNKNOWN);
}

/** @brief Match F1/F4 drivers needing scan cleanup and conservative sleep handling. */
static bool memory_target_stm32(const target_s *target)
{
    return target_is_cortexm(target) &&
           (memory_target_f1(target) ||
            (probe_target_f4_group(target->cpuid, target->part_id) != PROBE_TARGET_GROUP_UNKNOWN));
}

/** @brief Undo residual debug state on unattached F1/F4 scan results. */
void probe_mem_ap_release_scan(void)
{
    /* Upstream frees unattached scan results without detach. On the verified F103,
     * that leaves DBGMCU/debug state gating WFI system-bus reads. Finish the GDB
     * scan lifecycle with the driver's normal detach, including DBGMCU cleanup.
     * This belongs to GDB disconnect, never to the Live Watch sampling path. */
    for (target_s *volatile target = target_list; target != NULL; target = target->next)
    {
        TRY(EXCEPTION_ALL)
        {
            if (!target->attached && memory_target_stm32(target))
            {
                /* monitor swd_scan releases the SWD pin drivers before returning. */
                probe_swd_drive(true);
                adiv5_access_port_s *ap = cortex_ap(target);
                const uint32_t status = adi_mem_read32(ap, CORTEXM_DHCSR);
                const uint32_t config = adi_mem_read32(ap, UINT32_C(0xe0042004));
                const uint32_t config_mask =
                    memory_target_f1(target) ? UINT32_C(0x307) : UINT32_C(7);
                /* A prior explicit/native detach already cleared these settings. Avoid
                 * repeating its halt/resume sequence during socket cleanup. */
                if (((status & CORTEXM_DHCSR_C_DEBUGEN) != 0U) || ((config & config_mask) != 0U))
                {
                    target_detach(target);
                    probe_diagnostics_gdb_scan_release();
                }
            }
        }
        CATCH()
        {
        default:
            /* Disconnect must still free the backend after a vanished target. */
            break;
        }
    }
}

/** @brief Bring the inspected ADIv5 AP online without touching core control registers. */
static bool memory_open(void)
{
    if (remembered.required && !remembered.valid)
        return false;
    (void)memset(&memory_dp, 0, sizeof(memory_dp));
    (void)memset(&memory_ap, 0, sizeof(memory_ap));
    memory_dp.write_no_check = adiv5_swd_write_no_check;
    memory_dp.read_no_check = adiv5_swd_read_no_check;
    memory_dp.dp_read = adiv5_swd_read;
    memory_dp.low_access = adiv5_swd_raw_access;
    memory_dp.error = adiv5_swd_clear_error;
    memory_dp.abort = adiv5_swd_abort;
    memory_dp.ap_read = adiv5_ap_reg_read;
    memory_dp.ap_write = adiv5_ap_reg_write;
    memory_dp.mem_read = adiv5_mem_read_bytes;
    memory_dp.mem_write = adiv5_mem_write_bytes;
    memory_ap.dp = &memory_dp;
    memory_ap.apsel = remembered.valid ? remembered.apsel : 0U;
    swdptap_init();
    probe_swd_drive(true);
    /* Standard legacy JTAG-to-SWD selection and line reset; nRST is never asserted. */
    swd_proc.seq_out(UINT32_MAX, 32U);
    swd_proc.seq_out(UINT32_MAX, 32U);
    swd_proc.seq_out(ADIV5_JTAG_TO_SWD_SELECT_SEQUENCE, 16U);
    swd_proc.seq_out(UINT32_MAX, 32U);
    swd_proc.seq_out(UINT32_C(0x0fffffff), 32U);
    const uint32_t id = adiv5_dp_read_dpidr(&memory_dp);
    memory_dp.version =
        (uint8_t)((id & ADIV5_DP_DPIDR_VERSION_MASK) >> ADIV5_DP_DPIDR_VERSION_OFFSET);
    bool ready = (id != 0U) && (id != UINT32_MAX) && ((id & 1U) != 0U) && (memory_dp.version < 3U);
    if (ready)
    {
        adiv5_dp_write(&memory_dp, ADIV5_DP_SELECT, 0U);
        adiv5_dp_abort(&memory_dp, ADIV5_DP_ABORT_ORUNERRCLR | ADIV5_DP_ABORT_WDERRCLR |
                                       ADIV5_DP_ABORT_STKERRCLR | ADIV5_DP_ABORT_STKCMPCLR);
        /* Request AP power without cycling it or requesting a debug/system reset. */
        const uint32_t power = ADIV5_DP_CTRLSTAT_CDBGPWRUPREQ | ADIV5_DP_CTRLSTAT_CSYSPWRUPREQ;
        adiv5_dp_write(&memory_dp, ADIV5_DP_CTRLSTAT, power);
        const uint32_t deadline = platform_time_ms() + 100U;
        uint32_t status = 0U;
        do
        {
            status = adiv5_dp_read(&memory_dp, ADIV5_DP_CTRLSTAT);
            if ((status & (ADIV5_DP_CTRLSTAT_CDBGPWRUPACK | ADIV5_DP_CTRLSTAT_CSYSPWRUPACK)) ==
                (ADIV5_DP_CTRLSTAT_CDBGPWRUPACK | ADIV5_DP_CTRLSTAT_CSYSPWRUPACK))
            {
                break;
            }
        } while ((int32_t)(platform_time_ms() - deadline) < 0);
        ready = ((status & (ADIV5_DP_CTRLSTAT_CDBGPWRUPACK | ADIV5_DP_CTRLSTAT_CSYSPWRUPACK)) ==
                 (ADIV5_DP_CTRLSTAT_CDBGPWRUPACK | ADIV5_DP_CTRLSTAT_CSYSPWRUPACK)) &&
                adi_configure_ap(&memory_ap) &&
                (ADIV5_AP_IDR_CLASS(memory_ap.idr) == ADIV5_AP_IDR_CLASS_MEM) &&
                (adiv5_dp_error(&memory_dp) == 0U);
    }
    if (ready)
    {
        /* adi_configure_ap reads CSW and normalizes its protection bits. Restore the
         * inspected view AFTER that setup, before any memory transaction. */
        if (remembered.valid)
            memory_ap.csw = remembered.csw;
        if (remembered.valid)
        {
            /* M4 also exists on H7/MP15 and has a different DBGMCU mapping. A verified
             * context supplies the family; never probe F1/F4 registers on that path. */
            memory_stm32 = remembered.device_address == UINT32_C(0xe0042000) &&
                           ((probe_target_f1_group(remembered.cpuid, remembered.device_id) !=
                             PROBE_TARGET_GROUP_UNKNOWN) ||
                            (probe_target_f4_group(remembered.cpuid, remembered.device_id) !=
                             PROBE_TARGET_GROUP_UNKNOWN));
        }
        else
        {
            const uint32_t cpuid = adi_mem_read32(&memory_ap, CORTEXM_CPUID);
            const uint32_t idcode = probe_target_model_core(cpuid)
                                        ? adi_mem_read32(&memory_ap, UINT32_C(0xe0042000))
                                        : 0U;
            memory_stm32 = (probe_target_f1_group(cpuid, idcode) != PROBE_TARGET_GROUP_UNKNOWN) ||
                           (probe_target_f4_group(cpuid, idcode) != PROBE_TARGET_GROUP_UNKNOWN);
        }
        if (!remembered.valid && !memory_stm32)
            ready =
                false; /* New families require an explicit inspection, never an implicit scan. */
    }
    return ready;
}

/** @brief Re-read the core, device ID and UID before trusting saved RAM ranges. */
static bool memory_verify_context(adiv5_access_port_s *ap)
{
    if (!remembered.valid)
        return !remembered.required || remembered.valid;
    bool valid = adi_mem_read32(ap, CORTEXM_CPUID) == remembered.cpuid &&
                 adi_mem_read32(ap, remembered.device_address) == remembered.device_id;
    for (uint32_t word = 0U; word < remembered.words && valid; ++word)
    {
        uint32_t expected;
        (void)memcpy(&expected, remembered.uid + word * 4U, sizeof(expected));
        valid = adi_mem_read32(ap, remembered.uid_address + word * 4U) == expected;
    }
    valid = valid && memory_clean(ap);
    if (!valid)
    {
        remembered.valid = false;
        memory_ready = false;
    }
    return valid;
}

/** @brief Check the active map first for RAM, then the saved or legacy map. */
static bool memory_range_allowed(uint32_t address, size_t length)
{
    if (length == 0U || (uint64_t)address + length > UINT64_C(0x100000000))
        return false;
    if (memory_architecture_range(address, length))
        return true;
    memory_region_s active[64];
    size_t count = 0U;
    const memory_region_s *regions = remembered.ram;
    if (cur_target != NULL)
    {
        if (!memory_copy_map(cur_target, active, &count))
            return false;
        regions = active;
    }
    else if (remembered.valid)
        count = remembered.count;
    else
        return !remembered.required && memory_stm32 &&
               probe_target_model_read_range(address, length);
    /* Backend RAM banks may be adjacent and listed in either order. Cover the
     * complete request without crossing a hole or expanding the copied map. */
    const uint64_t end = (uint64_t)address + length;
    uint64_t cursor = address;
    for (size_t covered = 0U; covered < count; ++covered)
    {
        uint64_t next = cursor;
        for (size_t index = 0U; index < count; ++index)
        {
            const uint64_t region_end = (uint64_t)regions[index].start + regions[index].length;
            if (cursor >= regions[index].start && cursor < region_end)
            {
                next = region_end;
                break;
            }
        }
        if (cursor == next)
            return false;
        if (next >= end)
            return true;
        cursor = next;
    }
    return false;
}

/** @brief Select an existing target AP or initialize the non-halting standalone AP. */
static adiv5_access_port_s *memory_select(bool standalone)
{
    adiv5_access_port_s *ap = NULL;
    if ((cur_target != NULL) && target_is_cortexm(cur_target))
    {
        ap = cortex_ap(cur_target);
    }
    else if (standalone)
    {
        if (!memory_ready)
        {
            memory_ready = memory_open();
        }
        if (memory_ready)
        {
            probe_swd_drive(true);
            ap = &memory_ap;
        }
    }
    return ap;
}

/** @brief Check transport fault before sticky-error recovery clears it. */
static bool memory_clean(adiv5_access_port_s *ap)
{
    const bool fault = ap->dp->fault != 0U;
    return (adiv5_dp_error(ap->dp) == 0U) && !fault;
}

/** @brief Conservatively skip F1/F4 system-bus reads during debug-enabled sleep. */
static bool memory_debug_sleeping(adiv5_access_port_s *ap)
{
    const uint32_t status = adi_mem_read32(ap, CORTEXM_DHCSR);
    const uint32_t config = adi_mem_read32(ap, UINT32_C(0xe0042004));
    return ((status & (CORTEXM_DHCSR_S_SLEEP | CORTEXM_DHCSR_S_HALT)) == CORTEXM_DHCSR_S_SLEEP) &&
           (((status & CORTEXM_DHCSR_C_DEBUGEN) != 0U) || ((config & 1U) != 0U));
}

/** @brief Contain one memory fault locally so GDB's exception recovery is not entered. */
static bool memory_read_item(adiv5_access_port_s *ap, probe_memory_item_t *item, uint8_t *data,
                             uint32_t deadline)
{
    bool valid = false;
    TRY(EXCEPTION_ALL)
    {
        if (memory_range_allowed(item->address, item->length))
        {
            size_t offset = 0U;
            while ((offset < item->length) && ((int32_t)(platform_time_ms() - deadline) < 0))
            {
                const size_t remaining = (size_t)item->length - offset;
                const size_t count = (remaining > 32U) ? 32U : remaining;
                adiv5_mem_read(ap, &data[offset], (target_addr64_t)item->address + offset, count);
                /* WAIT/no-response can set dp->fault without a sticky CTRL/STAT error. */
                const bool transport_fault = ap->dp->fault != 0U;
                if ((adiv5_dp_error(ap->dp) != 0U) || transport_fault)
                {
                    memory_ready = false;
                    break;
                }
                offset += count;
            }
            valid = (offset == item->length);
        }
    }
    CATCH()
    {
    default:
        memory_ready = false;
        break;
    }
    return valid;
}

/** @brief Apply the F103/F401-verified sleep guard conservatively to F1/F4 groups. */
static bool memory_sleep_unavailable(adiv5_access_port_s *ap, const probe_memory_batch_t *batch)
{
    bool unavailable = false;
    const bool stm32 = (cur_target != NULL) ? memory_target_stm32(cur_target) : memory_stm32;
    const bool sleeping =
        stm32 ? memory_debug_sleeping(ap)
              : ((adi_mem_read32(ap, CORTEXM_DHCSR) &
                  (CORTEXM_DHCSR_S_SLEEP | CORTEXM_DHCSR_S_HALT)) == CORTEXM_DHCSR_S_SLEEP);
    if (sleeping)
    {
        for (size_t index = 0U; index < batch->count; ++index)
        {
            if ((batch->items[index].address < UINT32_C(0xe0000000)) ||
                ((uint64_t)batch->items[index].address + batch->items[index].length >
                 UINT64_C(0xe0100000)))
            {
                unavailable = true;
            }
        }
    }
    return unavailable;
}

/** @brief Sample a batch under one time budget and flag individual failures. */
probe_memory_result_t probe_mem_ap_read(probe_memory_batch_t *batch, bool standalone)
{
    /* BMD-001: this automatic value must remain defined across owner-local longjmp. */
    volatile probe_memory_result_t result = PROBE_MEMORY_NO_TARGET;
    TRY(EXCEPTION_ALL)
    {
        adiv5_access_port_s *ap = memory_select(standalone);
        if (ap != NULL)
        {
            result = PROBE_MEMORY_OK;
            /* On the validated F103 MD and F401 fixtures, debug-enabled WFI can return ACK/zero for
             * gated system-bus reads. PPB reads remain available. Never publish those zeros
             * as samples, and never wake/halt the application to get a value. */
            if (memory_sleep_unavailable(ap, batch))
            {
                result = PROBE_MEMORY_SLEEP;
            }
            else if (standalone && remembered.valid && memory_bus_items(batch) &&
                     !memory_verify_context(ap))
            {
                result = PROBE_MEMORY_NO_TARGET;
            }
            /* Full 1 KiB batches need roughly 250 ms on the validated 400 kHz port. */
            const uint32_t deadline = platform_time_ms() + 500U;
            for (size_t index = 0U; (index < batch->count) && (result == PROBE_MEMORY_OK); ++index)
            {
                probe_memory_item_t *item = &batch->items[index];
                item->valid = memory_read_item(ap, item, &batch->data[item->offset], deadline);
            }
            /* The core could have entered sleep while the owner was reading this batch. */
            if ((result == PROBE_MEMORY_OK) && memory_sleep_unavailable(ap, batch))
            {
                result = PROBE_MEMORY_SLEEP;
            }
        }
    }
    CATCH()
    {
    default:
        memory_ready = false;
        result = PROBE_MEMORY_FAULT;
        break;
    }
    if (standalone)
    {
        probe_swd_drive(false);
    }
    return result;
}

/** @brief Read diagnostic fields only for known F1/F4 register layouts. */
probe_memory_result_t probe_mem_ap_identify(probe_target_info_t *info, bool standalone)
{
    volatile probe_memory_result_t result = PROBE_MEMORY_NO_TARGET;
    (void)memset(info, 0, sizeof(*info));
    TRY(EXCEPTION_ALL)
    {
        adiv5_access_port_s *ap = memory_select(standalone);
        if (ap != NULL)
        {
            const uint32_t cpuid = adi_mem_read32(ap, CORTEXM_CPUID);
            const bool legacy = (cur_target != NULL) ? memory_target_stm32(cur_target)
                                                     : (!remembered.valid || memory_stm32);
            const uint32_t idcode = (legacy && probe_target_model_core(cpuid))
                                        ? adi_mem_read32(ap, UINT32_C(0xe0042000))
                                        : 0U;
            probe_target_model_identify(info, cpuid, idcode);
            const bool stm32 = (info->family == PROBE_TARGET_STM32F1) ||
                               (info->family == PROBE_TARGET_F1_COMPATIBLE) ||
                               (info->family == PROBE_TARGET_STM32F4);
            if (standalone)
            {
                memory_stm32 = stm32;
            }
            result = memory_clean(ap) ? PROBE_MEMORY_OK : PROBE_MEMORY_FAULT;
            if ((result == PROBE_MEMORY_OK) && ((cpuid == 0U) || (cpuid == UINT32_MAX)))
            {
                result = PROBE_MEMORY_NO_TARGET;
            }
            if ((result == PROBE_MEMORY_OK) && (info->family != PROBE_TARGET_OTHER))
            {
                if (stm32 && memory_debug_sleeping(ap))
                {
                    result = PROBE_MEMORY_SLEEP;
                }
                else
                {
                    uint8_t signature[2] = {0};
                    uint8_t uid[12] = {0};
                    adiv5_mem_read(ap, signature, probe_target_model_flash_address(info->family),
                                   sizeof(signature));
                    adiv5_mem_read(ap, uid, probe_target_model_uid_address(info->family),
                                   sizeof(uid));
                    const uint16_t flash_kib =
                        (uint16_t)((uint16_t)signature[0] | ((uint16_t)signature[1] << 8U));
                    if (!memory_clean(ap) || !probe_target_model_signature(info, flash_kib, uid))
                    {
                        result = PROBE_MEMORY_FAULT;
                    }
                    if (stm32 && memory_debug_sleeping(ap))
                    {
                        info->signature_valid = false;
                        result = PROBE_MEMORY_SLEEP;
                    }
                }
            }
            if (!memory_clean(ap))
            {
                info->signature_valid = false;
                result = PROBE_MEMORY_FAULT;
            }
        }
    }
    CATCH()
    {
    default:
        info->signature_valid = false;
        memory_ready = false;
        result = PROBE_MEMORY_FAULT;
        break;
    }
    if ((result == PROBE_MEMORY_FAULT) || (result == PROBE_MEMORY_NO_TARGET))
    {
        memory_ready = false;
    }
    if (standalone)
    {
        probe_swd_drive(false);
    }
    return result;
}

/** @brief Trim attached F1 regions to the factory limit while halted. */
void probe_mem_ap_refine_f1_map(void)
{
    if (cur_target == NULL)
    {
        refined_target = NULL;
    }
    else if ((cur_target != refined_target) && cur_target->attached && !gdb_target_running &&
             !cur_target->flash_mode && memory_target_f1(cur_target))
    {
        TRY(EXCEPTION_ALL)
        {
            adiv5_access_port_s *ap = cortex_ap(cur_target);
            if ((adi_mem_read32(ap, CORTEXM_DHCSR) & CORTEXM_DHCSR_S_HALT) != 0U)
            {
                uint8_t signature[2] = {0};
                adiv5_mem_read(ap, signature, UINT32_C(0x1ffff7e0), sizeof(signature));
                const uint16_t flash_kib =
                    (uint16_t)((uint16_t)signature[0] | ((uint16_t)signature[1] << 8U));
                if (memory_clean(ap) && probe_target_f1_flash_valid(flash_kib))
                {
                    target_flash_s **link = &cur_target->flash;
                    while (*link != NULL)
                    {
                        target_flash_s *flash = *link;
                        const size_t length =
                            probe_target_f1_flash_clip(flash->start, flash->length, flash_kib);
                        if (length == 0U)
                        {
                            *link = flash->next;
                            free(flash->buf);
                            free(flash);
                        }
                        else
                        {
                            flash->length = length;
                            link = &flash->next;
                        }
                    }
                    /* A partial XML transfer can no longer refer to the old list of regions. */
                    cur_target->map_transfer_offset = 0U;
                    ESP_LOGI("probe_debug", "F1 flash map limited to factory %u KiB",
                             (unsigned int)flash_kib);
                }
                else
                {
                    ESP_LOGW("probe_debug", "F1 factory signature unavailable; map not refined");
                }
                refined_target = cur_target;
            }
        }
        CATCH()
        {
        default:
            refined_target = cur_target;
            memory_ready = false;
            ESP_LOGW("probe_debug", "F1 flash map refinement failed");
            break;
        }
    }
}
