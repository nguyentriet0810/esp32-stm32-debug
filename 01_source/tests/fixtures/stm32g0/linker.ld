/* SPDX-License-Identifier: GPL-3.0-or-later */
ENTRY(Reset_Handler)
MEMORY { FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 32K }
PHDRS { app PT_LOAD FLAGS(5); }
SECTIONS {
    .image : { KEEP(*(.image)) } > FLASH :app
    ASSERT(SIZEOF(.image) == LENGTH(FLASH), "Each of the 16 pages must be covered")
}
