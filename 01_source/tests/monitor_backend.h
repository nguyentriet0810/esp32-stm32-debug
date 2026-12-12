/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file monitor_backend.h @brief Read-only backend/transport substitutes for monitor tests. */
#ifndef MONITOR_BACKEND_H
#define MONITOR_BACKEND_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <setjmp.h>
#include "probe_target.h"
typedef struct target_ram
{
    uint32_t start;
    size_t length;
    struct target_ram *next;
} target_ram_s;
typedef struct target_flash
{
    uint32_t start;
    size_t length;
    size_t blocksize;
    size_t writesize;
    void (*erase)(void);
    void (*write)(void);
    struct target_flash *next;
} target_flash_s;
typedef struct target
{
    bool attached;
    bool flash_mode;
    uint32_t cpuid;
    uint16_t part_id;
    const char *driver;
    target_ram_s *ram;
    target_flash_s *flash;
} target_s;
typedef struct
{
    const char *cmd;
    bool (*handler)(target_s *, int, const char **);
    const char *help;
} command_s;
typedef struct
{
    const char *version;
} esp_app_desc_t;
extern const command_s platform_cmd_list[];
extern bool gdb_target_running;
extern jmp_buf monitor_exception;
#define GDB_PACKET_BUFFER_SIZE 1024U
#define GDB_OUT_PACKET_MAX_SIZE ((GDB_PACKET_BUFFER_SIZE - 1U) / 2U)
#define EXCEPTION_ALL 0
#define TRY(mask) if (setjmp(monitor_exception) == 0)
#define CATCH() else switch (1)
bool target_is_cortexm(const target_s *target);
uint32_t target_mem32_read32(target_s *target, uint32_t address);
uint16_t target_mem32_read16(target_s *target, uint32_t address);
bool target_check_error(target_s *target);
bool target_mem32_read(target_s *target, void *destination, uint32_t address, size_t length);
void gdb_out(const char *text);
void gdb_outf(const char *format, ...);
const esp_app_desc_t *esp_app_get_description(void);
void probe_debug_publish_live_watch(bool ready);
void probe_mem_ap_forget_target(void);
void probe_mem_ap_remember_target(target_s *target, uint32_t cpuid, uint32_t device_address,
                                  uint32_t device_id, uint32_t uid_address, uint8_t uid_words,
                                  const uint8_t uid[12]);
#endif
