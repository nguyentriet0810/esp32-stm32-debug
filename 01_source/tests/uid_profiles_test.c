/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file uid_profiles_test.c @brief Monitor transactions against independent pinned ST header
 * facts. */
#include "monitor_backend.h"
#include "probe_magic_info.h"
#include <assert.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
typedef struct
{
    const char *driver;
    uint16_t part;
    uint32_t device, size, uid, start;
    uint8_t words, width;
    probe_signature_encoding_t encoding;
} source_case_t;
#include "uid_source_cases.inc"
static const source_case_t *active;
static unsigned int mode, uid_reads, size_reads;
static uint32_t device_value, raw_size;
static char captured[2048];
bool gdb_target_running;
jmp_buf monitor_exception;
static const uint8_t factory_uid[12] = {0x10U, 0x11U, 0x12U, 0x13U, 0x14U, 0x15U,
                                        0x16U, 0x17U, 0x18U, 0x19U, 0x1aU, 0x1bU};
bool target_is_cortexm(const target_s *target)
{
    return target != NULL;
}
uint32_t target_mem32_read32(target_s *target, uint32_t address)
{
    if (address == UINT32_C(0xe000ed00))
        return target->cpuid;
    if (address == active->device)
        return device_value;
    if (active->width == 4U && address == active->size)
    {
        ++size_reads;
        return raw_size;
    }
    assert(address >= active->uid && address < active->uid + active->words * 4U);
    assert(((address - active->uid) & 3U) == 0U);
    const uint32_t offset = address - active->uid;
    ++uid_reads;
    if (mode == 3U)
        return 0U;
    if (mode == 4U)
        return UINT32_MAX;
    uint32_t word = 0U;
    (void)memcpy(&word, factory_uid + offset, sizeof(word));
    return word;
}
uint16_t target_mem32_read16(target_s *target, uint32_t address)
{
    (void)target;
    assert(active->width == 2U && address == active->size);
    ++size_reads;
    return (uint16_t)raw_size;
}
bool target_check_error(target_s *target)
{
    (void)target;
    return false;
}
bool target_mem32_read(target_s *target, void *destination, uint32_t address, size_t length)
{
    if (length == 2U)
    {
        const uint16_t value = target_mem32_read16(target, address);
        (void)memcpy(destination, &value, length);
    }
    else
    {
        assert(length == 4U);
        const uint32_t value = target_mem32_read32(target, address);
        (void)memcpy(destination, &value, length);
    }
    return (mode == 1U && active->width != 0U && address == active->size) ||
           (mode == 2U && address == active->uid + (active->words - 1U) * 4U);
}
void gdb_out(const char *text)
{
    size_t count = strlen(text);
    if (count > GDB_OUT_PACKET_MAX_SIZE)
        count = GDB_OUT_PACKET_MAX_SIZE;
    const size_t used = strlen(captured);
    assert(used + count < sizeof(captured));
    (void)memcpy(captured + used, text, count);
    captured[used + count] = '\0';
}
void gdb_outf(const char *format, ...)
{
    char text[256];
    va_list args;
    va_start(args, format);
    (void)vsnprintf(text, sizeof(text), format, args);
    va_end(args);
    gdb_out(text);
}
const esp_app_desc_t *esp_app_get_description(void)
{
    static const esp_app_desc_t app = {"0.8.3"};
    return &app;
}
static void operation(void)
{
    assert(false);
}
void probe_mem_ap_forget_target(void)
{
}
void probe_mem_ap_remember_target(target_s *target, uint32_t cpuid, uint32_t device_address,
                                  uint32_t device_id, uint32_t uid_address, uint8_t uid_words,
                                  const uint8_t uid[12])
{
    (void)target;
    (void)cpuid;
    (void)device_address;
    (void)device_id;
    (void)uid_address;
    (void)uid_words;
    (void)uid;
}
int main(void);
int main(void)
{
    unsigned int total = 0U;
    for (size_t index = 0U; index < sizeof(source_cases) / sizeof(source_cases[0]); ++index)
    {
        active = &source_cases[index];
        probe_magic_profile_t profile;
        assert(probe_magic_profile(active->driver, active->part, &profile));
        assert(profile.device_address == active->device && profile.flash_address == active->size);
        assert(profile.uid_address == active->uid && profile.uid_words == active->words);
        assert(profile.size_width == active->width && profile.encoding == active->encoding);
        assert(profile.flash_start == active->start);
        for (mode = 0U; mode < 12U; ++mode)
        {
            captured[0] = '\0';
            uid_reads = size_reads = 0U;
            gdb_target_running = mode == 8U;
            device_value = UINT32_C(0x10000000) |
                           ((active->encoding == PROBE_SIGNATURE_FIXED_64K) ? 0x485U : 0x459U);
            const uint32_t kib = (active->encoding == PROBE_SIGNATURE_FIXED_64K) ? 64U : 128U;
            raw_size =
                (active->encoding == PROBE_SIGNATURE_WORDS_MINUS_ONE) ? kib * 256U - 1U : kib;
            if (mode == 5U)
                raw_size = 0U;
            if (mode == 1U && active->width == 0U && active->encoding == PROBE_SIGNATURE_FIXED_64K)
                device_value = 0x10000480U;
            if (mode == 11U && active->encoding == PROBE_SIGNATURE_WORDS_MINUS_ONE)
                raw_size |= 1U << 19U;
            target_ram_s ram = {0x20000000U, 65536U, NULL};
            target_flash_s flash = {active->start, kib * 1024U, 2048U, 4U,
                                    operation,     operation,   NULL};
            if (mode == 6U)
                flash.length /= 2U;
            if (mode == 7U)
                flash.write = NULL;
            target_s target = {mode != 9U,
                               mode == 10U,
                               0x410fc241U,
                               active->part,
                               active->driver,
                               &ram,
                               active->encoding == PROBE_SIGNATURE_NONE ? NULL : &flash};
            const char *args[] = {"magic_info", "identity-v1"};
            assert(platform_cmd_list[0].handler(&target, 2, args));
            assert(strlen(captured) <= PROBE_MAGIC_MAX_LINE);
            const bool success =
                mode == 0U || (mode == 5U && active->encoding == PROBE_SIGNATURE_FIXED_64K) ||
                (mode == 11U && active->encoding != PROBE_SIGNATURE_WORDS_MINUS_ONE);
            assert(strstr(captured, success && active->encoding != PROBE_SIGNATURE_NONE
                                        ? "\"can_flash\":true"
                                        : "\"can_flash\":false") != NULL);
            if (mode == 0U)
            {
                assert(uid_reads == active->words);
                assert(size_reads == (active->width != 0U ? 1U : 0U));
                assert(strstr(captured, active->words == 2U
                                            ? "\"uid\":\"1312111017161514\""
                                            : "\"uid\":\"13121110171615141b1a1918\"") != NULL);
                assert(strstr(captured, "\"identity\":{") != NULL);
            }
            (void)fputs(captured, stdout);
            ++total;
            if (mode == 0U)
            {
                captured[0] = '\0';
                uid_reads = size_reads = 0U;
                assert(platform_cmd_list[0].handler(&target, 1, args));
                assert(strstr(captured, "\"can_flash\":false") != NULL);
                assert(strstr(captured, active->encoding == PROBE_SIGNATURE_NONE
                                            ? "no_internal_flash"
                                            : "identity_metadata_client_required") != NULL);
                (void)printf("LEGACY %s", captured);
            }
        }
    }
    char formatted[25];
    uint8_t uid[12] = {0};
    assert(!probe_magic_uid(uid, 2U, formatted));
    (void)memset(uid, 0xff, sizeof(uid));
    assert(!probe_magic_uid(uid, 2U, formatted));
    assert(!probe_magic_uid(factory_uid, 4U, formatted));
    assert(!probe_magic_uid(NULL, 2U, formatted));
    uint32_t kib = 0U;
    assert(probe_magic_signature(PROBE_SIGNATURE_WORDS_MINUS_ONE, 0xffffU, &kib) && kib == 256U);
    assert(!probe_magic_signature(PROBE_SIGNATURE_WORDS_MINUS_ONE, 0U, &kib));
    (void)printf("PASS UID profiles: %u monitor cases from %u pinned ST headers, exact access "
                 "widths and real UID lengths\n",
                 total, (unsigned int)(sizeof(source_cases) / sizeof(source_cases[0])));
    return 0;
}
