/* SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * @file probe_stm32wl3.c
 * @brief Translate BMD byte ranges to STM32WL3 word-addressed Flash commands.
 *
 * No option/OTP programming or implicit protection regression. See docs/CONTROLLERS.md.
 */
#include "probe_flash_io.h"
#include "probe_stm32_extra.h"
#include "cortex.h"
#define WL3_BASE 0x10040000U
#define WL3_COMMAND 0x40001000U
#define WL3_IRQRAW 0x40001010U
#define WL3_SIZE 0x40001014U
#define WL3_ADDRESS 0x40001018U
#define WL3_DATA 0x40001040U
#define WL3_PROTECTION 0x00180000U

/** @brief Recheck protection and the encoded last word index against the saved size. */
static bool wl3_access(target_flash_s *flash)
{
    uint32_t size;
    return probe_flash_read(flash->t, WL3_SIZE, &size) && (size & WL3_PROTECTION) == 0U &&
           (((size & 0xffffU) + 1U) * 4U) == flash->length;
}

/** @brief Reject controller errors even when command completion is also asserted. */
static bool wl3_wait(target_s *target)
{
    const uint32_t deadline = platform_time_ms() + 1000U;
    do
    {
        uint32_t status;
        if (!probe_flash_read(target, WL3_IRQRAW, &status) || (status & 0x0cU) != 0U)
            return false;
        if ((status & 1U) != 0U)
            return true;
        platform_delay(1U);
    } while ((int32_t)(platform_time_ms() - deadline) < 0);
    return false;
}

/** @brief Acknowledge the previous command before waiting for this one to finish. */
static bool wl3_command(target_s *target, uint32_t command)
{
    /* IRQRAW is W1C. Clear stale CMDDONE before launching any new command. */
    return probe_flash_write(target, WL3_IRQRAW, 0x0fU) &&
           probe_flash_write(target, WL3_COMMAND, command) && wl3_wait(target);
}

/** @brief Erase complete 2 KiB pages using word offsets from the WL3 Flash base. */
static bool wl3_erase(target_flash_s *flash, target_addr_t address, size_t length)
{
    if (!probe_flash_contains(flash, address, length, 2048U) || !wl3_access(flash))
        return false;
    if (!wl3_command(flash->t, 0xbbU))
        return false;
    for (size_t offset = 0U; offset < length; offset += 2048U)
        if (!probe_flash_write(flash->t, WL3_ADDRESS,
                               (address - WL3_BASE + (uint32_t)offset) / 4U) ||
            !wl3_command(flash->t, 0x11U))
            return false;
    return true;
}

/** @brief Stage one 32-bit word at a time and stop at the first failed command. */
static bool wl3_write(target_flash_s *flash, target_addr_t address, const void *data, size_t length)
{
    if (data == NULL || !probe_flash_contains(flash, address, length, 4U) || !wl3_access(flash))
        return false;
    if (!wl3_command(flash->t, 0xbbU))
        return false;
    for (size_t offset = 0U; offset < length; offset += 4U)
    {
        uint32_t word;
        (void)memcpy(&word, (const uint8_t *)data + offset, sizeof(word));
        if (!probe_flash_write(flash->t, WL3_IRQRAW, 0x0fU) ||
            !probe_flash_write(flash->t, WL3_ADDRESS,
                               (address - WL3_BASE + (uint32_t)offset) / 4U) ||
            !probe_flash_write(flash->t, WL3_DATA, word) ||
            !probe_flash_write(flash->t, WL3_COMMAND, 0x33U) || !wl3_wait(flash->t))
            return false;
    }
    return true;
}

/** @brief Cross-check AP and JTAG identities before trusting the WL3 size register. */
bool stm32wl3_probe(target_s *target)
{
    const adiv5_access_port_s *ap = cortex_ap(target);
    if (ap == NULL || ap->partno != 0x027U)
        return false;
    uint32_t jtag, signature;
    if (!probe_flash_read(target, 0x40000004U, &jtag) || ((jtag >> 12U) & 0xffffU) != 0x027U ||
        !probe_flash_read(target, WL3_SIZE, &signature))
        return false;
    /* The low half stores the last valid word index. Include word zero in the byte count. */
    const uint32_t bytes = ((signature & 0xffffU) + 1U) * 4U;
    if (bytes < 8192U || bytes > 262144U || (bytes % 2048U) != 0U)
        return false;
    target->part_id = 0x027U;
    target->driver = "STM32WL3";
    target_add_ram32(target, 0x20000000U, (signature & (1U << 17U)) != 0U ? 32768U : 16384U);
    /* UID/debug remain available when secure Flash or SWD-disable bits prevent writes. */
    if ((signature & WL3_PROTECTION) != 0U)
        return true;
    target_flash_s *flash = calloc(1U, sizeof(*flash));
    if (flash == NULL)
        return true;
    flash->start = WL3_BASE;
    flash->length = bytes;
    flash->blocksize = 2048U;
    flash->writesize = 4U;
    flash->erased = 0xffU;
    flash->erase = wl3_erase;
    flash->write = wl3_write;
    target_add_flash(target, flash);
    return true;
}
