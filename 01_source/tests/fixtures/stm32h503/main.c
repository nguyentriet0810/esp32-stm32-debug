/* SPDX-License-Identifier: GPL-3.0-or-later */
/* Temporary H5/C5 acceptance image. The harness restores the complete original. */
#include <stdint.h>
#ifndef FIXTURE_MAGIC
#define FIXTURE_MAGIC UINT32_C(0x5030cafe)
#endif

volatile uint32_t fixture_words[128] __attribute__((section(".fixture")));

void SysTick_Handler(void)
{
    ++fixture_words[6];
    ++fixture_words[110];
}

void fixture_main(void) __attribute__((noreturn));
void fixture_main(void)
{
    *(volatile uint32_t *)UINT32_C(0xe000e010) = 0U;
    for (uint32_t bank = 0U; bank < 8U; ++bank) {
        ((volatile uint32_t *)UINT32_C(0xe000e180))[bank] = UINT32_MAX;
        ((volatile uint32_t *)UINT32_C(0xe000e280))[bank] = UINT32_MAX;
    }
    for (uint32_t index = 0U; index < 128U; ++index)
        fixture_words[index] = 0U;
    fixture_words[0] = FIXTURE_MAGIC;
    *(volatile uint32_t *)UINT32_C(0xe000ed08) = UINT32_C(0x08000000);
    /* Ticks are observations, not calibrated milliseconds. No RCC is modified. */
    *(volatile uint32_t *)UINT32_C(0xe000e014) = 63999U;
    *(volatile uint32_t *)UINT32_C(0xe000e018) = 0U;
    *(volatile uint32_t *)UINT32_C(0xe000e010) = 7U;
    __asm__ volatile("dsb\nisb\ncpsie i" ::: "memory");
    for (;;) {
        ++fixture_words[1];
        if (fixture_words[2] == 1U)
            __asm__ volatile("wfi");
        else if (fixture_words[2] == 2U)
            __asm__ volatile("wfe");
        else
            __asm__ volatile("nop");
    }
}
