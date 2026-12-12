/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file main.c @brief Parameterized F1/F4 acceptance image; always restored from full backup. */
#include <stdint.h>
#ifndef FIXTURE_STACK_TOP
#define FIXTURE_STACK_TOP UINT32_C(0x20020000)
#endif
#ifndef FIXTURE_MAGIC
#define FIXTURE_MAGIC UINT32_C(0x4110cafe)
#endif

volatile uint32_t fixture_words[128] __attribute__((section(".fixture")));

void fixture_main(void) __attribute__((noreturn));
void SysTick_Handler(void);

void SysTick_Handler(void)
{
    ++fixture_words[6];
    ++fixture_words[110]; /* Fixed test uptime at 0x200001b8, in milliseconds. */
    fixture_words[116] = fixture_words[110] / 1000U;
}

void fixture_main(void)
{
#if FIXTURE_BASE == 0x08000000
    /* The base test image also supplies a minimal chain loader for the offset test. */
    const uint32_t offset_stack = *(volatile uint32_t *)UINT32_C(0x08004000);
    const uint32_t offset_reset = *(volatile uint32_t *)UINT32_C(0x08004004);
    const uint32_t marker = *(volatile uint32_t *)UINT32_C(0x08004040);
    if ((marker == UINT32_C(0x4d474331)) && (offset_stack == FIXTURE_STACK_TOP) &&
        (offset_reset >= UINT32_C(0x08004001)) && (offset_reset < UINT32_C(0x08008000)))
    {
        __asm__ volatile("msr msp, %0\nbx %1" ::"r"(offset_stack), "r"(offset_reset) : "memory");
        __builtin_unreachable();
    }
#endif
    for (uint32_t index = 0U; index < 128U; ++index)
    {
        fixture_words[index] = 0U;
    }
    fixture_words[0] = FIXTURE_MAGIC;
    /* Select the family's HSI explicitly, independent of the previous app. */
#if FIXTURE_F1
    volatile uint32_t *const rcc_cr = (volatile uint32_t *)UINT32_C(0x40021000);
    volatile uint32_t *const rcc_cfgr = (volatile uint32_t *)UINT32_C(0x40021004);
    const uint32_t tick_reload = 7999U; /* F1 HSI 8 MHz, CPU clock selected below. */
#else
    volatile uint32_t *const rcc_cr = (volatile uint32_t *)UINT32_C(0x40023800);
    volatile uint32_t *const rcc_cfgr = (volatile uint32_t *)UINT32_C(0x40023808);
    const uint32_t tick_reload = 15999U; /* F4 HSI 16 MHz. */
#endif
    *rcc_cr |= 1U;
    uint32_t budget = 2000000U;
    while (((*rcc_cr & 2U) == 0U) && (budget > 0U))
    {
        --budget;
    }
    *rcc_cfgr = 0U;
    while (((*rcc_cfgr & 12U) != 0U) && (budget > 0U))
    {
        --budget;
    }
    fixture_words[1] = (budget > 0U) ? 1U : UINT32_C(0xbad00001);
    volatile uint32_t *const icer = (volatile uint32_t *)UINT32_C(0xe000e180);
    volatile uint32_t *const icpr = (volatile uint32_t *)UINT32_C(0xe000e280);
    for (uint32_t bank = 0U; bank < 8U; ++bank)
    {
        icer[bank] = UINT32_MAX;
        icpr[bank] = UINT32_MAX;
    }
    *(volatile uint32_t *)UINT32_C(0xe000ed08) = FIXTURE_BASE;
    *(volatile uint32_t *)UINT32_C(0xe000e014) = tick_reload;
    *(volatile uint32_t *)UINT32_C(0xe000e018) = 0U;
    *(volatile uint32_t *)UINT32_C(0xe000e010) = 7U;
    __asm__ volatile("dsb\nisb\ncpsie i" ::: "memory");
    for (;;)
    {
        if (fixture_words[2] == 1U)
        {
            __asm__ volatile("wfi");
        }
        else if (fixture_words[2] == 2U)
        {
            __asm__ volatile("wfe");
        }
        else
        {
            __asm__ volatile("nop");
        }
    }
}
