/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file test_extension_g0.cjs @brief Blank-only G03/4 HIL with bounded page erase in finally. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const ext = require('./extension_under_test.cjs');
const { verifyProbe } = require('./hil_probe.cjs');
const { ProbeService } = ext.require('src/probe/probe-service');
const { LiveWatchClient } = ext.require('src/probe/live-watch');
const { readBackup, assertSameTarget } = ext.require('src/core/backup');
const { resolveGdb } = ext.require('src/core/config');
const wf = ext.require('src/probe/workflows');

const [host, uid, manifest, folder, mode] = process.argv.slice(2);
assert(host && /^[a-f0-9]{24}$/.test(uid) && manifest && folder && mode === '--test-blank',
    'Expected IP, UID, original blank backup.json, fresh output directory and --test-blank');
const root = path.resolve(__dirname, '..');
const dir = path.resolve(folder);
assert(dir.startsWith(root + path.sep) && !fs.existsSync(dir), 'Use a fresh folder in 01_source');
assert.equal(ext.version, '0.9.0');
const config = {host, probeId: process.env.MAGIC_PROBE_ID, port: 2022, discoveryPort: 2023,
    liveWatchPort: 2024, clockHz: 100000, targetIndex: 1, connectUnderReset: false,
    remoteTimeoutSeconds: 20, operationTimeoutSeconds: 120, gdbPath: resolveGdb()};
const base = 0x08000000, size = 32768;
const blank = Buffer.alloc(size, 255);
const sha = data => createHash('sha256').update(data).digest('hex');
const file = name => path.join(dir, name);
fs.mkdirSync(dir, {recursive: true});
const state = {config, extension: ext.version, manifest: path.resolve(manifest),
    phase: 'setup', blankVerified: false};
const service = new ProbeService({storage: file('storage'),
    onOutput: text => fs.appendFileSync(file('service.log'), text)});
function phase(name) {
    state.phase = name;
    fs.writeFileSync(file('state.json'), JSON.stringify(state, null, 2) + '\n');
    console.log(name);
}
function check(t) {
    assert.equal(t.firmware, '0.9.0');
    assert.equal(t.family, 'STM32G0');
    assert.equal(t.deviceId & 0xfff, 0x466);
    assert.equal(t.uid, uid);
    assert.equal(t.flashStart, base);
    assert.equal(t.flashBytes, size);
    assert.equal(t.flashSignatureKiB, 32);
    assert(t.mapValid && t.canFlash && t.magicInfoMode === 'identity-v1');
    assert(t.ramRegions.some(r => r.start === 0x20000000 && r.length >= 8192));
    assert(t.eraseRegions.some(r => r.start === base && r.blockSize === 2048 && r.length >= size));
    assertSameTarget(state.originalTarget, t);
}
async function checkBlank(label) {
    const result = await service.createBackup(config);
    check(result.target);
    const data = await readBackup(result.manifestPath);
    state[label] = {manifest: result.manifestPath, bytes: data.bytes.length, sha256: sha(data.bytes)};
    assert(data.bytes.equals(blank), 'Main Flash differs from the original blank image');
}
function build() {
    const tools = path.dirname(config.gdbPath);
    const fixture = path.join(root, 'tests/fixtures/stm32g0');
    const run = (tool, args) => execFileSync(path.join(tools, 'arm-none-eabi-' + tool + '.exe'),
        args, {cwd: dir, windowsHide: true});
    run('gcc', ['-mcpu=cortex-m0plus', '-mthumb', '-g3', '-ffreestanding', '-nostdlib',
        '-T', path.join(fixture, 'linker.ld'), path.join(fixture, 'main.S'), '-o', 'fixture.elf']);
    run('objcopy', ['-O', 'binary', 'fixture.elf', 'fixture.bin']);
    const bytes = fs.readFileSync(file('fixture.bin'));
    assert.equal(bytes.length, size);
    assert.equal(bytes.readUInt32LE(0), 0x20002000);
    assert.equal(bytes.readUInt32LE(4), base + 0xc1);
    for (let page = 1; page < 16; ++page) {
        assert.equal(bytes.readUInt32LE((page + 1) * 2048 - 4), 0x46a50000 + page);
    }
    state.fixtureSha256 = sha(bytes);
    return bytes;
}
async function session(t, prefix, commands, elf) {
    await verifyProbe(config, '0.9.0');
    check(t);
    const result = await service.execute(config, ep => [...wf.connectCommands(ep, elf),
        'monitor swd_scan', 'attach 1', ...wf.metadataCommand(t), ...wf.targetGuards(t),
        ...commands, 'detach', 'echo G0_DETACHED\\n', 'quit'].join('\n') + '\n',
        new AbortController().signal, dir, prefix);
    assert(result.output.includes('G0_DETACHED'));
    return result.output;
}
async function observe() {
    const samples = [];
    let done, timer;
    const finished = new Promise(resolve => { done = resolve; });
    const client = new LiveWatchClient({onError: error => done(error), onUpdate: items => {
        if (items.length !== 3 || !items.every(i => i.rawHex)) return;
        samples.push(items.map(i => Number(i.value)));
        if (samples.length === 30) { client.stop(); done(); }
    }});
    for (const [name, address] of [['magic', 0x20000000], ['count', 0x20000004], ['DHCSR', 0xe000edf0]])
        client.addWatch({name, address, type: 'uint32'});
    try {
        timer = setTimeout(() => done(new Error('Live Watch timeout')), 10000);
        await client.start(config, {rateHz: 10});
        const error = await finished;
        if (error) throw error;
    } finally {
        clearTimeout(timer);
        client.stop();
        state.samples = samples;
    }
    assert.equal(samples.length, 30);
    assert(samples.every(([magic, , status]) => magic === 0x0466cafe && !(status & 0x20000)));
    assert(new Set(samples.map(s => s[1])).size > 1);
}
async function main() {
    const original = await readBackup(state.manifest);
    assert(original.bytes.equals(blank) && original.manifest.sha256 === sha(blank));
    state.originalTarget = original.manifest.target;
    assert.equal(state.originalTarget.uid, uid);
    const expected = build();
    state.probe = await verifyProbe(config, '0.9.0');
    phase('preflight');
    await checkBlank('before');
    const plan = await service.prepareFlash(config, file('fixture.elf'));
    check(plan.target);
    state.target = plan.target;
    assert.equal(plan.image.start, base);
    assert.equal(plan.image.end, base + size);
    assert.equal(plan.image.loadBytes, size);
    assert.equal(plan.image.resetAddress, base + 0xc0);
    phase('program');
    try {
        const result = await service.flash(plan);
        const readback = fs.readFileSync(path.join(result.directory, 'readback.bin'));
        assert(readback.equals(expected));
        state.readbackSha256 = sha(readback);
        state.programLog = path.join(result.directory, 'program-output.log');
        phase('debug');
        const output = await session(plan.target, 'debug-', [
            'thbreak *0x080000ca', 'continue', 'printf "G0_BREAK=%x\\n", $pc',
            'stepi', 'printf "G0_STEP=%x\\n", $pc', 'info registers pc sp r2',
            'x/2wx 0x20000000', 'delete breakpoints'
        ], plan.elfPath);
        assert(output.includes('G0_BREAK=80000ca') && output.includes('G0_STEP=80000cc'));
        state.debug = true;
        phase('live-watch');
        await observe();
        state.live = true;
    } catch (error) {
        state.testError = error.stack;
        throw error;
    } finally {
        // A rejected pre-load or broken link is not proof that we wrote this target.
        if (!state.readbackSha256) {
            phase('inspect-interrupted-load');
            const partial = await service.createBackup(config);
            check(partial.target);
            state.interruptedManifest = partial.manifestPath;
            const {bytes} = await readBackup(partial.manifestPath);
            assert(bytes.length === size && bytes.every((b, i) => b === 255 || b === expected[i]),
                'Unexpected data after failed load. Automatic erase refused.');
            if (bytes.equals(blank)) {
                state.blankVerified = true;
                phase('already-blank');
                throw new Error('Load failed, target still blank. See testError.');
            }
        }
        // Re-identify before cleanup and guard the erase in-session.
        phase('clear-fixture');
        const current = await service.inspectInternal(config, new AbortController().signal);
        check(current);
        await session(current, 'blank-', ['monitor erase_range 0x08000000 0x8000',
            'maintenance packet vFlashDone']);
        phase('read-all-pages');
        await checkBlank('after');
        state.blankVerified = true;
        phase('blank-verified');
    }
    phase('passed');
}
main().catch(error => {
    state.error = error.stack;
    phase('failed-at-' + state.phase);
    console.error(error);
    process.exitCode = 1;
});
