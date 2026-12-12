/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file target_model_test.c @brief F1/F4 line groups, factory signatures and bank policies.
 */
#include "probe_target_model.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "probe_stm32f4_geometry.h"

int main(void);

int main(void)
{
    static const struct
    {
        uint32_t device;
        probe_target_group_t group;
    } groups[] = {
        {0x412U, PROBE_TARGET_F1_LOW},          {0x410U, PROBE_TARGET_F1_MEDIUM},
        {0x414U, PROBE_TARGET_F1_HIGH},         {0x430U, PROBE_TARGET_F1_XL},
        {0x418U, PROBE_TARGET_F1_CONNECTIVITY}, {0x420U, PROBE_TARGET_F1_VALUE_LOW_MEDIUM},
        {0x428U, PROBE_TARGET_F1_VALUE_HIGH},   {0x29bU, PROBE_TARGET_F1_COMPATIBLE_MEDIUM}};
    static const uint32_t revisions[] = {0U, 0x1000U, 0x2003U, 0xffffU};
    static const uint8_t uid[12] = {0U, 1U, 2U, 3U, 4U, 5U, 6U, 7U, 8U, 9U, 10U, 11U};
    char uid_hex[25] = {0};
    assert(probe_target_uid_format(uid, uid_hex));
    assert(strcmp(uid_hex, "03020100070605040b0a0908") == 0);
    uint8_t erased_uid[12] = {0};
    assert(!probe_target_uid_format(erased_uid, uid_hex) && uid_hex[0] == '\0');
    (void)memset(erased_uid, 0xff, sizeof(erased_uid));
    assert(!probe_target_uid_format(erased_uid, uid_hex));
    assert(!probe_target_uid_format(NULL, uid_hex));
    assert(!probe_target_uid_format(uid, NULL));
    probe_target_model_identify(NULL, 0U, 0U);
    assert(!probe_target_model_signature(NULL, 64U, uid));
    for (size_t index = 0U; index < sizeof(groups) / sizeof(groups[0]); ++index)
    {
        for (size_t revision = 0U; revision < sizeof(revisions) / sizeof(revisions[0]); ++revision)
        {
            const uint32_t idcode = (revisions[revision] << 16U) | groups[index].device;
            probe_target_info_t info = {0};
            probe_target_model_identify(&info, UINT32_C(0x411fc231), idcode);
            assert(info.group == groups[index].group);
            assert(info.idcode == idcode && !info.signature_valid);
            assert(strcmp(probe_target_group_name(info.group), "UNKNOWN") != 0);
            assert(info.family == ((groups[index].device == 0x29bU) ? PROBE_TARGET_F1_COMPATIBLE
                                                                    : PROBE_TARGET_STM32F1));
            assert(probe_target_model_signature(&info, 64U, uid));
            assert(info.signature_valid && info.flash_kib == 64U);
            assert(memcmp(info.uid, uid, sizeof(uid)) == 0);
            assert(!probe_target_model_signature(&info, UINT16_MAX, uid));
            assert(!info.signature_valid);
            for (size_t byte = 0U; byte < sizeof(info.uid); ++byte)
            {
                assert(info.uid[byte] == 0U);
            }
            assert(probe_target_f1_group(UINT32_C(0x410fc241), idcode) ==
                   PROBE_TARGET_GROUP_UNKNOWN);
        }
    }
    assert(probe_target_f1_group(UINT32_C(0x411fc231), 0x411U) == PROBE_TARGET_GROUP_UNKNOWN);
    assert(probe_target_f1_group(UINT32_C(0x411fc231), 0x422U) == PROBE_TARGET_GROUP_UNKNOWN);
    assert(probe_target_f1_group(UINT32_MAX, 0x410U) == PROBE_TARGET_GROUP_UNKNOWN);
    assert(probe_target_f1_group(0U, 0x410U) == PROBE_TARGET_GROUP_UNKNOWN);
    probe_target_info_t other = {0};
    probe_target_model_identify(&other, UINT32_C(0x410fc271), 0x449U);
    assert(other.family == PROBE_TARGET_OTHER && !other.signature_valid);
    assert(!probe_target_model_signature(&other, 512U, uid));
    assert(strcmp(probe_target_family_name(PROBE_TARGET_OTHER), "OTHER") == 0);
    assert(strcmp(probe_target_family_name(PROBE_TARGET_STM32F1), "STM32F1") == 0);
    assert(strcmp(probe_target_family_name(PROBE_TARGET_F1_COMPATIBLE), "F1_COMPATIBLE") == 0);
    assert(strcmp(probe_target_family_name(PROBE_TARGET_STM32F4), "STM32F4") == 0);
    static const struct
    {
        uint32_t device;
        probe_target_group_t group;
    } f4[] = {{0x411U, PROBE_TARGET_F4_40X_41X}, {0x413U, PROBE_TARGET_F4_40X_41X},
              {0x419U, PROBE_TARGET_F4_42X_43X}, {0x423U, PROBE_TARGET_F4_401_BC},
              {0x433U, PROBE_TARGET_F4_401_DE},  {0x458U, PROBE_TARGET_F4_410},
              {0x431U, PROBE_TARGET_F4_411},     {0x441U, PROBE_TARGET_F4_412},
              {0x463U, PROBE_TARGET_F4_413_423}, {0x421U, PROBE_TARGET_F4_446},
              {0x434U, PROBE_TARGET_F4_469_479}};
    for (size_t index = 0U; index < sizeof(f4) / sizeof(f4[0]); ++index)
    {
        for (size_t rev = 0U; rev < sizeof(revisions) / sizeof(revisions[0]); ++rev)
        {
            const uint32_t id = (revisions[rev] << 16U) | f4[index].device;
            probe_target_info_t info = {0};
            probe_target_model_identify(&info, UINT32_C(0x410fc241), id);
            assert(info.family == PROBE_TARGET_STM32F4 && info.group == f4[index].group);
            assert(info.idcode == id && !info.signature_valid);
            assert(strcmp(probe_target_group_name(info.group), "UNKNOWN") != 0);
            assert(probe_target_model_flash_address(info.family) == UINT32_C(0x1fff7a22));
            assert(probe_target_model_uid_address(info.family) == UINT32_C(0x1fff7a10));
            assert(probe_target_model_signature(&info, 512U, uid));
            assert(info.flash_kib == 512U && memcmp(info.uid, uid, sizeof(uid)) == 0);
            assert(!probe_target_model_signature(&info, 0U, uid));
            assert(!info.signature_valid);
            assert(probe_target_f4_group(UINT32_C(0x411fc231), id) == PROBE_TARGET_GROUP_UNKNOWN);
            assert(probe_target_f4_group(UINT32_C(0x410fc271), id) == PROBE_TARGET_GROUP_UNKNOWN);
        }
    }
    assert(probe_target_model_core(UINT32_C(0x410fc241)));
    assert(probe_target_model_core(UINT32_C(0x411fc231)));
    assert(!probe_target_model_core(UINT32_C(0x410fc271)));
    assert(!probe_target_model_core(0U) && !probe_target_model_core(UINT32_MAX));
    assert(probe_target_model_flash_address(PROBE_TARGET_OTHER) == 0U);
    assert(probe_target_model_uid_address(PROBE_TARGET_OTHER) == 0U);
    assert(probe_target_model_flash_address(PROBE_TARGET_STM32F1) == UINT32_C(0x1ffff7e0));
    assert(probe_target_model_uid_address(PROBE_TARGET_STM32F1) == UINT32_C(0x1ffff7e8));
    assert(!probe_stm32f4_flash_valid(0U) && !probe_stm32f4_flash_valid(UINT16_MAX));
    assert(!probe_stm32f4_flash_valid(32U) && !probe_stm32f4_flash_valid(513U));
    for (uint16_t size = 64U; size <= 2048U; size = (uint16_t)(size + 64U))
    {
        assert(probe_stm32f4_flash_valid(size) == ((size == 64U) || ((size % 128U) == 0U)));
        assert(!probe_stm32f4_dual_bank(size, false, true));
        assert(probe_stm32f4_dual_bank(size, true, false) == (size == 2048U));
        assert(probe_stm32f4_dual_bank(size, true, true) == ((size == 1024U) || (size == 2048U)));
    }
    probe_target_model_identify(&other, UINT32_C(0x411fc231), 0x411U); /* F2 is not F4. */
    assert(other.family == PROBE_TARGET_OTHER);
    probe_target_model_identify(&other, UINT32_C(0x410fc241), 0x431U);
    other.family = PROBE_TARGET_STM32F1;
    assert(!probe_target_model_signature(&other, 512U, uid)); /* No forged family/group pair. */
    assert(probe_target_model_read_range(UINT32_C(0x20040000), 4U));
    assert(probe_target_model_read_range(UINT32_C(0x2004fffc), 4U));
    assert(!probe_target_model_read_range(UINT32_C(0x2004fffc), 5U));
    assert(!probe_target_model_read_range(UINT32_C(0x20050000), 4U));
    assert(probe_target_model_read_range(UINT32_C(0x1000fffc), 4U));
    assert(!probe_target_model_read_range(UINT32_C(0x1000fffc), 5U));
    assert(!probe_target_model_read_range(UINT32_C(0x20000000), 0U));
    assert(!probe_target_model_read_range(UINT32_C(0x20000000), SIZE_MAX));
    assert(!probe_target_model_read_range(UINT32_MAX, 4U));
    assert(!probe_target_model_read_range(UINT32_C(0x08000000), 4U));
    assert(!probe_target_f1_flash_valid(0U) && !probe_target_f1_flash_valid(17U));
    assert(!probe_target_f1_flash_valid(2048U));
    for (uint16_t flash_kib = 16U; flash_kib <= 1024U; flash_kib = (uint16_t)(flash_kib + 16U))
    {
        assert(probe_target_f1_flash_valid(flash_kib));
        const size_t expected = (size_t)flash_kib * 1024U;
        assert(probe_target_f1_flash_clip(UINT32_C(0x08000000), 1048576U, flash_kib) == expected);
        assert(probe_target_f1_flash_clip(UINT32_C(0x08000000), 1024U, flash_kib) == 1024U);
        const size_t second_bank = (expected > 524288U) ? expected - 524288U : 0U;
        assert(probe_target_f1_flash_clip(UINT32_C(0x08080000), 524288U, flash_kib) == second_bank);
        const uint32_t last = UINT32_C(0x08000000) + (uint32_t)expected - 1024U;
        assert(probe_target_f1_flash_clip(last, 4096U, flash_kib) == 1024U);
    }
    assert(probe_target_f1_flash_clip(UINT32_C(0x08000000), 131072U, 64U) == 65536U);
    assert(probe_target_f1_flash_clip(UINT32_C(0x08080000), 524288U, 768U) == 262144U);
    assert(probe_target_f1_flash_clip(UINT32_C(0x08000000), SIZE_MAX, 1024U) == 1048576U);
    assert(probe_target_f1_flash_clip(UINT32_C(0x1ffff800), 16U, 64U) == 16U);
    assert(probe_target_f1_flash_clip(UINT32_C(0x08000000), 131072U, 0U) == 131072U);
    (void)puts("PASS all F1/F4 groups/revisions, F40x erratum, signature addresses/validity, "
               "F4 DB1M policy and conservative F1 flash clipping");
    return 0;
}
