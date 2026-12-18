/* SPDX-License-Identifier: GPL-3.0-or-later */
/** Production controllers against a checked register/NVM state machine, not callback stubs. */
#include "controller_backend.h"
#include "exception.h"
#include "../components/probe_bmd/targets/probe_stm32wba.c"
#include "../components/probe_bmd/targets/probe_stm32wl3.c"
typedef struct
{
    const char *name;
    uint16_t part;
    uint32_t base, size, page, write;
} source_case_s;
typedef struct
{
    uint32_t kib, sram1_bytes, sram2_start, sram2_bytes, bank2_start;
} manual_case_s;
#include "controller_cases.inc"
static struct
{
    const source_case_s *source;
    uint32_t options, control, status, irq, address, data, wrp[2][2], time, ecc;
    uint32_t kib, ram_bit, bank_commands[8], key_step;
    unsigned int calls, fault_at, throw_at, flash_writes, erase_count, program_words, commands;
    unsigned int bursts, quads, blank_checks, unlocks;
    uint32_t after_program_status, after_program_ecc;
    bool busy, error, lock_stuck;
    uint8_t flash[2097152], staging[16];
} model;
static target_s device;
static adiv5_access_port_s ap;
static unsigned int cases;
uint32_t platform_time_ms(void)
{
    return model.time++;
}
void platform_delay(uint32_t ms)
{
    model.time += ms;
}
adiv5_access_port_s *cortex_ap(target_s *target)
{
    (void)target;
    return &ap;
}
static bool failed(void)
{
    ++model.calls;
    if (model.calls == model.throw_at)
        raise_exception(EXCEPTION_TIMEOUT, "injected controller AP fault");
    return model.calls == model.fault_at;
}
bool target_mem32_read(target_s *target, void *destination, target_addr_t address, size_t length)
{
    (void)target;
    uint32_t value = 0;
    if (address >= model.source->base &&
        (uint64_t)address + length <= (uint64_t)model.source->base + model.kib * 1024U)
    {
        assert(model.source->part == 0x4b0U && model.control == 0U);
        assert(length && length <= 128U && length % 16U == 0U);
        ++model.blank_checks;
        memcpy(destination, model.flash + (address - model.source->base), length);
        return failed();
    }
    if (address == model.source->size)
        value = model.source->part == 0x27U ? ((model.kib * 256U - 1U) | model.ram_bit) : model.kib;
    else if (address == 0xe0044000U)
        value = 0x10000000U | model.source->part;
    else if (address == FACT_WBA_OPTIONS)
        value = model.options;
    else if (address == FACT_WBA_CONTROL)
        value = model.control;
    else if (address == FACT_WBA_STATUS)
        value = model.busy ? FACT_WBA_STATUS_BUSY : (model.error ? 0x10U : model.status);
    else if (address == FACT_WBA_REG + 0x30U)
        value = model.ecc;
    else if (address >= FACT_WBA_REG + 0x58U && address <= FACT_WBA_REG + 0x6cU)
    {
        uint32_t offset = address - FACT_WBA_REG - 0x58U;
        assert(offset % 16U == 0U || offset % 16U == 4U);
        value = model.wrp[offset / 16U][offset % 16U / 4U];
    }
    else if (address == 0x40000004U)
        value = 0x10000001U | ((uint32_t)model.source->part << 12U);
    else if (address == FACT_WL3_IRQRAW)
        value = model.busy ? 0U : (model.error ? 4U : model.irq);
    else
        assert(false);
    assert(length == 4U || (length == 2U && address == model.source->size));
    (void)memcpy(destination, &value, length);
    return failed(); /* Even a failing read delivers plausible data to catch unchecked status. */
}
bool target_mem32_write(target_s *target, target_addr_t address, const void *data, size_t length)
{
    (void)target;
    if (length > 4U)
    {
        assert(model.source->part == 0x4b0U);
        assert(address >= model.source->base &&
               (uint64_t)address + length <= (uint64_t)model.source->base + model.kib * 1024U);
        assert((model.status & (FACT_WBA_STATUS_BUSY | FACT_WBA_STATUS_WDW)) == 0U);
        assert(length == 128U || length == 16U);
        assert(address % length == 0U);
        assert(model.control == (length == 128U ? 0x4001U : 1U));
        if (length == 128U)
            ++model.bursts;
        else
            ++model.quads;
        /* An interrupted SWD burst can fail at any word, before Flash commits. */
        for (size_t i = 0U; i < length; i += 4U)
        {
            model.status = FACT_WBA_STATUS_WDW;
            if (failed())
                return true;
            ++model.flash_writes;
        }
        if (!model.error && !model.busy)
            memcpy(model.flash + (address - model.source->base), data, length);
        model.status = 1U | model.after_program_status;
        model.ecc = model.after_program_ecc;
        return false;
    }
    assert(length == 4U);
    uint32_t value;
    (void)memcpy(&value, data, 4U);
    if (failed())
        return true;
    if (address == FACT_WBA_REG + 8U)
    {
        if (value == 0x45670123U)
            model.key_step = 1U;
        else
        {
            assert(value == 0xcdef89abU && model.key_step == 1U);
            ++model.unlocks;
            if (!model.lock_stuck)
                model.control &= ~FACT_WBA_LOCK;
        }
    }
    else if (address == FACT_WBA_STATUS)
        model.status &= ~value;
    else if (address == FACT_WBA_CONTROL)
    {
        if ((value & FACT_WBA_LOCK) != 0U)
        {
            model.control = FACT_WBA_LOCK;
            model.program_words = 0U;
            return false;
        }
        assert((model.control & FACT_WBA_LOCK) == 0U);
        model.control = value;
        if ((value & 0x10002U) == 0x10002U)
        {
            uint32_t bank = (value & 0x800U) != 0U ? 1U : 0U;
            uint32_t physical_bank = bank;
            if ((model.options & FACT_WBA_DUAL) != 0U && (model.options & FACT_WBA_SWAP) != 0U)
                bank ^= 1U;
            uint32_t banks = (model.options & FACT_WBA_DUAL) != 0U ? 2U : 1U;
            uint32_t offset =
                bank * (model.kib * 1024U / banks) + ((value >> 3U) & 0x7fU) * model.source->page;
            assert(offset + model.source->page <= model.kib * 1024U);
            if (model.erase_count < 8U)
                model.bank_commands[model.erase_count] = physical_bank;
            ++model.erase_count;
            if (!model.error && !model.busy)
                (void)memset(model.flash + offset, 0xff, model.source->page);
            model.status = 1U;
        }
    }
    else if (address >= model.source->base &&
             (uint64_t)address + 4U <= (uint64_t)model.source->base + model.kib * 1024U)
    {
        assert(model.source->part != 0x27U && model.control == 1U);
        ++model.flash_writes;
        (void)memcpy(model.staging + model.program_words * 4U, &value, 4U);
        ++model.program_words;
        model.status =
            0x20000U; /* WDW stays asserted until the complete 64/128-bit unit arrives. */
        if (model.program_words == model.source->write / 4U)
        {
            uint32_t start = address - model.source->base + 4U - model.source->write;
            assert(start % model.source->write == 0U);
            if (!model.error && !model.busy)
                (void)memcpy(model.flash + start, model.staging, model.source->write);
            model.program_words = 0U;
            model.status = 1U;
        }
    }
    else if (address == FACT_WL3_IRQRAW)
        model.irq &= ~value;
    else if (address == FACT_WL3_ADDRESS)
        model.address = value;
    else if (address == FACT_WL3_DATA)
        model.data = value;
    else if (address == FACT_WL3_COMMAND)
    {
        assert(model.irq == 0U);
        ++model.commands;
        uint32_t offset = model.address * 4U;
        if (value == 0x11U)
        {
            assert(offset % 2048U == 0U && offset + 2048U <= model.kib * 1024U);
            ++model.erase_count;
            if (!model.error && !model.busy)
                (void)memset(model.flash + offset, 0xff, 2048U);
        }
        else if (value == 0x33U)
        {
            assert(offset + 4U <= model.kib * 1024U);
            ++model.flash_writes;
            if (!model.error && !model.busy)
                (void)memcpy(model.flash + offset, &model.data, 4U);
        }
        else
            assert(value == 0xbbU);
        model.irq = 3U;
    }
    else
        assert(false); /* No option, security, OTP, mass-erase or CPU-control writes allowed. */
    return false;
}
void target_add_flash(target_s *target, target_flash_s *flash)
{
    flash->t = target;
    flash->next = target->flash;
    target->flash = flash;
}
void target_add_ram32(target_s *target, uint32_t start, uint32_t length)
{
    target_ram_s *ram = calloc(1, sizeof(*ram));
    assert(ram);
    ram->start = start;
    ram->length = length;
    ram->next = target->ram;
    target->ram = ram;
}
static void cleanup(void)
{
    while (device.flash)
    {
        target_flash_s *next = device.flash->next;
        free(device.flash);
        device.flash = next;
    }
    while (device.ram)
    {
        target_ram_s *next = device.ram->next;
        free(device.ram);
        device.ram = next;
    }
}
static void reset(const source_case_s *source, uint32_t options, uint32_t kib)
{
    cleanup();
    (void)memset(&model, 0, sizeof(model));
    (void)memset(&device, 0, sizeof(device));
    model.source = source;
    model.options = options;
    model.kib = kib;
    model.control = FACT_WBA_LOCK;
    model.irq = 1U;
    for (size_t bank = 0; bank < 2; bank++)
        for (size_t area = 0; area < 2; area++)
            model.wrp[bank][area] = 0x7fU;
    device.part_id = source->part;
    ap.partno = source->part;
    assert((source->part == 0x27U ? stm32wl3_probe(&device) : stm32wba_probe(&device)));
}
int main(void);
int main(void)
{
    uint8_t data[32];
    for (size_t i = 0; i < sizeof(data); i++)
        data[i] = (uint8_t)(i ^ 0xa5U);
    for (size_t row = 0; row < sizeof(controller_cases) / sizeof(controller_cases[0]); row++)
    {
        const source_case_s *source = &controller_cases[row];
        uint32_t kib = source->part == 0x27U ? 128U : (source->part == 0x4b0U ? 1024U : 512U);
        reset(source, 0xaaU, kib);
        target_flash_s *flash = device.flash;
        assert(flash);
        assert(flash->start == source->base && flash->length == kib * 1024U);
        assert(flash->blocksize == source->page);
        assert(flash->writesize == (source->part == 0x4b0U ? 1024U : source->write));
        ++cases;
        uint32_t last = flash->start + (uint32_t)flash->length - source->page;
        assert(flash->erase(flash, last, source->page));
        assert(model.flash[flash->length - 1U] == 0xffU);
        ++cases;
        assert(flash->write(flash, last, data, sizeof(data)));
        assert(memcmp(model.flash + last - source->base, data, sizeof(data)) == 0);
        ++cases;
        unsigned int writes = model.flash_writes, erases = model.erase_count;
        assert(!flash->write(flash, flash->start - 4U, data, source->write));
        assert(!flash->write(flash, flash->start + (uint32_t)flash->length, data, source->write));
        assert(!flash->write(flash, flash->start + 1U, data, source->write));
        assert(!flash->write(flash, flash->start, data, source->write - 1U));
        assert(!flash->write(flash, flash->start, NULL, source->write));
        assert(!flash->write(flash, flash->start, data, 0U));
        assert(!flash->erase(flash, flash->start + 1U, source->page));
        assert(!flash->erase(flash, flash->start, 0U));
        assert(model.flash_writes == writes && model.erase_count == erases);
        cases += 8U;
        for (unsigned int failure = 1U; failure <= 3U; failure++)
        {
            reset(source, 0xaaU, kib);
            flash = device.flash;
            if (failure == 1U)
                model.error = true;
            if (failure == 2U)
                model.busy = true;
            if (failure == 3U)
                model.throw_at = model.calls + 1U;
            assert(!flash->write(flash, flash->start, data, source->write));
            ++cases;
        }
        for (unsigned int operation = 0U; operation < 2U; operation++)
        {
            reset(source, 0xaaU, kib);
            flash = device.flash;
            unsigned int begin = model.calls;
            assert(operation ? flash->erase(flash, flash->start, source->page)
                             : flash->write(flash, flash->start, data, source->write));
            unsigned int transactions = model.calls - begin;
            for (unsigned int exception = 0U; exception < 2U; exception++)
                for (unsigned int fault = 1U; fault <= transactions; fault++)
                {
                    reset(source, 0xaaU, kib);
                    flash = device.flash;
                    if (exception)
                        model.throw_at = model.calls + fault;
                    else
                        model.fault_at = model.calls + fault;
                    assert(!(operation ? flash->erase(flash, flash->start, source->page)
                                       : flash->write(flash, flash->start, data, source->write)));
                    assert(innermost_exception == NULL);
                    ++cases;
                }
        }
        reset(source, 0xaaU, kib);
        flash = device.flash;
        model.kib = kib / 2U;
        assert(!flash->write(flash, flash->start, data, source->write) && model.flash_writes == 0U);
        ++cases;
        if (source->part != 0x27U)
        {
            for (unsigned int protection = 0; protection < 4; protection++)
            {
                reset(source,
                      protection == 0U
                          ? 0xbbU
                          : (protection == 1U ? 0xccU : (protection == 2U ? 0x800000aaU : 0x55U)),
                      kib);
                assert(!device.flash && device.driver);
                ++cases;
            }
            reset(source, 0xaaU, kib);
            flash = device.flash;
            model.options ^= FACT_WBA_TZEN;
            assert(!flash->write(flash, flash->start, data, source->write) &&
                   model.flash_writes == 0U);
            ++cases;
            reset(source, 0xaaU, kib);
            flash = device.flash;
            model.wrp[0][0] = 0x00010001U;
            assert(!flash->erase(flash, flash->start, source->page * 2U) &&
                   model.erase_count == 0U);
            ++cases;
            reset(source, 0xaaU, kib);
            flash = device.flash;
            model.ecc = FACT_WBA_ECC_UNCORRECTABLE;
            assert(!flash->write(flash, flash->start, data, source->write) &&
                   model.flash_writes == 0U);
            ++cases;
            reset(source, 0xaaU, kib);
            flash = device.flash;
            model.lock_stuck = true;
            assert(!flash->erase(flash, flash->start, source->page) && model.erase_count == 0U);
            ++cases;
            reset(source, 0xaaU, kib);
            flash = device.flash;
            model.status = FACT_WBA_STATUS_WDW;
            assert(!flash->write(flash, flash->start, data, source->write) &&
                   model.flash_writes == 0U);
            ++cases;
        }
        else
        {
            reset(source, 0xaaU, kib);
            flash = device.flash;
            model.ram_bit = FACT_WL3_PROTECTION;
            assert(!flash->write(flash, flash->start, data, 4U) && model.commands == 0U);
            ++cases;
        }
    }
    /* Cross-bank page selection, including swapped logical/physical bank mapping. */
    const source_case_s *wba6 = NULL;
    for (size_t row = 0; row < sizeof(controller_cases) / sizeof(controller_cases[0]); row++)
        if (controller_cases[row].part == 0x4b0U)
        {
            wba6 = &controller_cases[row];
            break;
        }
    assert(wba6);
    assert(wba6->write == 16U);
    uint8_t block[1025];
    memset(block, 0xa5, sizeof(block));
    reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
    assert(device.flash->write(device.flash, 0x0811b000U, block + 1U, 1024U));
    assert(model.bursts == 8U && !model.quads && model.unlocks == 1U);
    assert(model.control == FACT_WBA_LOCK && !memcmp(model.flash + 0x11b000U, block + 1U, 1024U));
    ++cases;
    reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
    memset(model.flash, 0xff, 1024U);
    memset(block + 32U, 0xff, 16U);
    memset(block + 128U, 0xff, 128U);
    assert(device.flash->write(device.flash, wba6->base, block, 1024U));
    assert(model.bursts == 6U && model.quads == 7U && model.blank_checks == 2U);
    assert(!memcmp(model.flash, block, 1024U) && model.control == FACT_WBA_LOCK);
    ++cases;
    memset(block, 0xff, sizeof(block));
    assert(!device.flash->write(device.flash, wba6->base, block, 1024U));
    assert(model.control == FACT_WBA_LOCK && model.bursts == 6U);
    ++cases;
    reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
    memset(model.flash, 0xff, 1024U);
    assert(device.flash->write(device.flash, wba6->base, block, 1024U));
    assert(!model.flash_writes && model.blank_checks == 8U && model.control == FACT_WBA_LOCK);
    ++cases;
    memset(block, 0x5a, sizeof(block));
    /* Reject the whole request before programming across a protected bank boundary. */
    reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
    model.wrp[1][0] = 0U;
    assert(!device.flash->write(device.flash, 0x080ffe00U, block, 1024U));
    assert(model.unlocks == 0U && model.flash_writes == 0U);
    ++cases;
    /* End-of-program errors must stop the next burst, even if data reached Flash. */
    for (unsigned int n = 0U; n < 4U; ++n)
    {
        reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
        static const uint32_t post_status[] = {0x80U, FACT_WBA_STATUS_WDW, FACT_WBA_STATUS_BUSY, 0U};
        model.after_program_status = post_status[n];
        model.after_program_ecc = n == 3U ? FACT_WBA_ECC_UNCORRECTABLE : 0U;
        assert(!device.flash->write(device.flash, wba6->base, block, 1024U));
        assert(model.bursts == 1U && model.control == FACT_WBA_LOCK);
        ++cases;
    }
    reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
    unsigned int start_calls = model.calls;
    assert(device.flash->write(device.flash, wba6->base, block, 256U));
    const unsigned int total_calls = model.calls - start_calls;
    for (unsigned int exception = 0U; exception < 2U; ++exception)
        for (unsigned int i = 1U; i <= total_calls; ++i)
        {
            reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
            const unsigned int failed_at = model.calls + i;
            if (exception)
                model.throw_at = failed_at;
            else
                model.fault_at = failed_at;
            assert(!device.flash->write(device.flash, wba6->base, block, 256U));
            assert(model.calls >= failed_at && model.bursts <= 2U);
            assert(i == total_calls || model.control == FACT_WBA_LOCK);
            assert(innermost_exception == NULL);
            ++cases;
        }
    /* Real WBA6 DP part and DBGMCU.DEV_ID differ. A scan hint alone must
     * never authorize a different controller or a generic shifted ID. */
    reset(wba6, 0xaaU | FACT_WBA_DUAL, 2048U);
    cleanup();
    device.part_id = 0x4b00U;
    assert(stm32wba_probe(&device) && device.part_id == 0x4b00U);
    assert(strcmp(device.driver, "STM32WBA6x") == 0 && device.flash);
    assert(device.flash->length == 2097152U && device.flash->blocksize == 8192U);
    assert(device.flash->erase(device.flash, 0x081fe000U, 8192U));
    ++cases;
    cleanup();
    device.part_id = 0x4b01U;
    assert(!stm32wba_probe(&device) && !device.flash && !device.ram);
    ++cases;
    reset(wba6, 0xaaU | FACT_WBA_DUAL | FACT_WBA_TZEN, 2048U);
    cleanup();
    device.part_id = 0x4b00U;
    assert(stm32wba_probe(&device) && !device.flash);
    ++cases;
    cleanup();
    /* Keep density, signature address and options valid. Only DEV_ID
     * disagrees with the debug port, independently of the fixture order. */
    source_case_s mismatch = *wba6;
    mismatch.part = 0x492U;
    model.source = &mismatch;
    model.options = 0xaaU | FACT_WBA_DUAL;
    device.part_id = 0x4b00U;
    assert(!stm32wba_probe(&device) && !device.flash && !device.ram);
    ++cases;
    for (size_t layout = 0U; layout < sizeof(manual_layouts) / sizeof(manual_layouts[0]); ++layout)
        for (unsigned int swap = 0U; swap < 2U; swap++)
        {
            const manual_case_s *expected = &manual_layouts[layout];
            reset(wba6, 0xaaU | FACT_WBA_DUAL | (swap ? FACT_WBA_SWAP : 0U), expected->kib);
            unsigned int regions = 0U;
            for (const target_ram_s *ram = device.ram; ram != NULL; ram = ram->next)
            {
                assert(
                    (ram->start == 0x20000000U && ram->length == expected->sram1_bytes) ||
                    (ram->start == expected->sram2_start && ram->length == expected->sram2_bytes));
                ++regions;
            }
            assert(regions == 2U);
            ++cases;
            target_flash_s *flash = device.flash;
            uint32_t middle = expected->bank2_start;
            assert(middle == flash->start + (uint32_t)flash->length / 2U);
            assert(flash->erase(flash, middle - 8192U, 16384U));
            assert(model.bank_commands[0] == swap && model.bank_commands[1] == (swap ^ 1U));
            assert(flash->write(flash, middle - 16U, data, 32U));
            assert(memcmp(model.flash + middle - flash->start - 16U, data, 32U) == 0);
            ++cases;
            model.wrp[swap][0] = 0U;
            assert(!flash->erase(flash, flash->start, 8192U) && model.erase_count == 2U);
            ++cases;
        }
    reset(wba6, 0xaaU, 2048U);
    assert(device.flash == NULL);
    ++cases;
    const source_case_s *wl3 =
        &controller_cases[sizeof(controller_cases) / sizeof(controller_cases[0]) - 1U];
    assert(wl3->part == 0x27U);
    for (unsigned int ram = 0U; ram < 2U; ram++)
        for (unsigned int secure = 0U; secure < 2U; secure++)
        {
            reset(wl3, 0xaaU, 256U);
            cleanup();
            model.ram_bit = (ram ? FACT_WL3_RAM32 : 0U) | (secure ? FACT_WL3_PROTECTION : 0U);
            assert(stm32wl3_probe(&device));
            assert(device.ram->length == (ram ? 32768U : 16384U));
            assert((device.flash != NULL) == (secure == 0U) && model.flash_writes == 0U);
            ++cases;
        }
    cleanup();
    device.part_id = 0x999U;
    ap.partno = 0x999U;
    unsigned int before = model.calls;
    assert(!stm32wba_probe(&device) && !stm32wl3_probe(&device) && model.calls == before);
    ++cases;
    cleanup();
    printf("PASS production WBA/WL3: %u geometry/controller/bank/security/fault cases from %zu ST "
           "headers\n",
           cases, sizeof(controller_cases) / sizeof(controller_cases[0]));
    return 0;
}
