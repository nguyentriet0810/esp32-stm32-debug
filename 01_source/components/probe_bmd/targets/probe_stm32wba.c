/* SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * @file probe_stm32wba.c
 * @brief Program non-secure STM32WBA2/5/6 Flash through the BMD target interface.
 *
 * See docs/controller_sources.json for ST HAL and CMSIS references.
 * Secure/privileged/option-byte programming is deliberately not an implicit fallback.
 */
#include "probe_flash_io.h"
#include "probe_stm32_extra.h"
#ifdef ESP_PLATFORM
#include "esp_log.h"
#endif
#define WBA_REG 0x40022000U
#define WBA_STATUS (WBA_REG + 0x20U)
#define WBA_CONTROL (WBA_REG + 0x28U)
#define WBA_OPTIONS (WBA_REG + 0x40U)
#define WBA_BUSY 0x00010000U
#define WBA_ERRORS 0x000020faU
#define WBA_LOCK 0x80000000U
#define WBA_DUAL 0x00200000U
#define WBA_SWAP 0x00100000U
#define WBA_TZEN 0x80000000U
#define WBA6_BLOCK 1024U
#define WBA6_BURST 128U
#define WBA6_QUAD 16U
#define WBA6_BWR 0x4000U
typedef struct
{
    /* Keep this member first so BMD callbacks can recover the enclosing allocation. */
    target_flash_s flash;
    uint32_t options;
    uint32_t signature_address;
    uint16_t device;
    uint8_t banks;
} wba_flash_s;

/** @brief Poll for up to one second and check both controller and ECC status. */
static bool wba_wait(target_s *target)
{
    const uint32_t deadline = platform_time_ms() + 1000U;
    unsigned int polls = 0U;
    do
    {
        uint32_t status;
        if (!probe_flash_read(target, WBA_STATUS, &status))
            return false;
        if ((status & (WBA_BUSY | 0x20000U)) == 0U)
        {
            uint32_t ecc;
            return (status & WBA_ERRORS) == 0U && probe_flash_read(target, WBA_REG + 0x30U, &ecc) &&
                   (ecc & 0x80000000U) == 0U;
        }
        /* A short program can finish before the next SWD transaction. Yield on long erases. */
        if (++polls >= 4U)
            platform_delay(1U);
    } while ((int32_t)(platform_time_ms() - deadline) < 0);
    return false;
}

/** @brief Recheck ID, size and options before trusting the registered bank layout. */
static bool wba_access(wba_flash_s *device)
{
    uint32_t options, id;
    uint16_t kib = 0U;
    return probe_flash_read(device->flash.t, WBA_OPTIONS, &options) && options == device->options &&
           (options & 0xffU) == 0xaaU && (options & WBA_TZEN) == 0U &&
           probe_flash_read(device->flash.t, 0xe0044000U, &id) && (id & 0xfffU) == device->device &&
           probe_flash_read16(device->flash.t, device->signature_address, &kib) &&
           (uint32_t)kib * 1024U == device->flash.length;
}

/** @brief Attempt to relock even on failure and propagate either error. */
static bool wba_finish(target_s *target, bool result)
{
    /* Keep the write on the left of && so a failed operation cannot skip cleanup. */
    return probe_flash_write(target, WBA_CONTROL, WBA_LOCK) && result;
}

/** @brief Validate idle state, clear stale errors and verify the unlock sequence. */
static bool wba_begin(wba_flash_s *device)
{
    target_s *target = device->flash.t;
    uint32_t control, status, ecc;
    if (!wba_access(device) || !probe_flash_read(target, WBA_STATUS, &status) ||
        (status & (WBA_BUSY | 0x20000U)) != 0U ||
        !probe_flash_read(target, WBA_REG + 0x30U, &ecc) || (ecc & 0x80000000U) != 0U ||
        !probe_flash_write(target, WBA_STATUS, WBA_ERRORS | 1U) ||
        !probe_flash_read(target, WBA_CONTROL, &control))
        return false;
    if ((control & WBA_LOCK) != 0U && (!probe_flash_write(target, WBA_REG + 8U, 0x45670123U) ||
                                       !probe_flash_write(target, WBA_REG + 8U, 0xcdef89abU)))
        return wba_finish(target, false);
    if (!probe_flash_read(target, WBA_CONTROL, &control) || (control & WBA_LOCK) != 0U)
        return wba_finish(target, false);
    return true;
}

/** @brief Translate a logical page into a physical bank and check both WRP windows. */
static bool wba_page_access(wba_flash_s *device, uint32_t logical_page, uint32_t *command)
{
    const uint32_t pages = (uint32_t)(device->flash.length / device->flash.blocksize);
    const uint32_t per_bank = pages / device->banks;
    uint32_t bank = logical_page / per_bank;
    const uint32_t page = logical_page % per_bank;
    if (bank >= device->banks || page >= 128U)
        return false;
    /* Bank swap reverses physical bank selection but preserves the page index. */
    if (device->banks == 2U && (device->options & WBA_SWAP) != 0U)
        bank ^= 1U;
    /* Read WRP windows before unlock/erase/program; never change any protection bits. */
    for (uint32_t area = 0U; area < 2U; ++area)
    {
        uint32_t wrp;
        if (!probe_flash_read(device->flash.t, WBA_REG + 0x58U + bank * 0x10U + area * 4U, &wrp))
            return false;
        const uint32_t start = wrp & 0x7fU, end = (wrp >> 16U) & 0x7fU;
        if (start <= end && page >= start && page <= end)
            return false;
    }
    *command = (page << 3U) | ((bank != 0U) ? 0x800U : 0U);
    return true;
}

/** @brief Preflight every page, then erase each page and check completion separately. */
static bool wba_erase(target_flash_s *flash, target_addr_t address, size_t length)
{
    wba_flash_s *device = (wba_flash_s *)flash;
    if (!probe_flash_contains(flash, address, length, flash->blocksize))
        return false;
    /* Preflight the entire requested range so a protected later page cannot cause a partial erase.
     */
    for (size_t offset = 0U; offset < length; offset += flash->blocksize)
    {
        uint32_t command;
        if (!wba_page_access(
                device, (address - flash->start + (uint32_t)offset) / (uint32_t)flash->blocksize,
                &command))
            return false;
    }
    if (!wba_begin(device))
        return false;
    bool result = true;
    for (size_t offset = 0U; offset < length && result; offset += flash->blocksize)
    {
        uint32_t command;
        result = wba_page_access(device,
                                 (address - flash->start + (uint32_t)offset) /
                                     (uint32_t)flash->blocksize,
                                 &command) &&
                 probe_flash_write(flash->t, WBA_CONTROL, command | 0x10002U) && wba_wait(flash->t);
    }
    return wba_finish(flash->t, result);
}

/** @brief Report the failed phase before cleanup, without sending unsolicited RSP packets. */
static void wba6_error(target_s *target, uint32_t address, const char *phase)
{
#ifdef ESP_PLATFORM
    uint32_t status, ecc;
    const bool sr_ok = probe_flash_read(target, WBA_STATUS, &status);
    const bool ecc_ok = probe_flash_read(target, WBA_REG + 0x30U, &ecc);
    ESP_LOGE("WBA6", "%s addr=%08lx NSSR=%s%08lx ECC=%s%08lx", phase, (unsigned long)address,
             sr_ok ? "" : "unread:", (unsigned long)status, ecc_ok ? "" : "unread:",
             (unsigned long)ecc);
#else
    (void)target;
    (void)address;
    (void)phase;
#endif
}

/** @brief Issue consecutive 32-bit MEM-AP accesses, or verify an erased run without writing ECC. */
static bool wba6_transfer(target_s *target, uint32_t address, const uint8_t *src, size_t length,
                          bool erased)
{
    volatile bool ok = false;
    TRY(EXCEPTION_ALL)
    {
        if (erased)
        {
            uint32_t readback[WBA6_BURST / 4U];
            ok = !target_mem32_read(target, readback, address, length) &&
                 memcmp(src, readback, length) == 0;
        }
        else
            ok = !target_mem32_write(target, address, src, length);
    }
    CATCH()
    {
    default:
        break;
    }
    return ok;
}

/** @brief A fully erased quad-word should remain available for a later ECC-protected write. */
static bool wba6_blank_quad(const uint8_t *src)
{
    for (size_t i = 0U; i < WBA6_QUAD; ++i)
        if (src[i] != 0xffU)
            return false;
    return true;
}

/** @brief RM0515: program eight consecutive quad-words only on a 128-byte boundary.
 * BMD pads sparse buffers with FF. Never program a blank quad just to fill a burst.
 * A failed transfer may already have changed Flash, so do not retry it in place.
 */
static bool wba6_program(target_s *target, uint32_t address, const uint8_t *src, size_t remaining)
{
    uint32_t mode = 0U;
    while (remaining != 0U)
    {
        const bool erased = wba6_blank_quad(src);
        size_t count = WBA6_QUAD;
        if ((address % WBA6_BURST) == 0U && remaining >= WBA6_BURST)
        {
            while (count < WBA6_BURST && wba6_blank_quad(src + count) == erased)
                count += WBA6_QUAD;
            if (!erased && count != WBA6_BURST)
                count = WBA6_QUAD;
        }
        const uint32_t next = erased ? 0U : (count == WBA6_BURST ? WBA6_BWR | 1U : 1U);
        if (mode != next)
        {
            if ((mode && !probe_flash_write(target, WBA_CONTROL, 0U)) ||
                (next && !probe_flash_write(target, WBA_CONTROL, next)))
            {
                wba6_error(target, address, "mode");
                return false;
            }
            mode = next;
        }
        if (!wba6_transfer(target, address, src, count, erased))
        {
            wba6_error(target, address, erased ? "blank-check" : "SWD-write");
            return false;
        }
        if (!erased && !wba_wait(target))
        {
            wba6_error(target, address, "program-wait");
            return false;
        }
        address += (uint32_t)count;
        src += count;
        remaining -= count;
    }
    return !mode || probe_flash_write(target, WBA_CONTROL, 0U);
}

/** @brief Check every touched page before programming complete hardware write units. */
static bool wba_write(target_flash_s *flash, target_addr_t address, const void *data, size_t length)
{
    wba_flash_s *device = (wba_flash_s *)flash;
    const bool wba6 = device->device == 0x4b0U;
    const size_t unit = wba6 ? WBA6_QUAD : flash->writesize;
    if (data == NULL || !probe_flash_contains(flash, address, length, unit))
        return false;
    const uint32_t first = (address - flash->start) / (uint32_t)flash->blocksize;
    const uint32_t last =
        (address - flash->start + (uint32_t)length - 1U) / (uint32_t)flash->blocksize;
    for (uint32_t page = first; page <= last; ++page)
    {
        uint32_t command;
        if (!wba_page_access(device, page, &command))
        {
            if (wba6)
                wba6_error(flash->t, address, "WRP");
            return false;
        }
    }
    if (!wba_begin(device))
    {
        if (wba6)
            wba6_error(flash->t, address, "begin");
        return false;
    }
    if (wba6)
    {
        const bool programmed = wba6_program(flash->t, address, data, length);
        const bool locked = wba_finish(flash->t, programmed);
        if (programmed && !locked)
            wba6_error(flash->t, address, "lock");
        return locked;
    }
    bool result = true;
    for (size_t offset = 0U; offset < length && result; offset += flash->writesize)
    {
        result = probe_flash_write(flash->t, WBA_CONTROL, 1U);
        /* A write unit spans consecutive words. The input buffer can be unaligned. */
        for (size_t word = 0U; word < flash->writesize && result; word += 4U)
        {
            uint32_t value;
            (void)memcpy(&value, (const uint8_t *)data + offset + word, sizeof(value));
            result =
                probe_flash_write(flash->t, address + (uint32_t)offset + (uint32_t)word, value);
        }
        result = result && wba_wait(flash->t);
        if (!probe_flash_write(flash->t, WBA_CONTROL, 0U))
            result = false;
    }
    return wba_finish(flash->t, result);
}

/** @brief Register RAM first and add Flash callbacks only for usable bank layouts. */
bool stm32wba_probe(target_s *target)
{
    /* The WBA6 debug port can report 0x4b00 while DBGMCU.DEV_ID is 0x4b0.
     * Accept this exact alias only. Keep the independent DBGMCU check below
     * and preserve the raw port identity for other probes and diagnostics. */
    const uint16_t part = (target->part_id == 0x4b00U) ? 0x4b0U : target->part_id;
    if (part != 0x4b2U && part != 0x492U && part != 0x4b0U)
        return false;
    uint32_t id, options;
    if (!probe_flash_read(target, 0xe0044000U, &id) || (id & 0xfffU) != part ||
        !probe_flash_read(target, WBA_OPTIONS, &options))
        return false;
    const uint32_t signature =
        part == 0x4b2U ? 0x0bf8d7a0U : (part == 0x492U ? 0x0bf907a0U : 0x0bfa07a0U);
    uint16_t kib = 0U;
    const uint32_t page_size = part == 0x4b2U ? 4096U : 8192U;
    if (!probe_flash_read16(target, signature, &kib) || kib < 8U ||
        kib > (part == 0x4b2U ? 512U : (part == 0x492U ? 1024U : 2048U)) ||
        ((uint32_t)kib * 1024U % page_size) != 0U)
        return false;
    /* RM0515 G/I densities also select SRAM1; never use the CMSIS maximum for G. */
    if (part == 0x4b0U && kib != 1024U && kib != 2048U)
        return false;
    target->driver = part == 0x4b2U ? "STM32WBA2x" : (part == 0x492U ? "STM32WBA5x" : "STM32WBA6x");
    /* WBA2/5: DEV_ID and density do not uniquely determine RAM (e.g. WBA50 vs WBA55).
     * WBA6: RM0515 G has 192 KiB SRAM1, I has 448 KiB; SRAM2 stays at 0x20070000. */
    const uint32_t sram1 = part == 0x4b0U ? (kib == 2048U ? 0x70000U : 0x30000U)
                                          : (part == 0x492U ? 0x4000U : 0xa000U);
    target_add_ram32(target, 0x20000000U, sram1);
    target_add_ram32(target, part == 0x4b0U ? 0x20070000U : 0x20010000U,
                     part == 0x4b0U ? 0x10000U : (part == 0x492U ? 0xc000U : 0x2000U));
    /* Protected/TrustZone targets remain identifiable, with no advertised erase/write map. */
    if ((options & 0xffU) != 0xaaU || (options & WBA_TZEN) != 0U)
        return true;
    wba_flash_s *device = calloc(1U, sizeof(*device));
    if (device == NULL)
        return true;
    device->flash.start = 0x08000000U;
    device->flash.length = (uint32_t)kib * 1024U;
    device->flash.blocksize = page_size;
    /* BMD callback size, not the hardware programming unit. One WBA6 buffer per unlock. */
    device->flash.writesize = part == 0x4b0U ? WBA6_BLOCK : (part == 0x4b2U ? 8U : 16U);
    device->flash.erased = 0xffU;
    device->flash.erase = wba_erase;
    device->flash.write = wba_write;
    device->options = options;
    device->signature_address = signature;
    device->device = part;
    device->banks = (part == 0x4b0U && (options & WBA_DUAL) != 0U) ? 2U : 1U;
    /* PNB is 7-bit. Reject impossible bank geometries before exposing callbacks. */
    if (device->flash.length / page_size / device->banks > 128U)
    {
        free(device);
        return true;
    }
    target_add_flash(target, &device->flash);
    return true;
}
