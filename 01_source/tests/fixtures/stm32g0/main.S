/* SPDX-License-Identifier: GPL-3.0-or-later */
/* 32 KiB G03/4 test image. No peripherals, clock tree or board pins are changed. */
.syntax unified
.cpu cortex-m0plus
.thumb
.section .image,"ax",%progbits
.word 0x20002000
.word Reset_Handler
.rept 46
    .word Default_Handler
.endr

.global Reset_Handler
.type Reset_Handler,%function
.thumb_func
Reset_Handler:
    cpsid i
    ldr r0, =0x20000000
    ldr r1, =0x0466cafe
    str r1, [r0]
    movs r2, #0
.global Count_Loop
.type Count_Loop,%function
.thumb_func
Count_Loop:
    adds r2, #1
    str r2, [r0, #4]
    b Count_Loop
.thumb_func
Default_Handler:
    b .
.ltorg

/* Exercise every page including its last doubleword. Distinguish misplaced pages. */
.org 2048, 0xa5
.set page, 1
.rept 15
    .fill 512, 4, 0x46a50000 + page
    .set page, page + 1
.endr
