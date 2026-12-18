/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_monitor.c @brief Owner-only, session-scoped ICD monitor commands. */
#include "probe_debug.h"
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "esp_app_desc.h"
#include "general.h"
#include "exception.h"
#include "gdb_main.h"
#include "gdb_packet.h"
#include "target_internal.h"
#include "cortexm.h"
#include "probe_magic_info.h"
#include "probe_mem_ap.h"

static atomic_bool monitor_live_ready;
/* Only the SWD owner invokes these commands. Storage is rebuilt for every request. */
static probe_magic_info_t monitor_info;
static probe_magic_region_t monitor_regions[PROBE_MAGIC_MAX_REGIONS];
static char monitor_output[PROBE_MAGIC_MAX_LINE + 1U];

/** @brief Preserve one metadata line across the backend's bounded RSP console packets. */
static void monitor_send_output(void)
{
    const size_t length = strlen(monitor_output);
    for (size_t offset = 0U; offset < length;)
    {
        const size_t remaining = length - offset;
        const size_t count =
            (remaining > GDB_OUT_PACKET_MAX_SIZE) ? GDB_OUT_PACKET_MAX_SIZE : remaining;
        const char saved = monitor_output[offset + count];
        monitor_output[offset + count] = '\0';
        gdb_out(monitor_output + offset);
        monitor_output[offset + count] = saved;
        offset += count;
    }
}

/** @brief Share listener state with monitor commands across cores. */
void probe_debug_publish_live_watch(bool ready)
{
    atomic_store(&monitor_live_ready, ready);
}

/** @brief Copy bounded backend lists; reject cycles, oversized maps and narrowing overflow. */
static size_t monitor_map(target_s *target)
{
    size_t count = 0U;
    bool valid = true;
    for (const target_ram_s *ram = target->ram; (ram != NULL) && valid; ram = ram->next)
    {
        valid = (count < PROBE_MAGIC_MAX_REGIONS) && (ram->length <= UINT32_MAX);
        if (valid)
        {
            monitor_regions[count++] =
                (probe_magic_region_t){.start = ram->start, .length = (uint32_t)ram->length};
        }
    }
    for (const target_flash_s *flash = target->flash; (flash != NULL) && valid; flash = flash->next)
    {
        valid = (count < PROBE_MAGIC_MAX_REGIONS) && (flash->length <= UINT32_MAX) &&
                (flash->blocksize <= UINT32_MAX);
        if (valid)
        {
            monitor_regions[count++] = (probe_magic_region_t){
                .start = flash->start,
                .length = (uint32_t)flash->length,
                .blocksize = (uint32_t)flash->blocksize,
                .flash = true,
                .writable = (flash->erase != NULL) && (flash->write != NULL) &&
                            (flash->writesize > 0U) && (flash->writesize <= flash->blocksize)};
        }
    }
    return valid ? count : 0U;
}

/** @brief Read aligned factory registers from this attached target, containing backend faults. */
static void monitor_identity(target_s *target, const probe_magic_profile_t *profile)
{
    monitor_info.uid_status = PROBE_UID_READ_ERROR;
    TRY(EXCEPTION_ALL)
    {
        const bool core_error = target_mem32_read(target, &monitor_info.cpuid, UINT32_C(0xe000ed00),
                                                  sizeof(monitor_info.cpuid));
        const bool device_error =
            target_mem32_read(target, &monitor_info.device_id, profile->device_address,
                              sizeof(monitor_info.device_id));
        monitor_info.device_valid = !device_error && (monitor_info.device_id != 0U) &&
                                    (monitor_info.device_id != UINT32_MAX);
        if (core_error || !monitor_info.device_valid || (monitor_info.cpuid == 0U) ||
            (monitor_info.cpuid == UINT32_MAX))
        {
            monitor_info.error = "core_or_device_id_read_error";
        }
        else
        {
            const bool fixed_part_matches =
                (profile->encoding != PROBE_SIGNATURE_FIXED_64K) ||
                ((monitor_info.device_id & UINT32_C(0xfff)) == UINT32_C(0x485));
            uint32_t raw = 0U;
            const bool size_error =
                (profile->size_width != 0U) &&
                target_mem32_read(target, &raw, profile->flash_address, profile->size_width);
            monitor_info.signature_valid =
                !size_error && fixed_part_matches &&
                probe_magic_signature(profile->encoding, raw, &monitor_info.flash_signature_kib);
            /* H5/C5 RO flash requires word UID reads and halfword size reads. */
            bool uid_error = false;
            for (uint32_t word = 0U; (word < profile->uid_words) && !uid_error; ++word)
            {
                uint32_t value = 0U;
                uid_error = target_mem32_read(target, &value, profile->uid_address + word * 4U,
                                              sizeof(value));
                for (uint32_t byte = 0U; (byte < 4U) && !uid_error; ++byte)
                {
                    monitor_info.uid[word * 4U + byte] = (uint8_t)(value >> (byte * 8U));
                }
            }
            char uid[25] = {0};
            if (!uid_error && probe_magic_uid(monitor_info.uid, profile->uid_words, uid))
            {
                monitor_info.uid_status = PROBE_UID_OK;
            }
            else
            {
                monitor_info.error = "uid_read_error";
            }
            if (!monitor_info.signature_valid)
            {
                if (!fixed_part_matches)
                {
                    monitor_info.error = "device_layout_mismatch";
                }
                else if (profile->encoding != PROBE_SIGNATURE_NONE)
                {
                    monitor_info.error = "flash_signature_read_error";
                }
                else if (monitor_info.error == NULL)
                {
                    monitor_info.error = "no_internal_flash";
                }
            }
            if ((profile->encoding == PROBE_SIGNATURE_WORDS_MINUS_ONE) &&
                ((raw & UINT32_C(0x180000)) != 0U))
            {
                monitor_info.error = "flash_access_restricted";
            }
        }
    }
    CATCH()
    {
    default:
        monitor_info.signature_valid = false;
        monitor_info.uid_status = PROBE_UID_READ_ERROR;
        monitor_info.error = "target_memory_read_error";
        break;
    }
}

/** @brief Bound CPU1 managed images to the current WB35/55 radio boundary (RM0434).
 *
 * qXfer and the factory signature both report physical capacity. FUS can move
 * SFSA after a wireless stack update, so read it again for each inspection.
 * WB1x has a different page size and must not use this calculation.
 */
static void monitor_wb_flash_limit(target_s *target)
{
    if (!monitor_info.can_flash || monitor_info.family == NULL ||
        strcmp(monitor_info.family, "STM32WB") != 0 ||
        (monitor_info.device_id & 0xfffU) != 0x495U)
        return;

    TRY(EXCEPTION_ALL)
    {
        uint32_t options = 0U, sfr = 0U;
        if (target_mem32_read(target, &options, 0x58004020U, sizeof(options)) ||
            options == UINT32_MAX)
            monitor_info.error = "wb_options_read_error";
        else if ((options & 0xffU) != 0xaaU)
            monitor_info.error = "flash_access_restricted";
        else if ((options & 0x100U) != 0U) /* OPTR.ESE */
        {
            if (target_mem32_read(target, &sfr, 0x58004080U, sizeof(sfr)) || sfr == UINT32_MAX)
                monitor_info.error = "wb_sfr_read_error";
            else if ((sfr & 0x100U) == 0U) /* SFR.FSD clear: secure Flash enabled */
            {
                const uint32_t user_kib = (sfr & 0xffU) * 4U;
                if (user_kib < 8U || user_kib > monitor_info.flash_signature_kib)
                    monitor_info.error = "wb_invalid_secure_boundary";
                else
                    monitor_info.flash_usable_kib = user_kib;
            }
        }
    }
    CATCH()
    {
    default:
        monitor_info.error = "wb_protection_read_error";
        break;
    }
    if (monitor_info.error != NULL)
    {
        monitor_info.can_flash = false;
        monitor_info.flash_usable_kib = 0U;
    }
}

/** @brief Rebuild identity and capability from the live owner-held backend, never cached metadata.
 */
static void monitor_snapshot(target_s *target, bool metadata_client)
{
    (void)memset(&monitor_info, 0, sizeof(monitor_info));
    if ((target == NULL) || !target->attached)
    {
        monitor_info.error = "no_attached_target";
    }
    else
    {
        monitor_info.attached = true;
        monitor_info.cpuid = target->cpuid;
        const char *driver = (target->driver != NULL) ? target->driver : "";
        const int copied = snprintf(monitor_info.driver, sizeof(monitor_info.driver), "%s", driver);
        if ((copied < 0) || ((size_t)copied >= sizeof(monitor_info.driver)))
        {
            monitor_info.driver[0] = '\0';
            monitor_info.error = "driver_name_too_long";
        }
        else if (gdb_target_running || target->flash_mode)
        {
            monitor_info.error = "requires_halted_target_outside_flash_mode";
        }
        else
        {
            /* A failed new UID/layout read must not leave another core/target's map usable.
             * Capability queries during run/flash above keep the established context. */
            /* Discard a previous chip before attempting any reads that might fail. */
            probe_mem_ap_forget_target();
            probe_magic_profile_t profile = {0};
            const bool supported = probe_magic_profile(driver, target->part_id, &profile);
            monitor_info.family = profile.family;
            if (supported && target_is_cortexm(target))
            {
                monitor_info.profile = profile;
                monitor_identity(target, &profile);
                if (monitor_info.uid_status == PROBE_UID_OK)
                    probe_mem_ap_remember_target(target, monitor_info.cpuid, profile.device_address,
                                                 monitor_info.device_id, profile.uid_address,
                                                 profile.uid_words, monitor_info.uid);
            }
            else if ((strncmp(driver, "STM32", 5U) == 0) ||
                     (strncmp(driver, "Clone STM32", 11U) == 0))
            {
                if (monitor_info.family == NULL)
                {
                    monitor_info.family = "STM32";
                }
                monitor_info.error = "identity_profile_unsupported";
            }
            else if (target_is_cortexm(target))
            {
                /* Tier 1 permits non-ST drivers with a real map and flash callbacks.
                 * A missing ST UID is expected here; do not manufacture an ST identity. */
                TRY(EXCEPTION_ALL)
                {
                    const bool core_error =
                        target_mem32_read(target, &monitor_info.cpuid, UINT32_C(0xe000ed00),
                                          sizeof(monitor_info.cpuid));
                    if (core_error || (monitor_info.cpuid == 0U) ||
                        (monitor_info.cpuid == UINT32_MAX))
                    {
                        monitor_info.error = "core_read_error";
                    }
                }
                CATCH()
                {
                default:
                    monitor_info.error = "core_read_error";
                    break;
                }
            }
            else
            {
                monitor_info.error = "core_unsupported";
            }
            probe_magic_map(&monitor_info, monitor_regions, monitor_map(target));
            monitor_wb_flash_limit(target);
            /* Older clients may assume fixed addresses or a 96-bit UID for these variants. */
            if (!metadata_client && monitor_info.profile.client_metadata_required &&
                monitor_info.can_flash)
            {
                monitor_info.can_flash = false;
                monitor_info.error = "identity_metadata_client_required";
            }
        }
    }
}

/** @brief Negotiate identity metadata and send a bounded diagnostic on overflow. */
static bool monitor_magic_info(target_s *target, int argc, const char **argv)
{
    const bool metadata_client = (argc == 2) && (strcmp(argv[1], "identity-v1") == 0);
    if ((argc != 1) && !metadata_client)
    {
        gdb_out("Usage: monitor magic_info [identity-v1]\n");
    }
    else
    {
        monitor_snapshot(target, metadata_client);
        if (probe_magic_encode(&monitor_info, esp_app_get_description()->version,
                               atomic_load(&monitor_live_ready), monitor_output,
                               sizeof(monitor_output)) == 0U)
        {
            /* Keep failure machine-readable even if a future backend supplies a large name. */
            monitor_info.driver[0] = '\0';
            monitor_info.map_valid = false;
            monitor_info.can_flash = false;
            monitor_info.uid_status = PROBE_UID_READ_ERROR;
            monitor_info.error = "identity_output_limit";
            (void)probe_magic_encode(&monitor_info, "", atomic_load(&monitor_live_ready),
                                     monitor_output, sizeof(monitor_output));
        }
        monitor_send_output();
    }
    return (argc == 1) || metadata_client;
}

/** @brief Refresh the snapshot and emit only the factory words the profile defines. */
static bool monitor_uid(target_s *target, int argc, const char **argv)
{
    (void)argv;
    monitor_snapshot(target, true);
    char uid[25] = {0};
    const bool valid = (argc == 1) && (monitor_info.uid_status == PROBE_UID_OK) &&
                       probe_magic_uid(monitor_info.uid, monitor_info.profile.uid_words, uid);
    if (valid)
    {
        gdb_outf("%s\n", uid);
    }
    else
    {
        gdb_out("UID unavailable; see monitor magic_info\n");
    }
    return valid;
}

const command_s platform_cmd_list[] = {
    {"magic_info", monitor_magic_info, "ICD v1.3 session identity and flash capability"},
    {"uid", monitor_uid, "Factory UID with its real 64/96-bit width"},
    {NULL, NULL, NULL}};
