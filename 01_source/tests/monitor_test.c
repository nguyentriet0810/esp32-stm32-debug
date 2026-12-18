/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file monitor_test.c @brief Execute production monitor with changing targets and read faults. */
#include "monitor_backend.h"
#include <assert.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include "probe_magic_info.h"

bool gdb_target_running;
jmp_buf monitor_exception;
static char captured[2048];
static uint32_t device_address;
static uint32_t signature_address;
static uint32_t uid_address;
static uint16_t signature;
static uint32_t device_id;
static uint32_t wb_options, wb_sfr, wb_failed_read;
static bool wb_exception;
static uint8_t uid_bytes[12] = {0x2dU, 0U,    0x4eU, 0U,    4U,    0x50U,
                                0x31U, 0x47U, 0x48U, 0x33U, 0x31U, 0x20U};
static unsigned int uid_reads;
static unsigned int size_reads;
static unsigned int bus_reads;
static bool cached_context;
static bool fault_uid;
static bool return_uid_error;
static bool return_size_error;
static bool return_core_error;
static target_ram_s ram = {0x20000000U, 131072U, NULL};
static target_flash_s flash[3];

bool target_is_cortexm(const target_s *target)
{
    return target != NULL;
}
uint32_t target_mem32_read32(target_s *target, uint32_t address)
{
    ++bus_reads;
    if (address == 0xe000ed00U)
    {
        return target->cpuid;
    }
    if (address == device_address)
    {
        return device_id;
    }
    assert(address >= uid_address && address <= uid_address + 8U);
    assert(((address - uid_address) % 4U) == 0U);
    ++uid_reads;
    if (fault_uid && uid_reads == 2U)
    {
        longjmp(monitor_exception, 1);
    }
    const size_t offset = address - uid_address;
    return (uint32_t)uid_bytes[offset] | ((uint32_t)uid_bytes[offset + 1U] << 8U) |
           ((uint32_t)uid_bytes[offset + 2U] << 16U) | ((uint32_t)uid_bytes[offset + 3U] << 24U);
}
uint16_t target_mem32_read16(target_s *target, uint32_t address)
{
    (void)target;
    assert(address == signature_address);
    ++bus_reads;
    ++size_reads;
    return signature;
}
bool target_check_error(target_s *target)
{
    (void)target;
    return false;
}
bool target_mem32_read(target_s *target, void *destination, uint32_t address, size_t length)
{
    if (address == 0x58004020U || address == 0x58004080U)
    {
        assert(device_id == 0x20016495U && length == 4U);
        if (wb_exception)
            longjmp(monitor_exception, 1);
        const uint32_t value = address == 0x58004020U ? wb_options : wb_sfr;
        (void)memcpy(destination, &value, sizeof(value));
        return wb_failed_read == address;
    }
    if (length == 2U)
    {
        const uint16_t value = target_mem32_read16(target, address);
        (void)memcpy(destination, &value, sizeof(value));
        return return_size_error;
    }
    assert(length == 4U);
    const uint32_t value = target_mem32_read32(target, address);
    (void)memcpy(destination, &value, sizeof(value));
    return ((address == 0xe000ed00U) && return_core_error) ||
           (return_uid_error && (address >= uid_address) && (address <= uid_address + 8U) &&
            (uid_reads == 2U));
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
    char text[128];
    va_list args;
    va_start(args, format);
    (void)vsnprintf(text, sizeof(text), format, args);
    va_end(args);
    gdb_out(text);
}
const esp_app_desc_t *esp_app_get_description(void)
{
    static const esp_app_desc_t app = {"0.8.2"};
    return &app;
}
static void operation(void)
{
    assert(false); /* The metadata path must never call erase/write. */
}
void probe_mem_ap_forget_target(void)
{
    cached_context = false;
}
void probe_mem_ap_remember_target(target_s *target, uint32_t cpuid, uint32_t address_device,
                                  uint32_t value_device, uint32_t address_uid, uint8_t uid_words,
                                  const uint8_t uid[12])
{
    assert(target != NULL && target->cpuid == cpuid);
    assert(address_device == device_address && value_device == device_id);
    assert(address_uid == uid_address && uid_words == 3U);
    assert(memcmp(uid, uid_bytes, sizeof(uid_bytes)) == 0);
    cached_context = true;
}
static target_s f411(void)
{
    flash[0] = (target_flash_s){0x08020000U, 393216U, 131072U, 4U, operation, operation, &flash[1]};
    flash[1] = (target_flash_s){0x08010000U, 65536U, 65536U, 4U, operation, operation, &flash[2]};
    flash[2] = (target_flash_s){0x08000000U, 65536U, 16384U, 4U, operation, operation, NULL};
    device_address = 0xe0042000U;
    signature_address = 0x1fff7a22U;
    uid_address = 0x1fff7a10U;
    device_id = 0x10006431U;
    signature = 512U;
    uid_reads = size_reads = bus_reads = 0U;
    fault_uid = false;
    return_uid_error = return_size_error = return_core_error = false;
    gdb_target_running = false;
    return (target_s){true, false, 0x410fc241U, 0x431U, "STM32F411 M4", &ram, flash};
}
static void query(target_s *target, const char *expected)
{
    const char *args[] = {"magic_info"};
    captured[0] = '\0';
    assert(platform_cmd_list[0].handler(target, 1, args));
    assert(strlen(captured) <= PROBE_MAGIC_MAX_LINE);
    assert(strstr(captured, expected) != NULL);
    (void)fputs(captured, stdout);
}

static void wb_limits(void)
{
    target_s target = f411();
    target.driver = "STM32WBxx (secure)";
    target.part_id = 0x495U;
    device_id = 0x20016495U;
    signature_address = 0x1fff75e0U;
    uid_address = 0x1fff7590U;
    signature = 1024U;
    flash[0] = (target_flash_s){0x08000000U, 1048576U, 4096U, 8U, operation, operation, NULL};
    wb_options = 0x3dfff1aaU;
    wb_sfr = 0x10ceU;
    query(&target, "\"flash_map_kib\":1024,\"flash_signature_kib\":1024,\"flash_usable_kib\":824");
    assert(strstr(captured, "\"can_flash\":true") != NULL);
    wb_sfr = 0x10f4U;
    query(&target, "\"flash_usable_kib\":976");
    wb_sfr = 0x1100U;
    query(&target, "\"flash_usable_kib\":1024");
    wb_sfr = 0x1000U;
    query(&target, "wb_invalid_secure_boundary");
    wb_sfr = 0x10ceU;
    signature = 512U;
    query(&target, "wb_invalid_secure_boundary");
    signature = 1024U;
    wb_failed_read = 0x58004080U;
    query(&target, "wb_sfr_read_error");
    wb_failed_read = 0x58004020U;
    query(&target, "wb_options_read_error");
    wb_failed_read = 0U;
    wb_exception = true;
    query(&target, "wb_protection_read_error");
    wb_exception = false;
    wb_options = 0x1bbU;
    query(&target, "flash_access_restricted");
    wb_options = 0xaaU;
    wb_sfr = UINT32_MAX;
    query(&target, "\"flash_usable_kib\":1024");
}

static void policies(void)
{
    static const struct
    {
        const char *driver;
        uint16_t part;
        uint32_t device;
        uint32_t size;
        uint32_t uid;
    } profiles[] = {{"STM32C031", 0U, 0x40015800U, 0x1fff75a0U, 0x1fff7550U},
                    {"STM32C5", 0U, 0x44024000U, 0x08fff80cU, 0x08fff800U},
                    {"STM32F03", 0U, 0x40015800U, 0x1ffff7ccU, 0x1ffff7acU},
                    {"STM32F1", 0U, 0xe0042000U, 0x1ffff7e0U, 0x1ffff7e8U},
                    {"STM32F2", 0U, 0xe0042000U, 0x1fff7a22U, 0x1fff7a10U},
                    {"STM32F3", 0U, 0xe0042000U, 0x1ffff7ccU, 0x1ffff7acU},
                    {"STM32F4", 0U, 0xe0042000U, 0x1fff7a22U, 0x1fff7a10U},
                    {"STM32F7", 0x449U, 0xe0042000U, 0x1ff0f442U, 0x1ff0f420U},
                    {"STM32F72x", 0x452U, 0xe0042000U, 0x1ff07a22U, 0x1ff07a10U},
                    {"STM32G0", 0U, 0x40015800U, 0x1fff75e0U, 0x1fff7590U},
                    {"STM32G4", 0U, 0xe0042000U, 0x1fff75e0U, 0x1fff7590U},
                    {"STM32H5", 0U, 0x44024000U, 0x08fff80cU, 0x08fff800U},
                    {"STM32H74x", 0U, 0x5c001000U, 0x1ff1e880U, 0x1ff1e800U},
                    {"STM32H7Bx", 0x480U, 0x5c001000U, 0x08fff80cU, 0x08fff800U},
                    {"STM32L0", 0U, 0x40015800U, 0x1ff8007cU, 0x1ff80050U},
                    {"STM32L1", 0x416U, 0xe0042000U, 0x1ff8004cU, 0x1ff80050U},
                    {"STM32L1", 0x437U, 0xe0042000U, 0x1ff800ccU, 0x1ff800d0U},
                    {"STM32L4", 0U, 0xe0042000U, 0x1fff75e0U, 0x1fff7590U},
                    {"STM32U5", 0U, 0xe0044000U, 0x0bfa07a0U, 0x0bfa0700U},
                    {"STM32WB55", 0U, 0xe0042000U, 0x1fff75e0U, 0x1fff7590U},
                    {"STM32WL", 0U, 0xe0042000U, 0x1fff75e0U, 0x1fff7590U}};
    probe_magic_profile_t profile = {0};
    for (size_t index = 0U; index < sizeof(profiles) / sizeof(profiles[0]); ++index)
    {
        assert(probe_magic_profile(profiles[index].driver, profiles[index].part, &profile));
        assert(profile.device_address == profiles[index].device);
        assert(profile.flash_address == profiles[index].size);
        assert(profile.uid_address == profiles[index].uid);
        assert(profile.client_metadata_required ==
               ((profiles[index].part == 0x452U) || (profiles[index].part == 0x480U) ||
                (profiles[index].part == 0x437U)));
    }
    assert(probe_magic_profile("STM32WB0", 0U, &profile) && profile.uid_words == 2U);
    assert(!probe_magic_profile("STM32H7Rx", 0U, &profile));
    assert(!probe_magic_profile("STM32L1", 0U, &profile));
    assert(!probe_magic_profile(NULL, 0U, &profile));
    assert(!probe_magic_profile("nRF52", 0U, &profile));
    uint32_t kib = 0U;
    assert(probe_magic_signature(PROBE_SIGNATURE_LOW_BYTE, 0xff80U, &kib) && kib == 128U);
    assert(probe_magic_signature(PROBE_SIGNATURE_L1_CATEGORY4, 0U, &kib) && kib == 384U);
    assert(probe_magic_signature(PROBE_SIGNATURE_L1_CATEGORY4, 1U, &kib) && kib == 256U);
    assert(!probe_magic_signature(PROBE_SIGNATURE_L1_CATEGORY4, 2U, &kib));
    assert(!probe_magic_signature(PROBE_SIGNATURE_KIB, UINT16_MAX, &kib));
    assert(!probe_magic_signature(PROBE_SIGNATURE_KIB, 0U, &kib));

    probe_magic_region_t regions[] = {{0x00200000U, 65536U, 1024U, true, true},
                                      {0x20000000U, 8192U, 0U, false, false},
                                      {0x08000000U, 65536U, 1024U, true, true}};
    probe_magic_info_t info = {.attached = true,
                               .family = "STM32F7",
                               .signature_valid = true,
                               .flash_signature_kib = 64U,
                               .uid_status = PROBE_UID_OK};
    probe_magic_map(&info, regions, 3U);
    assert(info.map_valid && info.can_flash && info.flash_map_kib == 64U);
    regions[2].blocksize = 0U;
    probe_magic_map(&info, regions, 3U);
    assert(!info.map_valid && !info.can_flash);
    regions[2].blocksize = 1024U;
    regions[1].start = 0x08000000U;
    probe_magic_map(&info, regions, 3U);
    assert(!info.map_valid); /* RAM/flash overlap is invalid too. */
    regions[1].start = UINT32_MAX;
    probe_magic_map(&info, regions, 3U);
    assert(!info.map_valid); /* Address wrap must not pass the map guard. */
    probe_magic_map(&info, regions, PROBE_MAGIC_MAX_REGIONS + 1U);
    assert(!info.map_valid);
    probe_magic_map(&info, NULL, 0U);
    assert(!info.map_valid);
}

int main(void);
int main(void)
{
    policies();
    probe_debug_publish_live_watch(true);
    query(NULL, "no_attached_target");
    target_s target = f411();
    query(&target, "\"can_flash\":true");
    assert(strstr(captured, "004e002d4731500420313348") != NULL);
    assert(uid_reads == 3U && size_reads == 1U);
    const char *args[] = {"uid"};
    captured[0] = '\0';
    assert(platform_cmd_list[1].handler(&target, 1, args));
    assert(strcmp(captured, "004e002d4731500420313348\n") == 0);

    target = f411();
    target.driver = "STM32F1 L/M density M3";
    target.cpuid = 0x411fc231U;
    target.part_id = 0x410U;
    target.flash = &flash[2];
    flash[2].length = 131072U;
    flash[2].blocksize = 1024U;
    signature_address = 0x1ffff7e0U;
    uid_address = 0x1ffff7e8U;
    device_id = 0x20036410U;
    signature = 64U;
    query(&target, "\"flash_map_kib\":128,\"flash_signature_kib\":64,\"flash_usable_kib\":64");
    assert(strstr(captured, "\"can_flash\":true") != NULL);

    target = f411();
    uid_bytes[0] = 0x55U;
    query(&target, "004e0055"); /* Target replacement cannot reuse a previous UID. */
    target = f411();
    fault_uid = true;
    query(&target, "target_memory_read_error");
    assert(strstr(captured, "\"uid_status\":\"read_error\"") != NULL);
    target = f411();
    signature = 0U;
    query(&target, "\"map_valid\":false,\"can_flash\":false");
    target = f411();
    signature = 1024U;
    query(&target, "invalid_map_or_signature");
    target = f411();
    flash[1].write = NULL;
    query(&target, "driver_has_no_flash_operations");
    target = f411();
    target.driver = "Generic Cortex-M4";
    query(&target, "\"can_flash\":true,\"uid_status\":\"unsupported\"");
    assert(bus_reads == 1U && uid_reads == 0U);
    target = f411();
    target.flash_mode = true;
    query(&target, "requires_halted_target_outside_flash_mode");
    assert(bus_reads == 0U);

    target = f411();
    target.driver = "STM32H5";
    target.part_id = 0x483U;
    target.cpuid = 0x411fd213U;
    device_id = 0x10006483U;
    device_address = 0x44024000U;
    uid_address = 0x08fff800U;
    signature_address = 0x08fff80cU;
    query(&target, "\"family\":\"STM32H5\"");
    assert(uid_reads == 3U && size_reads == 1U);
    target.driver = "STM32C5";
    query(&target, "\"family\":\"STM32C5\"");
    target = f411();
    target.driver = "STM32C031";
    device_address = 0x40015800U;
    uid_address = 0x1fff7550U;
    signature_address = 0x1fff75a0U;
    signature = 32U;
    query(&target, "\"flash_usable_kib\":32");
    assert(cached_context);

    target = f411();
    (void)memset(uid_bytes, 0xff, sizeof(uid_bytes));
    query(&target, "uid_read_error");
    assert(!cached_context);
    target = f411();
    target.driver = "STM32Unknown";
    query(&target, "identity_profile_unsupported");
    assert(bus_reads == 0U);
    probe_magic_info_t info = {.attached = true,
                               .driver = "quoted\"\\\nname",
                               .uid_status = PROBE_UID_UNSUPPORTED,
                               .error = "unsupported"};
    char output[PROBE_MAGIC_MAX_LINE + 1U];
    assert(probe_magic_encode(&info, "0.8.2", false, output, sizeof(output)) > 0U);
    (void)fputs(output, stdout);
    struct
    {
        char before;
        char data[8];
        char after;
    } bounded = {'a', {0}, 'z'};
    assert(probe_magic_encode(&info, "0.8.2", false, bounded.data, sizeof(bounded.data)) == 0U);
    assert(bounded.data[0] == '\0' && bounded.before == 'a' && bounded.after == 'z');
    assert(probe_magic_encode(NULL, "0.8.2", false, output, sizeof(output)) == 0U);
    target = f411();
    uid_bytes[0] = 0x12U; /* Plausible nonzero bytes must not conceal a backend read error. */
    return_uid_error = true;
    cached_context = true;
    query(&target, "uid_read_error");
    assert(uid_reads == 2U && !cached_context);
    target = f411();
    return_size_error = true;
    query(&target, "flash_signature_read_error");
    target = f411();
    return_core_error = true;
    query(&target, "core_or_device_id_read_error");
    static const char *const unsupported[] = {"STM32U0",      "STM32WBA",   "STM32N6",
                                              "STM32Unknown", "STM32H7R/S", "STM32MP2"};
    for (size_t index = 0U; index < sizeof(unsupported) / sizeof(unsupported[0]); ++index)
    {
        target = f411();
        target.driver = unsupported[index];
        cached_context = true;
        query(&target, "identity_profile_unsupported");
        assert(!cached_context && bus_reads == 0U &&
               strstr(captured, "\"can_flash\":false") != NULL);
    }
    wb_limits();
    (void)puts("PASS production monitor: session identity, canonical UID, aligned reads and "
               "fail-closed errors");
    return 0;
}
