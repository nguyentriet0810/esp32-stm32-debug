/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file f4_geometry_test.c @brief Execute generated production attach with recorded bus/map I/O.
 */
#include <assert.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include "probe_stm32f4_geometry.h"

typedef struct
{
    uint16_t part_id;
    uint32_t target_options;
} target_s;

typedef struct
{
    uint32_t start;
    uint32_t length;
    uint32_t blocksize;
    uint8_t sector;
    uint8_t split;
} recorded_flash_t;

static recorded_flash_t regions[12];
static size_t region_count;
static uint16_t factory_size;
static uint32_t option_value;
static uint32_t ram_bytes;
static uint32_t ccm_bytes;
static unsigned int signature_reads;
static bool bus_fault;

static bool cortexm_attach(target_s *target)
{
    (void)target;
    return true;
}
static void stm32f4_configure_dbgmcu(target_s *target)
{
    (void)target;
}
static uint16_t target_mem32_read16(target_s *target, uint32_t address)
{
    (void)target;
    assert(address == UINT32_C(0x1fff7a22));
    ++signature_reads;
    return factory_size;
}
static uint32_t target_mem32_read32(target_s *target, uint32_t address)
{
    (void)target;
    assert(address == UINT32_C(0x40023c14));
    return option_value;
}
static bool target_check_error(target_s *target)
{
    (void)target;
    return bus_fault;
}
static bool target_mem32_read(target_s *target, void *destination, uint32_t address, size_t length)
{
    if (length == 2U)
    {
        const uint16_t value = target_mem32_read16(target, address);
        (void)memcpy(destination, &value, sizeof(value));
    }
    else
    {
        assert(length == 4U);
        const uint32_t value = target_mem32_read32(target, address);
        (void)memcpy(destination, &value, sizeof(value));
    }
    return target_check_error(target);
}
static void target_mem_map_free(target_s *target)
{
    (void)target;
    region_count = 0U;
    ram_bytes = 0U;
    ccm_bytes = 0U;
}
static void target_add_ram32(target_s *target, uint32_t start, uint32_t length)
{
    (void)target;
    if (start == UINT32_C(0x10000000))
    {
        ccm_bytes += length;
    }
    else
    {
        ram_bytes += length;
    }
}
static void stm32f4_add_flash(target_s *target, uint32_t start, uint32_t length, uint32_t blocksize,
                              uint8_t sector, uint8_t split)
{
    (void)target;
    assert(region_count < sizeof(regions) / sizeof(regions[0]));
    assert(length > 0U && (length % blocksize) == 0U);
    regions[region_count++] = (recorded_flash_t){start, length, blocksize, sector, split};
}

#define DEBUG_WARN(...) ((void)0)
#define TOPT_NON_HALTING_MEM_IO UINT32_C(1)
/* Exact functions/constants extracted from the same generated driver used by the firmware. */
/* Upstream's uint16_t shift promotions are outside the stricter project C policy. */
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wsign-conversion"
#include "f4_attach_under_test.inc"
#pragma GCC diagnostic pop

static void verify(uint16_t part, uint16_t capacity, bool db1m, bool dual, uint32_t ram_kib,
                   uint32_t ccm_kib)
{
    target_s target = {part, 0U};
    factory_size = capacity;
    option_value = db1m ? UINT32_C(0x40000000) : 0U;
    signature_reads = 0U;
    bus_fault = false;
    assert(stm32f4_attach(&target));
    assert(signature_reads == 1U);
    assert((target.target_options & TOPT_NON_HALTING_MEM_IO) != 0U);
    assert(ram_bytes == ram_kib * 1024U && ccm_bytes == ccm_kib * 1024U);
    const uint32_t bank_bytes = (uint32_t)capacity * (dual ? 512U : 1024U);
    uint32_t cursor = UINT32_C(0x08000000);
    for (size_t index = 0U; index < region_count; ++index)
    {
        const recorded_flash_t *region = &regions[index];
        assert(region->start == cursor);
        cursor += region->length;
        const bool bank2 = dual && (region->start >= UINT32_C(0x08000000) + bank_bytes);
        const uint32_t offset = region->start - UINT32_C(0x08000000) - (bank2 ? bank_bytes : 0U);
        const uint8_t sector = bank2 ? 16U : 0U;
        if (offset == 0U)
        {
            assert(region->blocksize == 16384U && region->sector == sector);
        }
        else if (offset == 65536U)
        {
            assert(region->blocksize == 65536U && region->sector == (uint8_t)(sector + 4U));
        }
        else
        {
            assert(offset == 131072U && region->blocksize == 131072U);
            assert(region->sector == (uint8_t)(sector + 5U));
        }
        assert(region->split == (dual ? ((capacity == 1024U) ? 8U : 12U) : 0U));
    }
    assert(cursor == UINT32_C(0x08000000) + (uint32_t)capacity * 1024U);
    assert(region_count == (dual ? 6U : ((capacity == 64U) ? 1U : ((capacity == 128U) ? 2U : 3U))));
}

int main(void);
int main(void)
{
    verify(0x458U, 64U, false, false, 32U, 0U);
    verify(0x458U, 128U, false, false, 32U, 0U);
    verify(0x423U, 128U, false, false, 64U, 0U);
    verify(0x423U, 256U, false, false, 64U, 0U);
    verify(0x433U, 384U, false, false, 96U, 0U);
    verify(0x431U, 256U, false, false, 128U, 0U);
    verify(0x431U, 512U, false, false, 128U, 0U);
    verify(0x413U, 512U, false, false, 128U, 64U);
    verify(0x413U, 1024U, false, false, 128U, 64U);
    verify(0x419U, 1024U, false, false, 192U, 64U);
    verify(0x419U, 1024U, true, true, 192U, 64U);
    verify(0x419U, 2048U, false, true, 192U, 64U);
    verify(0x434U, 1024U, false, false, 320U, 64U);
    verify(0x434U, 1024U, true, true, 320U, 64U);
    verify(0x434U, 2048U, false, true, 320U, 64U);
    verify(0x441U, 1024U, false, false, 256U, 0U);
    verify(0x463U, 1536U, false, false, 320U, 0U);
    verify(0x421U, 512U, false, false, 128U, 0U);
    const uint16_t invalid[] = {0U, 1U, 32U, 192U, 320U, 513U, 2112U, UINT16_MAX};
    for (size_t index = 0U; index < sizeof(invalid) / sizeof(invalid[0]); ++index)
    {
        target_s target = {0x431U, 0U};
        factory_size = invalid[index];
        region_count = 0U;
        assert(!stm32f4_attach(&target) && region_count == 0U);
    }
    target_s target = {0x431U, 0U};
    factory_size = 512U;
    bus_fault = true;
    assert(!stm32f4_attach(&target));
    (void)puts("PASS generated production F4 attach: 18 capacities/bank maps, sectors, RAM/CCM, "
               "invalid signatures and bus faults");
    return 0;
}
