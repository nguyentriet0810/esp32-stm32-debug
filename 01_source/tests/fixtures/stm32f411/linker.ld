/* SPDX-License-Identifier: GPL-3.0-or-later */
/* @file linker.ld -- Test vectors/code in flash; known counters at the start of SRAM. */
ENTRY(Reset_Handler)
fixture_flash_bytes = DEFINED(FIXTURE_FLASH_BYTES) ? FIXTURE_FLASH_BYTES : 512K;
fixture_sram_bytes = DEFINED(FIXTURE_SRAM_BYTES) ? FIXTURE_SRAM_BYTES : 128K;
MEMORY
{
    FLASH (rx) : ORIGIN = FIXTURE_FLASH_BASE, LENGTH = fixture_flash_bytes - (FIXTURE_FLASH_BASE - 0x08000000)
    RAM (rwx) : ORIGIN = 0x20000000, LENGTH = fixture_sram_bytes
}
PHDRS { flash PT_LOAD FLAGS(5); }
SECTIONS
{
    .isr_vector : { KEEP(*(.isr_vector)) } > FLASH :flash
    .text : { *(.text*) *(.rodata*) } > FLASH :flash
    .fixture (NOLOAD) : { KEEP(*(.fixture)) } > RAM :NONE
    .data : { *(.data*) } > RAM :NONE
    .bss (NOLOAD) : { *(.bss*) *(COMMON) } > RAM :NONE
    /DISCARD/ : { *(.comment) *(.ARM.exidx*) *(.ARM.extab*) }
    ASSERT(SIZEOF(.data) == 0, "Test image requires no initialized RAM data")
    ASSERT(SIZEOF(.fixture) == 512, "Fixed counter area must remain 512 bytes")
}
