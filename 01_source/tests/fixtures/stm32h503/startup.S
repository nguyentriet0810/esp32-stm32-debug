/* SPDX-License-Identifier: GPL-3.0-or-later */
.syntax unified
.cpu cortex-m33
.thumb
#ifndef FIXTURE_STACK_TOP
#define FIXTURE_STACK_TOP 0x20008000
#endif
.section .isr_vector,"a",%progbits
.word FIXTURE_STACK_TOP
.word Reset_Handler
.rept 13
.word Default_Handler
.endr
.word SysTick_Handler
.word 0x4d474331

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

.section .bank1_tail,"a",%progbits
.space 256, 0xa5
.section .bank2_head,"a",%progbits
.space 256, 0x5a
.section .bank2_tail,"a",%progbits
.space 256, 0x3c
