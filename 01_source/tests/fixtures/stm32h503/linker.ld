/* SPDX-License-Identifier: GPL-3.0-or-later */
ENTRY(Reset_Handler)
fixture_flash_bytes = DEFINED(FIXTURE_FLASH_BYTES) ? FIXTURE_FLASH_BYTES : 128K;
fixture_sram_bytes = DEFINED(FIXTURE_SRAM_BYTES) ? FIXTURE_SRAM_BYTES : 32K;
MEMORY {
    FLASH (rx) : ORIGIN = 0x08000000, LENGTH = fixture_flash_bytes
    RAM (rwx) : ORIGIN = 0x20000000, LENGTH = fixture_sram_bytes
}
PHDRS { flash PT_LOAD FLAGS(5); }
SECTIONS {
    /* One actual loadable section: GDB load must also write/verify the gaps. */
    .image : {
        FILL(0xffffffff)
        KEEP(*(.isr_vector))
        *(.text*) *(.rodata*)
        . = fixture_flash_bytes / 2 - 0x2000;
        KEEP(*(.bank1_tail))
        . = fixture_flash_bytes / 2;
        KEEP(*(.bank2_head))
        . = fixture_flash_bytes - 0x100;
        KEEP(*(.bank2_tail))
    } > FLASH :flash
    .fixture (NOLOAD) : { KEEP(*(.fixture)) } > RAM :NONE
    .data : { *(.data*) } > RAM :NONE
    .bss (NOLOAD) : { *(.bss*) *(COMMON) } > RAM :NONE
    /DISCARD/ : { *(.comment) *(.ARM.exidx*) *(.ARM.extab*) }
    ASSERT(SIZEOF(.data) == 0, "Fixture must not need initialized data")
    ASSERT(SIZEOF(.fixture) == 512, "Known counters must remain 512 bytes")
}
