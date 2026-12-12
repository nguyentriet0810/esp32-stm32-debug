/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file probe_target_model.c @brief Shared line identities across the STM32F1/F4 families. */
#include "probe_target_model.h"
#include <string.h>
#include "probe_stm32f4_geometry.h"

/** @brief Reverse bytes within each word while preserving factory word order. */
bool probe_target_uid_format(const uint8_t uid[12], char output[25])
{
    bool valid = false;
    if (output != NULL)
    {
        output[0] = '\0';
        if (uid != NULL)
        {
            uint8_t combined = 0U;
            uint8_t common = UINT8_MAX;
            for (size_t index = 0U; index < 12U; ++index)
            {
                combined |= uid[index];
                common &= uid[index];
            }
            valid = (combined != 0U) && (common != UINT8_MAX);
            if (valid)
            {
                static const char hex[] = "0123456789abcdef";
                for (size_t word = 0U; word < 3U; ++word)
                {
                    for (size_t byte = 0U; byte < 4U; ++byte)
                    {
                        const uint8_t value = uid[word * 4U + 3U - byte];
                        output[word * 8U + byte * 2U] = hex[value >> 4U];
                        output[word * 8U + byte * 2U + 1U] = hex[value & 0x0fU];
                    }
                }
                output[24] = '\0';
            }
        }
    }
    return valid;
}

/** @brief Require an M3 core before decoding the low twelve device ID bits. */
probe_target_group_t probe_target_f1_group(uint32_t cpuid, uint32_t idcode)
{
    probe_target_group_t group = PROBE_TARGET_GROUP_UNKNOWN;
    if ((cpuid & UINT32_C(0xff00fff0)) == UINT32_C(0x4100c230))
    {
        switch (idcode & UINT32_C(0xfff))
        {
        case 0x412U:
            group = PROBE_TARGET_F1_LOW;
            break;
        case 0x410U:
            group = PROBE_TARGET_F1_MEDIUM;
            break;
        case 0x414U:
            group = PROBE_TARGET_F1_HIGH;
            break;
        case 0x430U:
            group = PROBE_TARGET_F1_XL;
            break;
        case 0x418U:
            group = PROBE_TARGET_F1_CONNECTIVITY;
            break;
        case 0x420U:
            group = PROBE_TARGET_F1_VALUE_LOW_MEDIUM;
            break;
        case 0x428U:
            group = PROBE_TARGET_F1_VALUE_HIGH;
            break;
        case 0x29bU:
            group = PROBE_TARGET_F1_COMPATIBLE_MEDIUM;
            break;
        default:
            break;
        }
    }
    return group;
}

/** @brief Group M4 devices by shared ID, including the F40x revision alias. */
probe_target_group_t probe_target_f4_group(uint32_t cpuid, uint32_t idcode)
{
    probe_target_group_t group = PROBE_TARGET_GROUP_UNKNOWN;
    if ((cpuid & UINT32_C(0xff00fff0)) == UINT32_C(0x4100c240))
    {
        switch (idcode & UINT32_C(0xfff))
        {
        case 0x411U: /* F40x revision A shares the F2 ID; Cortex-M4 disambiguates it. */
        case 0x413U:
            group = PROBE_TARGET_F4_40X_41X;
            break;
        case 0x419U:
            group = PROBE_TARGET_F4_42X_43X;
            break;
        case 0x423U:
            group = PROBE_TARGET_F4_401_BC;
            break;
        case 0x433U:
            group = PROBE_TARGET_F4_401_DE;
            break;
        case 0x458U:
            group = PROBE_TARGET_F4_410;
            break;
        case 0x431U:
            group = PROBE_TARGET_F4_411;
            break;
        case 0x441U:
            group = PROBE_TARGET_F4_412;
            break;
        case 0x463U:
            group = PROBE_TARGET_F4_413_423;
            break;
        case 0x421U:
            group = PROBE_TARGET_F4_446;
            break;
        case 0x434U:
            group = PROBE_TARGET_F4_469_479;
            break;
        default:
            break;
        }
    }
    return group;
}

/** @brief Ignore revision and variant bits for the M3/M4 diagnostic path. */
bool probe_target_model_core(uint32_t cpuid)
{
    const uint32_t core = cpuid & UINT32_C(0xff00fff0);
    return (core == UINT32_C(0x4100c230)) || (core == UINT32_C(0x4100c240));
}

/** @brief Look up the size register after family identification. */
uint32_t probe_target_model_flash_address(probe_target_family_t family)
{
    uint32_t address = 0U;
    if ((family == PROBE_TARGET_STM32F1) || (family == PROBE_TARGET_F1_COMPATIBLE))
    {
        address = UINT32_C(0x1ffff7e0);
    }
    else if (family == PROBE_TARGET_STM32F4)
    {
        address = UINT32_C(0x1fff7a22);
    }
    return address;
}

/** @brief Select the first factory UID word for the recognized family. */
uint32_t probe_target_model_uid_address(probe_target_family_t family)
{
    uint32_t address = 0U;
    if ((family == PROBE_TARGET_STM32F1) || (family == PROBE_TARGET_F1_COMPATIBLE))
    {
        address = UINT32_C(0x1ffff7e8);
    }
    else if (family == PROBE_TARGET_STM32F4)
    {
        address = UINT32_C(0x1fff7a10);
    }
    return address;
}

/** @brief Check fallback windows using a widened exclusive end address. */
bool probe_target_model_read_range(uint32_t address, size_t length)
{
    bool allowed = false;
    if ((length > 0U) && (length <= UINT32_MAX))
    {
        const uint64_t end = (uint64_t)address + length;
        allowed = ((address >= UINT32_C(0x20000000)) && (end <= UINT64_C(0x20050000))) ||
                  ((address >= UINT32_C(0x10000000)) && (end <= UINT64_C(0x10010000))) ||
                  ((address >= UINT32_C(0x40000000)) && (end <= UINT64_C(0x60000000))) ||
                  ((address >= UINT32_C(0xe0000000)) && (end <= UINT64_C(0xe0100000)));
    }
    return allowed;
}

/** @brief Reset old signature state before deriving family and group. */
void probe_target_model_identify(probe_target_info_t *info, uint32_t cpuid, uint32_t idcode)
{
    if (info != NULL)
    {
        (void)memset(info, 0, sizeof(*info));
        info->cpuid = cpuid;
        info->idcode = idcode;
        info->group = probe_target_f1_group(cpuid, idcode);
        if (info->group != PROBE_TARGET_GROUP_UNKNOWN)
        {
            info->family = (info->group == PROBE_TARGET_F1_COMPATIBLE_MEDIUM)
                               ? PROBE_TARGET_F1_COMPATIBLE
                               : PROBE_TARGET_STM32F1;
        }
        else
        {
            info->group = probe_target_f4_group(cpuid, idcode);
            if (info->group != PROBE_TARGET_GROUP_UNKNOWN)
            {
                info->family = PROBE_TARGET_STM32F4;
            }
        }
    }
}

/** @brief Check the 16 KiB capacity steps accepted by the F1 model. */
bool probe_target_f1_flash_valid(uint16_t flash_kib)
{
    return (flash_kib >= 16U) && (flash_kib <= 1024U) && ((flash_kib % 16U) == 0U);
}

/** @brief Recheck identity and size before publishing a copied UID. */
bool probe_target_model_signature(probe_target_info_t *info, uint16_t flash_kib,
                                  const uint8_t uid[12])
{
    bool valid = false;
    if (info != NULL)
    {
        info->signature_valid = false;
        info->flash_kib = flash_kib;
        (void)memset(info->uid, 0, sizeof(info->uid));
        probe_target_info_t expected = {0};
        probe_target_model_identify(&expected, info->cpuid, info->idcode);
        const bool capacity_valid = (info->family == PROBE_TARGET_STM32F4)
                                        ? probe_stm32f4_flash_valid(flash_kib)
                                        : probe_target_f1_flash_valid(flash_kib);
        char formatted_uid[25] = {0};
        if ((info->family != PROBE_TARGET_OTHER) && (info->family == expected.family) &&
            (info->group == expected.group) && capacity_valid &&
            probe_target_uid_format(uid, formatted_uid))
        {
            (void)memcpy(info->uid, uid, sizeof(info->uid));
            info->signature_valid = true;
            valid = true;
        }
    }
    return valid;
}

/** @brief Trim a main Flash descriptor without expanding the driver map. */
size_t probe_target_f1_flash_clip(uint32_t start, size_t length, uint16_t flash_kib)
{
    size_t clipped = length;
    if (probe_target_f1_flash_valid(flash_kib) && (start >= UINT32_C(0x08000000)) &&
        (start < UINT32_C(0x08100000)))
    {
        const uint32_t end = UINT32_C(0x08000000) + (uint32_t)flash_kib * UINT32_C(1024);
        if (start >= end)
        {
            clipped = 0U;
        }
        else if (length > (size_t)(end - start))
        {
            clipped = (size_t)(end - start);
        }
    }
    return clipped;
}

/** @brief Return a stable family label for the console snapshot. */
const char *probe_target_family_name(probe_target_family_t family)
{
    const char *name = "OTHER";
    if (family == PROBE_TARGET_STM32F1)
    {
        name = "STM32F1";
    }
    else if (family == PROBE_TARGET_F1_COMPATIBLE)
    {
        name = "F1_COMPATIBLE";
    }
    else if (family == PROBE_TARGET_STM32F4)
    {
        name = "STM32F4";
    }
    return name;
}

/** @brief Report shared product groups when the ID cannot resolve a SKU. */
const char *probe_target_group_name(probe_target_group_t group)
{
    const char *name = "UNKNOWN";
    switch (group)
    {
    case PROBE_TARGET_F1_LOW:
        name = "LOW";
        break;
    case PROBE_TARGET_F1_MEDIUM:
        name = "MEDIUM";
        break;
    case PROBE_TARGET_F1_HIGH:
        name = "HIGH";
        break;
    case PROBE_TARGET_F1_XL:
        name = "XL";
        break;
    case PROBE_TARGET_F1_CONNECTIVITY:
        name = "CONNECTIVITY";
        break;
    case PROBE_TARGET_F1_VALUE_LOW_MEDIUM:
        name = "VALUE_LOW_MEDIUM";
        break;
    case PROBE_TARGET_F1_VALUE_HIGH:
        name = "VALUE_HIGH";
        break;
    case PROBE_TARGET_F1_COMPATIBLE_MEDIUM:
        name = "COMPATIBLE_MEDIUM";
        break;
    case PROBE_TARGET_F4_40X_41X:
        name = "F405_407_415_417";
        break;
    case PROBE_TARGET_F4_42X_43X:
        name = "F427_429_437_439";
        break;
    case PROBE_TARGET_F4_401_BC:
        name = "F401_BC";
        break;
    case PROBE_TARGET_F4_401_DE:
        name = "F401_DE";
        break;
    case PROBE_TARGET_F4_410:
        name = "F410";
        break;
    case PROBE_TARGET_F4_411:
        name = "F411";
        break;
    case PROBE_TARGET_F4_412:
        name = "F412";
        break;
    case PROBE_TARGET_F4_413_423:
        name = "F413_423";
        break;
    case PROBE_TARGET_F4_446:
        name = "F446";
        break;
    case PROBE_TARGET_F4_469_479:
        name = "F469_479";
        break;
    default:
        break;
    }
    return name;
}
