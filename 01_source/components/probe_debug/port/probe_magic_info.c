/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_magic_info.c @brief Stateless ICD identity profiles and fail-closed map policy. */
#include "probe_magic_info.h"
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
#include "probe_target.h"

/** @brief Match a driver family first, then resolve part-specific register locations. */
bool probe_magic_profile(const char *driver, uint16_t part, probe_magic_profile_t *profile)
{
    bool found = false;
    if (profile != NULL)
    {
        (void)memset(profile, 0, sizeof(*profile));
        static const probe_magic_profile_t profiles[] = {
            {"STM32U0", 0x40015800U, 0U, 0U, PROBE_SIGNATURE_KIB, 3U, 2U, 0x08000000U, true},
            {"STM32U3", 0xe0044000U, 0x0bfa07a0U, 0x0bfa0700U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, true},
            {"STM32L5", 0xe0044000U, 0x0bfa05e0U, 0x0bfa0590U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, true},
            {"STM32WB0", 0x40000000U, 0x40001014U, 0x10001ef0U, PROBE_SIGNATURE_WORDS_MINUS_ONE, 2U,
             4U, 0x10040000U, true},
            {"STM32WL3", 0x40000000U, 0x40001014U, 0x10001ef0U, PROBE_SIGNATURE_WORDS_MINUS_ONE, 2U,
             4U, 0x10040000U, true},
            {"STM32WBA", 0xe0044000U, 0U, 0U, PROBE_SIGNATURE_KIB, 3U, 2U, 0x08000000U, true},
            {"STM32H7RS", 0x5c001000U, 0U, 0x08fff800U, PROBE_SIGNATURE_FIXED_64K, 3U, 0U,
             0x08000000U, true},
            {"STM32MP15", 0x50081000U, 0U, 0x5c005234U, PROBE_SIGNATURE_NONE, 3U, 0U, 0U, true},
            {"STM32C0", 0x40015800U, 0x1fff75a0U, 0x1fff7550U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32C5", 0x44024000U, 0x08fff80cU, 0x08fff800U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32F0", 0x40015800U, 0x1ffff7ccU, 0x1ffff7acU, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32F1", 0xe0042000U, 0x1ffff7e0U, 0x1ffff7e8U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32F2", 0xe0042000U, 0x1fff7a22U, 0x1fff7a10U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32F3", 0xe0042000U, 0x1ffff7ccU, 0x1ffff7acU, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32F4", 0xe0042000U, 0x1fff7a22U, 0x1fff7a10U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32F7", 0xe0042000U, 0x1ff0f442U, 0x1ff0f420U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32G0", 0x40015800U, 0x1fff75e0U, 0x1fff7590U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32G4", 0xe0042000U, 0x1fff75e0U, 0x1fff7590U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32H5", 0x44024000U, 0x08fff80cU, 0x08fff800U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32H7", 0x5c001000U, 0x1ff1e880U, 0x1ff1e800U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32L0", 0x40015800U, 0x1ff8007cU, 0x1ff80050U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32L1", 0xe0042000U, 0x1ff8004cU, 0x1ff80050U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32L4", 0xe0042000U, 0x1fff75e0U, 0x1fff7590U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32U5", 0xe0044000U, 0x0bfa07a0U, 0x0bfa0700U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32WB", 0xe0042000U, 0x1fff75e0U, 0x1fff7590U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false},
            {"STM32WL", 0xe0042000U, 0x1fff75e0U, 0x1fff7590U, PROBE_SIGNATURE_KIB, 3U, 2U,
             0x08000000U, false}};
        if (driver != NULL)
        {
            const char *name = driver;
            if (strncmp(name, "Clone ", 6U) == 0)
            {
                name += 6U;
            }
            /* Normalize backend H7R/S spellings before prefix selection. */
            const char *lookup =
                ((strncmp(name, "STM32H7R", 8U) == 0) || (strncmp(name, "STM32H7S", 8U) == 0))
                    ? "STM32H7RS"
                    : name;
            /* Prefer the longest prefix so WB cannot shadow WB0 or WBA. */
            size_t matched = 0U;
            for (size_t index = 0U; index < sizeof(profiles) / sizeof(profiles[0]); ++index)
            {
                const size_t length = strlen(profiles[index].family);
                if ((length > matched) && (strncmp(lookup, profiles[index].family, length) == 0))
                {
                    *profile = profiles[index];
                    found = true;
                    matched = length;
                }
            }
            if (found && (strcmp(profile->family, "STM32U0") == 0))
            {
                if ((part == 0x4590U) || (part == 0x459U))
                {
                    profile->flash_address = 0x1fff3ea0U;
                    profile->uid_address = 0x1fff3e50U;
                }
                else if ((part == 0x4890U) || (part == 0x489U))
                {
                    profile->flash_address = 0x1fff6ea0U;
                    profile->uid_address = 0x1fff6e50U;
                }
                else
                    found = false;
            }
            if (found && (strcmp(profile->family, "STM32WBA") == 0))
            {
                if (strncmp(name, "STM32WBA2", 9U) == 0)
                {
                    profile->flash_address = 0x0bf8d7a0U;
                    profile->uid_address = 0x0bf8d700U;
                }
                else if (strncmp(name, "STM32WBA5", 9U) == 0)
                {
                    profile->flash_address = 0x0bf907a0U;
                    profile->uid_address = 0x0bf90700U;
                }
                else if (strncmp(name, "STM32WBA6", 9U) == 0)
                {
                    profile->flash_address = 0x0bfa07a0U;
                    profile->uid_address = 0x0bfa0700U;
                }
                else
                    found = false;
            }
            if (found && (strcmp(profile->family, "STM32H7RS") == 0) && (part != 0x485U))
                found = false;
            if (found && (strcmp(profile->family, "STM32F7") == 0) && (part == 0x452U))
            {
                profile->client_metadata_required = true;
                profile->flash_address = UINT32_C(0x1ff07a22);
                profile->uid_address = UINT32_C(0x1ff07a10);
            }
            if (found && (strcmp(profile->family, "STM32L1") == 0))
            {
                if ((part == 0x427U) || (part == 0x436U) || (part == 0x437U))
                {
                    profile->client_metadata_required = true;
                    profile->flash_address = UINT32_C(0x1ff800cc);
                    profile->uid_address = UINT32_C(0x1ff800d0);
                }
                else if ((part != 0x416U) && (part != 0x429U))
                {
                    found = false;
                }
                if (part == 0x429U)
                {
                    profile->client_metadata_required = true;
                    profile->encoding = PROBE_SIGNATURE_LOW_BYTE;
                }
                else if (part == 0x436U)
                {
                    profile->encoding = PROBE_SIGNATURE_L1_CATEGORY4;
                }
            }
            /* H7A3/B3/B0 use RO flash signatures rather than the H74x system ROM. */
            if (found && (strcmp(profile->family, "STM32H7") == 0) && (part == 0x480U))
            {
                profile->client_metadata_required = true;
                profile->flash_address = UINT32_C(0x08fff80c);
                profile->uid_address = UINT32_C(0x08fff800);
            }
        }
    }
    return found;
}

/** @brief Normalize density encodings before comparing with the driver map. */
bool probe_magic_signature(probe_signature_encoding_t encoding, uint32_t raw, uint32_t *kib)
{
    bool valid = false;
    if (kib != NULL)
    {
        uint32_t size = raw;
        if (encoding == PROBE_SIGNATURE_LOW_BYTE)
        {
            size &= UINT32_C(0xff);
        }
        else if (encoding == PROBE_SIGNATURE_L1_CATEGORY4)
        {
            size = (raw == 0U) ? 384U : ((raw == 1U) ? 256U : 0U);
        }
        else if (encoding == PROBE_SIGNATURE_WORDS_MINUS_ONE)
        {
            const uint32_t bytes = ((raw & UINT32_C(0xffff)) + 1U) * 4U;
            size = ((bytes % 1024U) == 0U) ? bytes / 1024U : 0U;
        }
        else if (encoding == PROBE_SIGNATURE_FIXED_64K)
        {
            size = 64U;
        }
        else if (encoding == PROBE_SIGNATURE_NONE)
        {
            size = 0U;
        }
        valid = (size >= 8U) && (size <= 4096U) && ((size % 8U) == 0U);
        *kib = valid ? size : 0U;
    }
    return valid;
}

/** @brief Share the 96-bit formatter and handle two-word wireless IDs separately. */
bool probe_magic_uid(const uint8_t uid[12], uint8_t words, char output[25])
{
    bool valid = false;
    if (output != NULL)
    {
        output[0] = '\0';
        if (words == 3U)
            valid = probe_target_uid_format(uid, output);
        else if ((words == 2U) && (uid != NULL))
        {
            static const char hex[] = "0123456789abcdef";
            uint8_t combined = 0U;
            uint8_t common = UINT8_MAX;
            for (size_t word = 0U; word < 2U; ++word)
                for (size_t byte = 0U; byte < 4U; ++byte)
                {
                    const uint8_t value = uid[word * 4U + 3U - byte];
                    combined |= value;
                    common &= value;
                    output[word * 8U + byte * 2U] = hex[value >> 4U];
                    output[word * 8U + byte * 2U + 1U] = hex[value & 15U];
                }
            output[16] = '\0';
            valid = (combined != 0U) && (common != UINT8_MAX);
            if (!valid)
                output[0] = '\0';
        }
    }
    return valid;
}

/** @brief Reject malformed regions before measuring usable primary Flash. */
void probe_magic_map(probe_magic_info_t *info, const probe_magic_region_t *regions, size_t count)
{
    if (info != NULL)
    {
        info->map_valid = false;
        info->can_flash = false;
        info->flash_map_kib = 0U;
        info->flash_usable_kib = 0U;
        bool valid = (regions != NULL) && (count > 0U) && (count <= PROBE_MAGIC_MAX_REGIONS);
        uint64_t primary = UINT64_C(0x100000000);
        for (size_t index = 0U; (index < count) && valid; ++index)
        {
            const probe_magic_region_t *region = &regions[index];
            const uint64_t end = (uint64_t)region->start + region->length;
            valid = (region->length > 0U) && (end <= UINT64_C(0x100000000));
            if (region->flash)
            {
                valid = valid && (region->blocksize > 0U);
                if (valid)
                {
                    valid = ((region->length % region->blocksize) == 0U) &&
                            ((region->start % region->blocksize) == 0U);
                }
                if ((uint64_t)region->start < primary)
                {
                    primary = region->start;
                }
            }
            for (size_t previous = 0U; previous < index; ++previous)
            {
                const uint64_t other_end =
                    (uint64_t)regions[previous].start + regions[previous].length;
                if (((uint64_t)region->start < other_end) &&
                    ((uint64_t)regions[previous].start < end))
                {
                    valid = false;
                }
            }
        }
        const bool stm32 = (info->family != NULL);
        if (stm32)
        {
            primary = (info->profile.flash_start != 0U) ? info->profile.flash_start
                                                        : UINT64_C(0x08000000);
        }
        /* Advance only through adjacent regions from the profile base. This handles unsorted
         * sector lists and keeps disjoint aliases from inflating the reported capacity. */
        uint64_t cursor = primary;
        bool writable = true;
        for (size_t pass = 0U; (pass < count) && valid; ++pass)
        {
            bool advanced = false;
            for (size_t index = 0U; index < count; ++index)
            {
                if (regions[index].flash && ((uint64_t)regions[index].start == cursor))
                {
                    cursor += regions[index].length;
                    writable = writable && regions[index].writable;
                    advanced = true;
                }
            }
            if (!advanced)
            {
                break;
            }
        }
        const uint64_t bytes = cursor - primary;
        valid =
            valid && (bytes >= 1024U) && ((bytes % 1024U) == 0U) && ((bytes / 1024U) <= UINT32_MAX);
        if (valid)
        {
            info->flash_map_kib = (uint32_t)(bytes / 1024U);
            info->flash_usable_kib = info->flash_map_kib;
            if (stm32)
            {
                valid = info->signature_valid && (info->flash_signature_kib <= info->flash_map_kib);
                info->flash_usable_kib = valid ? info->flash_signature_kib : 0U;
            }
        }
        info->map_valid = valid;
        const bool identity_valid = (info->uid_status == PROBE_UID_OK) ||
                                    (!stm32 && (info->uid_status == PROBE_UID_UNSUPPORTED));
        /* A valid map alone says nothing about the driver callbacks or the session identity. */
        info->can_flash =
            valid && writable && info->attached && identity_valid && (info->error == NULL);
        if (info->error == NULL)
        {
            if (!valid)
            {
                info->error = "invalid_map_or_signature";
            }
            else if (!writable)
            {
                info->error = "driver_has_no_flash_operations";
            }
            else if (!identity_valid)
            {
                info->error = "uid_unavailable";
            }
        }
    }
}

typedef struct
{
    char *output;
    size_t capacity;
    size_t length;
    bool valid;
} magic_writer_t;

/** @brief Append a literal and latch overflow so later writes cannot mask truncation. */
static void magic_text(magic_writer_t *writer, const char *text)
{
    const size_t length = strlen(text);
    if (writer->valid && (length < writer->capacity - writer->length))
    {
        (void)memcpy(&writer->output[writer->length], text, length);
        writer->length += length;
        writer->output[writer->length] = '\0';
    }
    else
    {
        writer->valid = false;
    }
}

/** @brief Append one escaped-string byte while reserving the trailing NUL. */
static void magic_char(magic_writer_t *writer, char value)
{
    if (writer->valid && (writer->length + 1U < writer->capacity))
    {
        writer->output[writer->length++] = value;
        writer->output[writer->length] = '\0';
    }
    else
    {
        writer->valid = false;
    }
}

/** @brief Encode missing fields as JSON null and escape non-printable bytes. */
static void magic_string(magic_writer_t *writer, const char *text)
{
    if (text == NULL)
    {
        magic_text(writer, "null");
    }
    else
    {
        magic_text(writer, "\"");
        for (size_t index = 0U; (text[index] != '\0') && writer->valid; ++index)
        {
            const unsigned char value = (unsigned char)text[index];
            if ((value < 0x20U) || (value > 0x7eU))
            {
                static const char hex[] = "0123456789abcdef";
                magic_text(writer, "\\u00");
                magic_char(writer, hex[value >> 4U]);
                magic_char(writer, hex[value & 0x0fU]);
            }
            else if ((value == (unsigned char)'"') || (value == (unsigned char)'\\'))
            {
                magic_char(writer, '\\');
                magic_char(writer, (char)value);
            }
            else
            {
                magic_char(writer, (char)value);
            }
        }
        magic_text(writer, "\"");
    }
}

/** @brief Emit quoted fixed-width hex for addresses or decimal for counts. */
static void magic_number(magic_writer_t *writer, uint32_t value, bool hex)
{
    char text[16] = {0};
    if (hex)
    {
        (void)snprintf(text, sizeof(text), "\"0x%08" PRIx32 "\"", value);
    }
    else
    {
        (void)snprintf(text, sizeof(text), "%" PRIu32, value);
    }
    magic_text(writer, text);
}

/** @brief Publish capabilities and identity together or discard the entire line. */
size_t probe_magic_encode(const probe_magic_info_t *info, const char *firmware, bool live_ready,
                          char *output, size_t capacity)
{
    size_t length = 0U;
    if ((output != NULL) && (capacity > 0U))
    {
        output[0] = '\0';
        if ((info != NULL) && (firmware != NULL))
        {
            if ((info->profile.family != NULL) &&
                (((unsigned int)info->profile.encoding > (unsigned int)PROBE_SIGNATURE_NONE) ||
                 ((info->profile.uid_words != 2U) && (info->profile.uid_words != 3U))))
            {
                return 0U;
            }
            magic_writer_t writer = {output, capacity, 0U, true};
            magic_text(&writer, "MAGIC_INFO_V1 {\"proto\":1,\"probe\":{\"fw\":");
            magic_string(&writer, firmware);
            magic_text(&writer, ",\"caps\":[\"swd\",\"connect-rst\",\"memory-map\",\"magic-info\","
                                "\"identity-metadata\"");
            magic_text(&writer, live_ready ? ",\"live-watch\"]},\"target\":{" : "]},\"target\":{");
            magic_text(&writer, info->attached ? "\"attached\":true,\"driver\":"
                                               : "\"attached\":false,\"driver\":");
            magic_string(&writer, info->driver);
            magic_text(&writer, ",\"family\":");
            magic_string(&writer, info->family);
            magic_text(&writer, ",\"cpuid\":");
            magic_number(&writer, info->cpuid, true);
            magic_text(&writer, ",\"device_id\":");
            if (info->device_valid)
            {
                magic_number(&writer, info->device_id, true);
            }
            else
            {
                magic_text(&writer, "null");
            }
            magic_text(&writer, ",\"flash_map_kib\":");
            magic_number(&writer, info->flash_map_kib, false);
            magic_text(&writer, ",\"flash_signature_kib\":");
            if (info->signature_valid)
            {
                magic_number(&writer, info->flash_signature_kib, false);
            }
            else
            {
                magic_text(&writer, "null");
            }
            magic_text(&writer, ",\"flash_usable_kib\":");
            magic_number(&writer, info->flash_usable_kib, false);
            magic_text(&writer, info->map_valid ? ",\"map_valid\":true" : ",\"map_valid\":false");
            magic_text(&writer, info->can_flash ? ",\"can_flash\":true" : ",\"can_flash\":false");
            magic_text(&writer, ",\"uid_status\":");
            magic_string(
                &writer,
                (info->uid_status == PROBE_UID_OK)
                    ? "ok"
                    : ((info->uid_status == PROBE_UID_READ_ERROR) ? "read_error" : "unsupported"));
            char uid[25] = {0};
            const bool uid_ok =
                (info->uid_status == PROBE_UID_OK) &&
                probe_magic_uid(
                    info->uid, (info->profile.uid_words != 0U) ? info->profile.uid_words : 3U, uid);
            magic_text(&writer, ",\"uid_format\":");
            magic_string(&writer, uid_ok
                                      ? ((info->profile.uid_words == 2U) ? "stm32-u32-words64-hex"
                                                                         : "stm32-u32-words-hex")
                                      : NULL);
            magic_text(&writer, ",\"uid\":");
            magic_string(&writer, uid_ok ? uid : NULL);
            if (info->profile.family != NULL)
            {
                magic_text(&writer, ",\"identity\":{\"schema\":1,\"device_addr\":");
                magic_number(&writer, info->profile.device_address, true);
                magic_text(&writer, ",\"flash_size_addr\":");
                if (info->profile.flash_address != 0U)
                    magic_number(&writer, info->profile.flash_address, true);
                else
                    magic_text(&writer, "null");
                magic_text(&writer, ",\"flash_size_width\":");
                magic_number(&writer, info->profile.size_width, false);
                magic_text(&writer, ",\"flash_size_encoding\":");
                static const char *const encodings[] = {
                    "kib", "low-byte-kib", "l1-category4", "words-minus-one", "fixed-64k", "none"};
                magic_string(&writer, encodings[info->profile.encoding]);
                magic_text(&writer, ",\"uid_addr\":");
                magic_number(&writer, info->profile.uid_address, true);
                magic_text(&writer, ",\"uid_words\":");
                magic_number(&writer, info->profile.uid_words, false);
                magic_text(&writer, ",\"flash_start\":");
                magic_number(&writer, info->profile.flash_start, true);
                magic_text(&writer, "}");
            }
            magic_text(&writer, ",\"error\":");
            magic_string(&writer, info->error);
            magic_text(&writer, "}}\n");
            if (writer.valid && (writer.length <= PROBE_MAGIC_MAX_LINE) &&
                ((info->uid_status != PROBE_UID_OK) || uid_ok))
            {
                length = writer.length;
            }
            else
            {
                output[0] = '\0';
            }
        }
    }
    return length;
}
