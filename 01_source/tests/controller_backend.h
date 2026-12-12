/* SPDX-License-Identifier: GPL-3.0-or-later */
#ifndef CONTROLLER_BACKEND_H
#define CONTROLLER_BACKEND_H
#include <stdbool.h>
#include <stdint.h>
#include <stddef.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <assert.h>
#define DEBUG_ERROR(...) ((void)0)
typedef uint32_t target_addr_t;
typedef struct target target_s;
typedef struct target_flash target_flash_s;
typedef struct target_ram
{
    uint32_t start;
    size_t length;
    struct target_ram *next;
} target_ram_s;
typedef struct
{
    uint16_t partno;
} adiv5_access_port_s;
struct target_flash
{
    target_s *t;
    uint32_t start;
    size_t length, blocksize, writesize;
    uint8_t erased;
    bool (*erase)(target_flash_s *, target_addr_t, size_t);
    bool (*write)(target_flash_s *, target_addr_t, const void *, size_t);
    target_flash_s *next;
};
struct target
{
    uint16_t part_id;
    uint32_t cpuid;
    const char *driver;
    target_ram_s *ram;
    target_flash_s *flash;
};
bool target_mem32_read(target_s *, void *, target_addr_t, size_t);
bool target_mem32_write(target_s *, target_addr_t, const void *, size_t);
void target_add_flash(target_s *, target_flash_s *);
void target_add_ram32(target_s *, uint32_t, uint32_t);
adiv5_access_port_s *cortex_ap(target_s *);
uint32_t platform_time_ms(void);
void platform_delay(uint32_t);
#endif
