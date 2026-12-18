/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file blank_attach_test.c @brief Exercise the actual generated halt poll before stack unwind. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct { bool dcache_enabled, icache_enabled, stepping, on_bkpt; } cortexm_priv_s;
typedef struct
{
    const char *driver;
    uint32_t cpuid, target_options;
    bool attached;
    cortexm_priv_s *priv;
} target_s;
typedef uint64_t target_addr64_t;
typedef enum
{
    TARGET_HALT_RUNNING, TARGET_HALT_ERROR, TARGET_HALT_FAULT, TARGET_HALT_REQUEST,
    TARGET_HALT_BREAKPOINT, TARGET_HALT_WATCHPOINT, TARGET_HALT_STEPPING
} target_halt_reason_e;

#define CORTEX_CPUID_PARTNO_MASK 0xfff0U
#define CORTEX_M4 0xc240U
#define CORTEXM_ICSR 0xe000ed04U
#define CORTEXM_ICSR_VEC_ACTIVE(v) ((v) & 0x1ffU)
#define CORTEXM_ICSR_VEC_PENDING(v) (((v) >> 12U) & 0x1ffU)
#define CORTEXM_DHCSR 0xe000edf0U
#define CORTEXM_DHCSR_S_HALT (1U << 17U)
#define CORTEXM_DFSR 0xe000ed30U
#define CORTEXM_DFSR_VCATCH 8U
#define CORTEXM_DFSR_DWTTRAP 4U
#define CORTEXM_DFSR_BKPT 2U
#define CORTEXM_DFSR_HALTED 1U
#define CORTEXM_CCR 0xe000ed14U
#define CORTEXM_CCR_DCACHE_ENABLE (1U << 16U)
#define CORTEXM_CCR_ICACHE_ENABLE (1U << 17U)
#define CORTEXM_TOPT_FLAVOUR_V8M 1U
#define TRY(mask) if (1)
#define CATCH() else switch (0)
#define EXCEPTION_ERROR 1
#define EXCEPTION_TIMEOUT 2
#define target_list_free() assert(false)
#define cortexm_pc_read(t) 0U
#define target_mem32_read16(t, pc) ((uint16_t)(pc))
#define cortexm_hostio_request(t) false
#define target_halt_resume(t, s) assert(false)
#define cortexm_check_watch(t) 0U

static uint32_t icsr = 3U, vtor, vectors[4], fail, reads, unwinds;
static uint32_t dhcsr = CORTEXM_DHCSR_S_HALT, dfsr = CORTEXM_DFSR_VCATCH;
static bool target_mem32_read(target_s *t, void *dest, uint32_t address, size_t bytes)
{
    assert(!t->attached);
    ++reads;
    if (address == CORTEXM_ICSR || address == 0xe000ed08U)
    {
        assert(bytes == 4U);
        memcpy(dest, address == CORTEXM_ICSR ? &icsr : &vtor, bytes);
    }
    else
    {
        assert(address == vtor && bytes == sizeof(vectors));
        memcpy(dest, vectors, bytes);
    }
    return reads == fail; /* Failed reads can still supply plausible bytes. */
}
static uint32_t target_mem32_read32(target_s *t, uint32_t address)
{
    (void)t;
    assert(address == CORTEXM_DHCSR || address == CORTEXM_DFSR || address == CORTEXM_CCR);
    return address == CORTEXM_DHCSR ? dhcsr : (address == CORTEXM_DFSR ? dfsr : 0U);
}
static void target_mem32_write32(target_s *t, uint32_t address, uint32_t value)
{
    (void)t;
    assert(address == CORTEXM_DFSR && value == dfsr);
}
static int cortexm_fault_unwind(target_s *t)
{
    (void)t;
    ++unwinds;
    return 1;
}
#include "probe_stm32_attach.h"
#include "halt_poll.inc"

static void expect(target_s *t, target_halt_reason_e reason, uint32_t expected_reads)
{
    reads = unwinds = 0U;
    assert(cortexm_halt_poll(t, NULL) == reason);
    assert(reads == expected_reads && unwinds == (reason == TARGET_HALT_FAULT ? 1U : 0U));
}
int main(void)
{
    cortexm_priv_s priv = {.on_bkpt = true};
    target_s t = {"STM32WBxx (secure)", 0x410fc241U, 0U, false, &priv};
    memset(vectors, 0xff, sizeof(vectors));
    expect(&t, TARGET_HALT_REQUEST, 3U);
    assert(!priv.on_bkpt);
    t.driver = "STM32G47";
    vtor = 0x08000000U;
    expect(&t, TARGET_HALT_REQUEST, 3U);
    for (fail = 1U; fail <= 3U; ++fail)
        expect(&t, TARGET_HALT_ERROR, fail);
    fail = 0U;
    for (size_t i = 0U; i < 4U; ++i)
    {
        vectors[i] = 0U;
        expect(&t, TARGET_HALT_FAULT, 3U);
        vectors[i] = UINT32_MAX;
    }
    vtor = 0x20000000U;
    expect(&t, TARGET_HALT_FAULT, 2U);
    icsr = 0U;
    expect(&t, TARGET_HALT_FAULT, 1U);
    icsr = 3U;
    vtor = 0U;
    t.attached = true;
    expect(&t, TARGET_HALT_FAULT, 0U);
    t.attached = false;
    t.cpuid = 0x410fd214U;
    expect(&t, TARGET_HALT_FAULT, 0U);
    t.cpuid = 0x410fc241U;
    t.driver = "ARM Cortex-M";
    expect(&t, TARGET_HALT_FAULT, 0U);
    t.driver = "STM32WBxx (secure)";
    dfsr = CORTEXM_DFSR_HALTED;
    expect(&t, TARGET_HALT_REQUEST, 0U);
    dhcsr = 0U;
    expect(&t, TARGET_HALT_RUNNING, 0U);
    puts("PASS Cortex-M halt poll: erased boot, application faults, SWD errors and session scope");
    return 0;
}
