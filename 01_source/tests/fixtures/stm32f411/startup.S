/* SPDX-License-Identifier: GPL-3.0-or-later */
/* @file startup.S -- Minimal Cortex-M3/M4 vectors for temporary acceptance firmware. */
.syntax unified
#if FIXTURE_F1
.cpu cortex-m3
#else
.cpu cortex-m4
#endif
.thumb
#ifndef FIXTURE_STACK_TOP
#define FIXTURE_STACK_TOP 0x20020000
#endif
.section .isr_vector,"a",%progbits
.word FIXTURE_STACK_TOP
.word Reset_Handler
.rept 13
.word Default_Handler
.endr
.word SysTick_Handler
.word 0x4d474331 /* Test-only handoff marker at vector base + 64 bytes. */

.section .text.Reset_Handler,"ax",%progbits
.global Reset_Handler
.type Reset_Handler,%function
.thumb_func
Reset_Handler:
    cpsid i
    b fixture_main
.size Reset_Handler, .-Reset_Handler

.section .text.Default_Handler,"ax",%progbits
.global Default_Handler
.type Default_Handler,%function
.thumb_func
Default_Handler:
    b .
.size Default_Handler, .-Default_Handler
