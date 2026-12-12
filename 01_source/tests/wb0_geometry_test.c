/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file wb0_geometry_test.c @brief Production WB0 map and erase/write address calculations. */
#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
typedef uint32_t target_addr_t;
typedef struct target target_s;
typedef struct target_flash target_flash_s;
typedef struct
{
    uint16_t partno;
} adiv5_access_port_s;
struct target_flash
{
    target_s *t;
    uint32_t start;
    size_t length, blocksize, writesize;
    bool (*erase)(target_flash_s *, target_addr_t, size_t);
    bool (*write)(target_flash_s *, target_addr_t, const void *, size_t);
    uint8_t erased;
};
struct target
{
    uint16_t part_id;
    const char *driver;
    bool (*mass_erase)(target_s *, void *);
    bool (*enter_flash_mode)(target_s *);
};
static adiv5_access_port_s fixture_ap;
static uint32_t factory_signature, ram_bytes, address_value, command_value;
static target_flash_s *mapped;
#define DEBUG_ERROR(...) ((void)0)
static bool stm32wb0_enter_flash_mode(target_s *target)
{
    (void)target;
    return true;
}
static bool stm32wb0_mass_erase(target_s *target, void *progress)
{
    (void)target;
    (void)progress;
    return true;
}
static bool stm32wb0_flash_wait_complete(target_s *target, void *progress)
{
    (void)target;
    (void)progress;
    return true;
}
static bool stm32wb0_flash_erase(target_flash_s *flash, target_addr_t addr, size_t len);
static bool stm32wb0_flash_write(target_flash_s *flash, target_addr_t dest, const void *src,
                                 size_t len);
static const adiv5_access_port_s *cortex_ap(target_s *target)
{
    (void)target;
    return &fixture_ap;
}
static void target_mem32_write16(target_s *target, uint32_t address, uint16_t value)
{
    (void)target;
    assert(address == 0x48500084U && value == 1U);
}
static uint32_t target_mem32_read32(target_s *target, uint32_t address)
{
    (void)target;
    assert(address == 0x40001014U);
    return factory_signature;
}
static void target_mem32_write32(target_s *target, uint32_t address, uint32_t value)
{
    (void)target;
    if (address == 0x40001018U)
        address_value = value;
    else if (address == 0x40001000U)
        command_value = value;
    else
        assert(address == 0x40001040U);
}
static void target_add_ram32(target_s *target, uint32_t address, uint32_t size)
{
    (void)target;
    assert(address == 0x20000000U);
    ram_bytes = size;
}
static void target_add_flash(target_s *target, target_flash_s *flash)
{
    assert(mapped == NULL);
    mapped = flash;
    flash->t = target;
}
uint32_t stm32wb0_ram_size(uint32_t value);
bool stm32wb0_probe(target_s *target);
#include "wb0_under_test.inc"
int main(void);
int main(void)
{
    unsigned int cases = 0U;
    const uint32_t sizes[] = {32U, 64U, 128U, 192U, 256U};
    for (size_t i = 0U; i < sizeof(sizes) / sizeof(sizes[0]); ++i)
        for (uint32_t ram = 0U; ram < 4U; ++ram)
        {
            mapped = NULL;
            fixture_ap.partno = 0x01eU;
            target_s target = {0};
            factory_signature = (sizes[i] * 256U - 1U) | (ram << 17U);
            assert(stm32wb0_probe(&target));
            assert(mapped != NULL && mapped->start == 0x10040000U &&
                   mapped->length == sizes[i] * 1024U);
            assert(mapped->blocksize == 2048U && mapped->writesize == 256U);
            assert(ram_bytes == (ram == 2U ? 48U : ram == 3U ? 64U : 32U) * 1024U);
            assert(mapped->erase(mapped, mapped->start + 2048U, 2048U));
            assert(address_value == 512U && command_value == 0x11U);
            uint32_t data = 0x12345678U;
            assert(mapped->write(mapped, mapped->start + 4U, &data, sizeof(data)));
            assert(address_value == 1U && command_value == 0x33U);
            free(mapped);
            mapped = NULL;
            ++cases;
        }
    fixture_ap.partno = 0U;
    target_s unknown = {0};
    assert(!stm32wb0_probe(&unknown) && mapped == NULL);
    (void)printf(
        "PASS production WB0: %u capacity/RAM maps, NVM base, erase and write word addresses\n",
        cases);
    return 0;
}
