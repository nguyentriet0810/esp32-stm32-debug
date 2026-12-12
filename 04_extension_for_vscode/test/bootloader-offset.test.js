/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateSettings, parseFlashOffset } = require('../src/core/config');
const { parseElf, validateStm32Image, verifyReadback, FLASH_BASE } = require('../src/core/elf');
const workflows = require('../src/probe/workflows');
const { flashImage } = require('../src/debug/project-debug');
const { elfFixture, target } = require('./helpers');

function offsetElfFixture(offset, size = 64) {
    const base = FLASH_BASE + offset;
    const buf = elfFixture(size);
    buf.writeUInt32LE(base + 0x20, 24);
    buf.writeUInt32LE(base, 60);
    buf.writeUInt32LE(base, 64);
    buf.writeUInt32LE(base, 136);
    buf.writeUInt32LE(base + 0x21, 260);
    return buf;
}

test('parseFlashOffset validates 1 KiB alignment and bounds', () => {
    assert.equal(parseFlashOffset(undefined), 0);
    assert.equal(parseFlashOffset(''), 0);
    assert.equal(parseFlashOffset('0x0'), 0);
    assert.equal(parseFlashOffset('0x4000'), 0x4000);
    assert.equal(parseFlashOffset('0x8000'), 0x8000);
    assert.equal(parseFlashOffset(32768), 32768);
    assert.equal(validateSettings({ flashOffset: '0x8000' }).flashOffset, 0x8000);

    for (const bad of ['0x100', 512, -1024, '0x200000', 'abc', {}]) {
        assert.throws(() => parseFlashOffset(bad), /1 KiB-aligned/);
    }
});

test('parseElf, verifyReadback, and flashCommands support bootloader-offset applications safely', () => {
    const offset = 0x8000;
    const raw = offsetElfFixture(offset, 128);

    // Without configuring flashOffset, an offset image must still fail closed.
    assert.throws(() => parseElf(raw), /0x08000000/);

    const image = parseElf(raw, { flashOffset: offset });
    assert.equal(image.start, 0x08008000);
    assert.equal(image.end, 0x08008080);
    assert.equal(image.resetAddress, 0x08008020);
    assert.equal(image.flashOffset, offset);

    assert.throws(() => validateStm32Image(image, target), /blocksize/);
    validateStm32Image(image, { ...target, eraseRegions: [{ start: FLASH_BASE, end: FLASH_BASE + 65536, blockSize: 1024 }] });
    verifyReadback(image, raw.subarray(256));

    // A standalone image at 0x08000000 must fail if flashOffset=0x8000 is configured.
    assert.throws(() => parseElf(elfFixture(), { flashOffset: offset }), /0x08008000/);

    // Backup still saves full bank from 0x08000000 (including bootloader), while flash readback only dumps from 0x08008000.
    const settings = validateSettings({ flashOffset: offset });
    const backupScript = workflows.backupCommands(settings, target, '/tmp/backup.bin');
    assert(backupScript.includes('dump binary memory backup.bin 0x08000000 0x8010000'));
    const flashScript = workflows.flashCommands(settings, image, target, { elf: '/tmp/app.elf', readback: '/tmp/readback.bin' });
    assert(flashScript.includes('dump binary memory readback.bin 0x08008000 0x8008080'));
    assert(flashScript.includes('hbreak *0x8008020'));
});

test('flashImage accepts ST imageOffset only when it matches magicProbe.flashOffset', () => {
    const stConfig = {
        type: 'stgdbtarget',
        request: 'launch',
        imagesAndSymbols: [{ imageFileName: 'app.elf', imageOffset: '0x8000' }]
    };
    assert.throws(() => flashImage(stConfig), /offset/);
    assert.throws(() => flashImage(stConfig, { flashOffset: 0x4000 }), /offset/);
    assert.equal(flashImage(stConfig, { flashOffset: 0x8000 }), 'app.elf');
});
