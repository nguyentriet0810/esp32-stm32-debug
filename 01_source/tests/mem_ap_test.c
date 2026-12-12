/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file mem_ap_test.c @brief Fault/state matrix against the complete production MEM-AP module. */
#include "mem_ap_backend.h"
#include "probe_mem_ap.h"
#include "probe_target_model.h"
#include "exception.h"
#include <assert.h>
#include <string.h>

typedef struct
{
    uint32_t cpuid, idcode, dpidr, now, status, config;
    uint16_t capacity;
    unsigned int reads, opens, releases, detached, power_writes, errors;
    unsigned int fault_at, sticky_at, throw_at, sleep_at, step_ms;
    bool powered, configured, memory_class, zero_data, drove;
    uint32_t uid_address, uid_xor, last_csw, device_address;
    unsigned int uid_reads, uid_words;
    bool forbid_stm32_config, forbid_legacy_id;
    uint8_t last_apsel;
} fake_s;
static fake_s fake;
static unsigned int cases;
static target_s target;
static adiv5_debug_port_s dp;
static adiv5_access_port_s ap;
static target_ram_s test_ram, test_ccm;
target_s *target_list;
target_s *cur_target;
bool gdb_target_running;

void mem_ap_test_nop(void)
{
}
static void sequence(uint32_t bits, size_t count)
{
    (void)bits;
    assert(count <= 32U);
}
swd_proc_s swd_proc = {sequence};
void swdptap_init(void)
{
    ++fake.opens;
}
void probe_swd_drive(bool enabled)
{
    fake.drove = enabled;
}
uint32_t platform_time_ms(void)
{
    return fake.now++;
}
uint32_t adiv5_dp_read_dpidr(adiv5_debug_port_s *port)
{
    (void)port;
    return fake.dpidr;
}
void adiv5_dp_write(adiv5_debug_port_s *port, uint16_t address, uint32_t value)
{
    (void)port;
    (void)value;
    assert(address == ADIV5_DP_SELECT || address == ADIV5_DP_CTRLSTAT);
    ++fake.power_writes; /* Only DP configuration, never a CPU-control or target-memory write. */
}
void adiv5_dp_abort(adiv5_debug_port_s *port, uint32_t value)
{
    (void)port;
    (void)value;
}
uint32_t adiv5_dp_read(adiv5_debug_port_s *port, uint16_t address)
{
    (void)port;
    assert(address == ADIV5_DP_CTRLSTAT);
    return fake.powered ? ADIV5_DP_CTRLSTAT_CDBGPWRUPACK | ADIV5_DP_CTRLSTAT_CSYSPWRUPACK : 0U;
}
uint32_t adiv5_dp_error(adiv5_debug_port_s *port)
{
    const uint32_t error = fake.errors;
    fake.errors = 0U;
    port->fault = 0U; /* Match recovery clearing fault, including ACK/WAIT with no sticky error. */
    return error;
}
bool adi_configure_ap(adiv5_access_port_s *port)
{
    fake.last_apsel = port->apsel;
    port->csw = 0x23000000U; /* Production configure overwrites/normalizes the prior CSW. */
    port->idr = fake.memory_class ? UINT32_C(0x10000) : 0U;
    return fake.configured;
}
uint32_t adi_mem_read32(adiv5_access_port_s *port, uint32_t address)
{
    fake.last_csw = port->csw;
    if (address == CORTEXM_CPUID)
        return fake.cpuid;
    assert(!fake.forbid_legacy_id || address != UINT32_C(0xe0042000));
    if (address == fake.device_address)
        return fake.idcode;
    if (address == CORTEXM_DHCSR)
        return fake.status;
    if (address >= fake.uid_address && address < fake.uid_address + 12U)
    {
        assert(address < fake.uid_address + fake.uid_words * 4U);
        ++fake.uid_reads;
        uint8_t bytes[4];
        for (uint32_t index = 0U; index < 4U; ++index)
            bytes[index] = (uint8_t)(0xa5U ^ (address + index));
        uint32_t word;
        (void)memcpy(&word, bytes, sizeof(word));
        return word ^ fake.uid_xor;
    }
    assert(address == UINT32_C(0xe0042004));
    assert(!fake.forbid_stm32_config);
    return fake.config;
}
void adiv5_mem_read(adiv5_access_port_s *port, void *destination, target_addr64_t address,
                    size_t size)
{
    ++fake.reads;
    fake.last_csw = port->csw;
    fake.now += fake.step_ms;
    if (fake.reads == fake.sleep_at)
        fake.status |= CORTEXM_DHCSR_S_SLEEP;
    uint8_t *bytes = destination;
    for (size_t index = 0U; index < size; ++index)
        bytes[index] = fake.zero_data || (address < UINT64_C(0xe0000000) &&
                                          (fake.status & CORTEXM_DHCSR_S_SLEEP) != 0U &&
                                          (fake.status & CORTEXM_DHCSR_C_DEBUGEN) != 0U)
                           ? 0U
                           : (uint8_t)(UINT64_C(0xa5) ^ (address + index));
    if (address == probe_target_model_flash_address(
                       (fake.cpuid & 0xf0U) == 0x30U ? PROBE_TARGET_STM32F1 : PROBE_TARGET_STM32F4))
    {
        assert(size == 2U);
        bytes[0] = (uint8_t)fake.capacity;
        bytes[1] = (uint8_t)(fake.capacity >> 8U);
    }
    if (fake.reads == fake.fault_at)
        port->dp->fault = 1U;
    if (fake.reads == fake.sticky_at)
        fake.errors = 1U;
    if (fake.reads == fake.throw_at)
        raise_exception(EXCEPTION_TIMEOUT, "injected AP timeout");
}
bool target_is_cortexm(const target_s *candidate)
{
    return candidate->cortexm;
}
adiv5_access_port_s *cortex_ap(target_s *candidate)
{
    return candidate->ap;
}
void target_detach(target_s *candidate)
{
    ++fake.detached;
    candidate->attached = false;
    fake.status &= ~CORTEXM_DHCSR_C_DEBUGEN;
    fake.config = 0U;
}
void probe_diagnostics_gdb_scan_release(void)
{
    ++fake.releases;
}

static void reset(bool f4, bool standalone, uint16_t device)
{
    assert(innermost_exception == NULL);
    fake = (fake_s){.cpuid = f4 ? UINT32_C(0x410fc241) : UINT32_C(0x411fc231),
                    .idcode = device,
                    .capacity = f4 ? 384U : 64U,
                    .uid_address = f4 ? 0x1fff7a10U : 0x1ffff7e8U,
                    .device_address = 0xe0042000U,
                    .uid_words = 3U,
                    .dpidr = UINT32_C(0x2ba01477),
                    .status = CORTEXM_DHCSR_C_DEBUGEN,
                    .powered = true,
                    .configured = true,
                    .memory_class = true};
    dp = (adiv5_debug_port_s){0};
    ap = (adiv5_access_port_s){.dp = &dp};
    target = (target_s){.cpuid = fake.cpuid, .part_id = device, .cortexm = true, .ap = &ap};
    test_ccm = (target_ram_s){0x10000000U, 65536U, NULL};
    test_ram = (target_ram_s){0x20000000U, 327680U, &test_ccm};
    target.ram = &test_ram;
    cur_target = standalone ? NULL : &target;
    target_list = NULL;
    gdb_target_running = false;
    probe_mem_ap_invalidate();
}
static probe_memory_batch_t batch(uint32_t address, uint16_t size)
{
    probe_memory_batch_t result = {.count = 1U, .total = size};
    result.items[0] = (probe_memory_item_t){.address = address, .length = size};
    (void)memset(result.data, 0xcc, sizeof(result.data));
    return result;
}
static void check_read(bool standalone, uint32_t address, uint16_t size)
{
    probe_memory_batch_t value = batch(address, size);
    assert(probe_mem_ap_read(&value, standalone) == PROBE_MEMORY_OK && value.items[0].valid);
    assert(value.data[0] == (uint8_t)(UINT32_C(0xa5) ^ address));
    assert(innermost_exception == NULL && fake.detached == 0U);
    if (standalone)
        assert(!fake.drove);
    ++cases;
}
static void family_matrix(bool f4, bool standalone, uint16_t device)
{
    reset(f4, standalone, device);
    check_read(standalone, UINT32_C(0x20000000), 64U);
    fake.zero_data = true;
    probe_memory_batch_t value = batch(UINT32_C(0x20000000), 4U);
    assert(probe_mem_ap_read(&value, standalone) == PROBE_MEMORY_OK && value.items[0].valid);
    assert(value.data[0] == 0U);
    ++cases; /* Legitimate zero is not an error. */
    fake.zero_data = false;
    fake.status |= CORTEXM_DHCSR_S_SLEEP;
    value = batch(UINT32_C(0x20000000), 4U);
    const unsigned int before = fake.reads;
    assert(probe_mem_ap_read(&value, standalone) == PROBE_MEMORY_SLEEP && fake.reads == before);
    ++cases;
    check_read(standalone, CORTEXM_DHCSR, 4U); /* PPB-only batch remains available. */
    probe_target_info_t info;
    assert(probe_mem_ap_identify(&info, standalone) == PROBE_MEMORY_SLEEP && !info.signature_valid);
    assert(fake.reads == before + 1U);
    ++cases;
    fake.status = CORTEXM_DHCSR_C_DEBUGEN | CORTEXM_DHCSR_S_HALT | CORTEXM_DHCSR_S_SLEEP;
    fake.status &= ~CORTEXM_DHCSR_S_SLEEP;
    assert(probe_mem_ap_identify(&info, standalone) == PROBE_MEMORY_OK && info.signature_valid);
    assert(info.flash_kib == fake.capacity);
    ++cases;
    fake.status = 0U;
    fake.config = 0U;
    check_read(standalone, UINT32_C(0x20000000), 4U);
    fake.status = CORTEXM_DHCSR_S_SLEEP;
    check_read(standalone, UINT32_C(0x20000000), 4U); /* Sleep without debug clock gating. */
    fake.status = CORTEXM_DHCSR_S_SLEEP;
    fake.config = 1U;
    value = batch(UINT32_C(0x40000000), 4U);
    assert(probe_mem_ap_read(&value, standalone) == PROBE_MEMORY_SLEEP);
    ++cases;
    fake.status = CORTEXM_DHCSR_C_DEBUGEN;
    fake.config = 0U;
    fake.sleep_at = fake.reads + 1U;
    value = batch(UINT32_C(0x20000000), 4U);
    assert(probe_mem_ap_read(&value, standalone) == PROBE_MEMORY_SLEEP);
    ++cases;
    fake.status = CORTEXM_DHCSR_C_DEBUGEN;
    fake.sleep_at = 0U;
    check_read(standalone, UINT32_C(0x20000000), 4U);
}

static void remember_range_context(bool standalone)
{
    if (!standalone)
        return;
    uint8_t uid[12];
    for (uint32_t index = 0U; index < sizeof(uid); ++index)
        uid[index] = (uint8_t)(0xa5U ^ (fake.uid_address + index));
    probe_mem_ap_remember_target(&target, fake.cpuid, fake.device_address, fake.idcode,
                                 fake.uid_address, 3U, uid);
    cur_target = NULL;
    probe_mem_ap_invalidate();
}

static void adjacent_ram_regions(void)
{
    for (unsigned int standalone = 0U; standalone < 2U; ++standalone)
        for (unsigned int reversed = 0U; reversed < 2U; ++reversed)
        {
            for (unsigned int gap = 0U; gap < 2U; ++gap)
            {
                reset(true, false, 0x433U);
                target_ram_s nodes[3];
                for (size_t index = 0U; index < 3U; ++index)
                {
                    nodes[index] = (target_ram_s){
                        UINT32_C(0x20000000) + (uint32_t)index * 32U +
                            (index > 0U ? gap * 4U : 0U), 32U, NULL};
                    if (index > 0U)
                    {
                        if (reversed != 0U)
                            nodes[index].next = &nodes[index - 1U];
                        else
                            nodes[index - 1U].next = &nodes[index];
                    }
                }
                target.ram = &nodes[reversed != 0U ? 2U : 0U];
                remember_range_context(standalone != 0U);
                if (gap == 0U)
                    check_read(standalone != 0U, UINT32_C(0x20000010), 64U);
                else
                {
                    probe_memory_batch_t value = batch(UINT32_C(0x20000010), 64U);
                    const unsigned int reads = fake.reads;
                    assert(probe_mem_ap_read(&value, standalone != 0U) == PROBE_MEMORY_OK &&
                           !value.items[0].valid && fake.reads == reads);
                    ++cases;
                }
                for (size_t index = 0U; index < 3U; ++index)
                {
                    check_read(standalone != 0U, nodes[index].start, 4U);
                    check_read(standalone != 0U, nodes[index].start + 28U, 4U);
                }
            }
            /* Maximum copied map size, both list orders and a one-word overrun. */
            reset(true, false, 0x433U);
            target_ram_s nodes[64];
            for (size_t index = 0U; index < 64U; ++index)
            {
                nodes[index] = (target_ram_s){UINT32_C(0x20000000) + (uint32_t)index * 4U,
                                             4U, NULL};
                if (index > 0U)
                {
                    if (reversed != 0U)
                        nodes[index].next = &nodes[index - 1U];
                    else
                        nodes[index - 1U].next = &nodes[index];
                }
            }
            target.ram = &nodes[reversed != 0U ? 63U : 0U];
            remember_range_context(standalone != 0U);
            check_read(standalone != 0U, UINT32_C(0x20000000), 256U);
            check_read(standalone != 0U, UINT32_C(0x200000fc), 4U);
            probe_memory_batch_t value = batch(UINT32_C(0x20000004), 256U);
            const unsigned int reads = fake.reads;
            assert(probe_mem_ap_read(&value, standalone != 0U) == PROBE_MEMORY_OK &&
                   !value.items[0].valid && fake.reads == reads);
            ++cases;
        }
}

int main(void);
int main(void)
{
    static const uint16_t f1[] = {0x412U, 0x410U, 0x414U, 0x430U, 0x418U, 0x420U, 0x428U, 0x29bU};
    static const uint16_t f4[] = {0x411U, 0x413U, 0x419U, 0x423U, 0x433U, 0x458U,
                                  0x431U, 0x441U, 0x463U, 0x421U, 0x434U};
    for (unsigned int standalone = 0U; standalone < 2U; ++standalone)
    {
        for (size_t i = 0U; i < sizeof(f1) / sizeof(f1[0]); ++i)
            family_matrix(false, standalone != 0U, f1[i]);
        for (size_t i = 0U; i < sizeof(f4) / sizeof(f4[0]); ++i)
            family_matrix(true, standalone != 0U, f4[i]);
        for (unsigned int fault = 0U; fault < 3U; ++fault)
        {
            reset(true, standalone != 0U, 0x433U);
            if (fault == 0U)
                fake.fault_at = 2U;
            else if (fault == 1U)
                fake.throw_at = 2U;
            else
                fake.sticky_at = 1U;
            probe_memory_batch_t value = batch(UINT32_C(0x20000000), 64U);
            assert(probe_mem_ap_read(&value, standalone != 0U) == PROBE_MEMORY_OK);
            assert(!value.items[0].valid && innermost_exception == NULL);
            fake.fault_at = fake.sticky_at = fake.throw_at = fake.errors = 0U;
            check_read(standalone != 0U, UINT32_C(0x20000000), 4U);
            ++cases;
        }
        reset(true, standalone != 0U, 0x433U);
        fake.step_ms = 300U;
        probe_memory_batch_t value = batch(UINT32_C(0x20000000), 256U);
        assert(probe_mem_ap_read(&value, standalone != 0U) == PROBE_MEMORY_OK &&
               !value.items[0].valid);
        assert(fake.reads == 2U);
        ++cases;
        reset(true, standalone != 0U, 0x433U);
        value = batch(UINT32_C(0xdeadbeef), 4U);
        assert(probe_mem_ap_read(&value, standalone != 0U) == PROBE_MEMORY_OK &&
               !value.items[0].valid);
        assert(fake.reads == 0U);
        ++cases;
        reset(true, standalone != 0U, 0x433U);
        fake.sleep_at = 1U;
        probe_target_info_t info;
        assert(probe_mem_ap_identify(&info, standalone != 0U) == PROBE_MEMORY_SLEEP &&
               !info.signature_valid);
        ++cases;
    }
    for (unsigned int failure = 0U; failure < 7U; ++failure)
    {
        reset(true, true, 0x433U);
        if (failure == 0U)
            fake.dpidr = 0U;
        if (failure == 1U)
            fake.dpidr = UINT32_MAX;
        if (failure == 2U)
            fake.powered = false;
        if (failure == 3U)
            fake.configured = false;
        if (failure == 4U)
            fake.memory_class = false;
        if (failure == 5U)
            fake.dpidr = UINT32_C(0x2ba03477); /* Private AP0 is ADIv5 only. */
        if (failure == 6U)
            fake.dpidr &= ~1U;
        probe_memory_batch_t value = batch(UINT32_C(0x20000000), 4U);
        assert(probe_mem_ap_read(&value, true) == PROBE_MEMORY_NO_TARGET && fake.reads == 0U &&
               !fake.drove);
        ++cases;
    }
    reset(false, true, 0x410U);
    target_list = &target;
    probe_mem_ap_release_scan();
    assert(fake.detached == 1U && fake.releases == 1U);
    probe_mem_ap_release_scan();
    assert(fake.detached == 1U);
    ++cases;
    reset(true, false, 0x433U);
    target.attached = true;
    target_list = &target;
    probe_mem_ap_release_scan();
    assert(fake.detached == 0U);
    ++cases;
    for (unsigned int standalone = 0U; standalone < 2U; ++standalone)
    {
        for (unsigned int failure = 0U; failure < 3U; ++failure)
        {
            reset(true, standalone != 0U, 0x433U);
            if (failure == 0U)
                fake.fault_at = 1U;
            if (failure == 1U)
                fake.fault_at = 2U;
            if (failure == 2U)
                fake.throw_at = 2U;
            probe_target_info_t info;
            (void)memset(&info, 0xcc, sizeof(info));
            assert(probe_mem_ap_identify(&info, standalone != 0U) == PROBE_MEMORY_FAULT);
            assert(!info.signature_valid && innermost_exception == NULL);
            ++cases;
        }
        reset(true, standalone != 0U, 0x433U);
        probe_memory_batch_t value = {.count = 32U, .total = 1024U};
        for (size_t index = 0U; index < 32U; ++index)
            value.items[index] =
                (probe_memory_item_t){.address = UINT32_C(0x20000000) + (uint32_t)index * 32U,
                                      .length = 32U,
                                      .offset = (uint16_t)(index * 32U)};
        assert(probe_mem_ap_read(&value, standalone != 0U) == PROBE_MEMORY_OK);
        for (size_t index = 0U; index < 32U; ++index)
            assert(value.items[index].valid);
        assert(fake.reads == 32U);
        ++cases;
    }
    reset(false, false, 0x410U);
    target.attached = true;
    fake.status |= CORTEXM_DHCSR_S_HALT;
    target_flash_s first = {.start = UINT32_C(0x08000000), .length = 131072U};
    first.next = calloc(1U, sizeof(*first.next));
    assert(first.next != NULL);
    first.next->start = UINT32_C(0x08080000);
    first.next->length = 524288U;
    target.flash = &first;
    probe_mem_ap_refine_f1_map();
    assert(first.length == 65536U && first.next == NULL && fake.reads == 1U);
    probe_mem_ap_refine_f1_map();
    assert(fake.reads == 1U);
    ++cases;
    /* Map-based RAM is independent of the old F1/F4 apertures. */
    const uint32_t starts[] = {0x00000000U, 0x20000000U, 0x24000000U, 0x30000000U, 0x38000000U};
    for (size_t index = 0U; index < sizeof(starts) / sizeof(starts[0]); ++index)
    {
        reset(true, false, 0x433U);
        test_ram = (target_ram_s){starts[index], 0x80000U, NULL};
        check_read(false, starts[index], 4U);
        check_read(false, starts[index] + 0x7fffcU, 4U);
        probe_memory_batch_t value = batch(starts[index] + 0x7fffeU, 4U);
        const unsigned int reads = fake.reads;
        assert(probe_mem_ap_read(&value, false) == PROBE_MEMORY_OK && !value.items[0].valid);
        assert(fake.reads == reads);
        ++cases;
    }
    for (unsigned int invalid = 0U; invalid < 5U; ++invalid)
    {
        reset(true, false, 0x433U);
        if (invalid == 0U)
            test_ram.length = 0U;
        if (invalid == 1U)
        {
            test_ram.start = 0xfffffff0U;
            test_ram.length = 64U;
        }
        if (invalid == 2U)
            test_ram.next = &test_ram;
        if (invalid == 3U)
        {
            test_ccm.start = test_ram.start;
            test_ccm.length = 4U;
        }
        target_flash_s overlap = {.start = 0x20000000U, .length = 1024U};
        if (invalid == 4U)
            target.flash = &overlap;
        probe_memory_batch_t value = batch(0x20000000U, 4U);
        assert(probe_mem_ap_read(&value, false) == PROBE_MEMORY_OK && !value.items[0].valid);
        assert(fake.reads == 0U);
        ++cases;
    }
    /* Select AP1, detach, and retain only copied RAM + UID-bound AP configuration. */
    reset(true, false, 0x433U);
    test_ram = (target_ram_s){0x24000000U, 0x80000U, NULL};
    ap.apsel = 1U;
    ap.csw = 0x63000000U;
    uint8_t uid[12];
    for (uint32_t index = 0U; index < sizeof(uid); ++index)
        uid[index] = (uint8_t)(0xa5U ^ (fake.uid_address + index));
    probe_mem_ap_remember_target(&target, fake.cpuid, 0xe0042000U, fake.idcode, fake.uid_address,
                                 3U, uid);
    cur_target = NULL;
    probe_mem_ap_invalidate();
    check_read(true, 0x24000000U, 4U);
    assert(fake.last_apsel == 1U && fake.last_csw == 0x63000000U);
    fake.status |= CORTEXM_DHCSR_S_SLEEP;
    probe_memory_batch_t sleeping = batch(0x24000000U, 4U);
    assert(probe_mem_ap_read(&sleeping, true) == PROBE_MEMORY_SLEEP);
    ++cases;
    check_read(true, CORTEXM_DHCSR, 4U); /* PPB does not require gated factory UID reads. */
    fake.status &= ~CORTEXM_DHCSR_S_SLEEP;
    fake.uid_xor = 1U;
    probe_memory_batch_t changed = batch(0x24000000U, 4U);
    unsigned int prior = fake.reads;
    assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_NO_TARGET && fake.reads == prior);
    assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_NO_TARGET && fake.reads == prior);
    ++cases;
    /* A new explicit inspection replaces that context; a different AP/map is never merged. */
    fake.uid_xor = 0U;
    cur_target = &target;
    test_ram = (target_ram_s){0x30000000U, 0x20000U, NULL};
    ap.apsel = 2U;
    probe_mem_ap_remember_target(&target, fake.cpuid, 0xe0042000U, fake.idcode, fake.uid_address,
                                 3U, uid);
    cur_target = NULL;
    probe_mem_ap_invalidate();
    check_read(true, 0x30000000U, 4U);
    assert(fake.last_apsel == 2U);
    changed = batch(0x24000000U, 4U);
    prior = fake.reads;
    assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_OK && !changed.items[0].valid);
    assert(fake.reads == prior);
    ++cases;
    /* UID64 is checked as exactly two words; no fabricated third word/access. */
    for (unsigned int words = 2U; words <= 3U; ++words)
    {
        reset(true, false, 0x4b0U);
        fake.cpuid = target.cpuid = 0x410fd214U; /* Cortex-M33, never F1 DBGMCU policy. */
        fake.forbid_stm32_config = true;
        fake.device_address = 0xe0044000U;
        fake.uid_words = words;
        fake.uid_address = 0x0bfa0700U;
        test_ram = (target_ram_s){0x30000000U, 0x40000U, NULL};
        ap.apsel = 3U;
        ap.csw = 0x63000000U;
        for (uint32_t index = 0U; index < sizeof(uid); ++index)
            uid[index] = (uint8_t)(0xa5U ^ (fake.uid_address + index));
        probe_mem_ap_remember_target(&target, fake.cpuid, 0xe0044000U, fake.idcode,
                                     fake.uid_address, (uint8_t)words, uid);
        cur_target = NULL;
        probe_mem_ap_invalidate();
        check_read(true, 0x30000000U, 4U);
        assert(fake.uid_reads == words && fake.last_apsel == 3U && fake.last_csw == 0x63000000U);
        fake.status |= CORTEXM_DHCSR_S_SLEEP;
        probe_memory_batch_t value = batch(0x30000000U, 4U);
        prior = fake.reads;
        assert(probe_mem_ap_read(&value, true) == PROBE_MEMORY_SLEEP && fake.reads == prior);
        ++cases;
        check_read(true, CORTEXM_DHCSR, 4U);
        fake.status &= ~CORTEXM_DHCSR_S_SLEEP;
        fake.fault_at = fake.reads + 1U; /* Secure/inaccessible memory reports invalid data. */
        value = batch(0x30000000U, 4U);
        assert(probe_mem_ap_read(&value, true) == PROBE_MEMORY_OK && !value.items[0].valid);
        ++cases;
        fake.fault_at = 0U;
        check_read(true, 0x30000000U, 4U);
    }
    /* M4 is not a family ID: H7/MP15 must never touch F1/F4 DBGMCU registers. */
    static const struct
    {
        uint16_t part;
        uint32_t device_address, uid_address, ram_address;
        uint8_t apsel;
    } mapped_m4[] = {{0x450U, 0x5c001000U, 0x1ff1e800U, 0x38000000U, 1U},
                     {0x500U, 0x50081000U, 0x5c005234U, 0x10000000U, 2U}};
    for (size_t index = 0U; index < sizeof(mapped_m4) / sizeof(mapped_m4[0]); ++index)
    {
        reset(true, false, mapped_m4[index].part);
        fake.forbid_legacy_id = fake.forbid_stm32_config = true;
        fake.device_address = mapped_m4[index].device_address;
        fake.uid_address = mapped_m4[index].uid_address;
        test_ram = (target_ram_s){mapped_m4[index].ram_address, 4096U, NULL};
        ap.apsel = mapped_m4[index].apsel;
        ap.csw = 0x63000000U;
        for (uint32_t byte = 0U; byte < sizeof(uid); ++byte)
            uid[byte] = (uint8_t)(0xa5U ^ (fake.uid_address + byte));
        probe_mem_ap_remember_target(&target, fake.cpuid, fake.device_address, fake.idcode,
                                     fake.uid_address, 3U, uid);
        probe_target_info_t info;
        assert(probe_mem_ap_identify(&info, false) == PROBE_MEMORY_OK &&
               info.family == PROBE_TARGET_OTHER && !info.signature_valid);
        ++cases;
        cur_target = NULL;
        probe_mem_ap_invalidate();
        check_read(true, test_ram.start, 4U);
        assert(fake.last_apsel == mapped_m4[index].apsel && fake.last_csw == 0x63000000U);
        assert(probe_mem_ap_identify(&info, true) == PROBE_MEMORY_OK &&
               info.family == PROBE_TARGET_OTHER && !info.signature_valid);
        ++cases;
        fake.status |= CORTEXM_DHCSR_S_SLEEP;
        changed = batch(test_ram.start, 4U);
        prior = fake.reads;
        assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_SLEEP && fake.reads == prior);
        ++cases;
        check_read(true, CORTEXM_DHCSR, 4U);
        fake.status &= ~CORTEXM_DHCSR_S_SLEEP;
        fake.uid_xor = 1U;
        changed = batch(test_ram.start, 4U);
        prior = fake.reads;
        assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_NO_TARGET && fake.reads == prior);
        ++cases;
    }
    /* A failed new inspection must not leave the previous core/AP context usable. */
    fake.uid_xor = 0U;
    cur_target = &target;
    probe_mem_ap_remember_target(&target, fake.cpuid, fake.device_address, fake.idcode,
                                 fake.uid_address, 3U, uid);
    cur_target = NULL;
    probe_mem_ap_invalidate();
    probe_mem_ap_forget_target();
    changed = batch(0x30000000U, 4U);
    prior = fake.reads;
    assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_NO_TARGET && fake.reads == prior);
    ++cases;
    /* Native attached ADIv6 stays on its backend AP; detached AP addressing is not guessed. */
    cur_target = &target;
    dp.version = 3U;
    probe_mem_ap_remember_target(&target, fake.cpuid, fake.device_address, fake.idcode,
                                 fake.uid_address, 3U, uid);
    check_read(false, test_ram.start, 4U);
    cur_target = NULL;
    probe_mem_ap_invalidate();
    changed = batch(test_ram.start, 4U);
    assert(probe_mem_ap_read(&changed, true) == PROBE_MEMORY_NO_TARGET);
    ++cases;
    assert(innermost_exception == NULL);
    adjacent_ram_regions();
    (void)printf("PASS production MEM-AP: %u state/fault cases, F1/F4 and mapped M4/M33 APs, real "
                 "BMD exceptions\n",
                 cases);
    return 0;
}
