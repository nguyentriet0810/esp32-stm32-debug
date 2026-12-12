/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const extension = require('./extension_under_test.cjs');
/** @file test_extension_f4.cjs @brief Geometry-driven F1/F4 workflows with mandatory full restore.
 * All outputs stay under folder 01. Managed restore includes blank/nonbootable images.
 * --backup-only saves/validates the original and stops before programming.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { ProbeService } = extension.require('src/probe/probe-service');
const { resolveGdb } = extension.require('src/core/config');
const { readBackup, assertSameTarget } = extension.require('src/core/backup');
const { probeInspectTarget } = extension.require('src/probe/rsp');
const workflows = extension.require('src/probe/workflows');

const root = path.resolve(__dirname, '..');
const repository = path.dirname(root);
const outputIndex = process.argv.indexOf('--output');
const output = outputIndex < 0 ? path.join(root, '.cache/system-regression/f4-acceptance') :
    path.resolve(process.argv[outputIndex + 1] || '');
assert(output.toLowerCase().startsWith((root + path.sep).toLowerCase()), 'Output must stay within 01_source');
const { verifyProbe } = require('./hil_probe.cjs');
const versionIndex = process.argv.indexOf('--expect-version');
const version = versionIndex < 0 ? (process.env.MAGIC_FIRMWARE_VERSION || '0.9.0') : process.argv[versionIndex + 1];
assert(/^\d+\.\d+\.\d+$/.test(version), 'Expected firmware version must be explicit');
process.env.MAGIC_FIRMWARE_VERSION = version;
const familyIndex = process.argv.indexOf('--family');
const family = familyIndex < 0 ? 'f4' : process.argv[familyIndex + 1];
assert(['f1', 'f4'].includes(family));
const fixtureMagic = family === 'f1' ? '0xf1a0cafe' : '0xf4a0cafe';
const statePath = path.join(output, 'state.json');
const probeId = process.env.MAGIC_PROBE_ID;
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
fs.mkdirSync(output, { recursive: true });
let state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : {};
if (state.originalManifest) {
    assert.equal(state.extension?.version, extension.version, 'Use a fresh output for a different VSIX');
    assert.equal(state.firmware, version, 'Use a fresh output for a different firmware');
    assert.equal(state.requestedFamily, family);
    assert.equal(state.probe?.id, probeId, 'Use a fresh output for a different probe');
}
state.extension = { version: extension.version, root: extension.root };
state.firmware = version;
state.requestedFamily = family;
function save() { fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n'); }
function phase(name) { state.phase = name; save(); console.log(`[PHASE] ${name}`); }
const transcript = path.join(output, 'extension-output.log');
const service = new ProbeService({ storage: path.join(output, 'extension-storage'),
    onOutput: text => fs.appendFileSync(transcript, text) });
const config = { probeId, host: process.argv[2], port: 2022, liveWatchPort: 2024,
    clockHz: 400000, targetIndex: 1, connectUnderReset: false, remoteTimeoutSeconds: 30,
    operationTimeoutSeconds: 600, gdbPath: resolveGdb() };

async function test(name, executable, args) {
    if (process.argv.includes('--resume') && state.tests?.[name] === 'PASS') {
        state.reusedTests ??= [];
        if (!state.reusedTests.includes(name)) state.reusedTests.push(name);
        save(); console.log(`[REUSE] ${name}`); return;
    }
    phase(name);
    const log = fs.createWriteStream(path.join(output, `${name}.log`));
    const child = spawn(executable, args, { cwd: repository, shell: false, windowsHide: true });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    const code = await new Promise((resolve, reject) => {
        child.once('error', reject); child.once('close', resolve);
    });
    await new Promise(resolve => log.end(resolve));
    assert.equal(code, 0, `${name} failed; see ${name}.log`);
    state.tests ??= {}; state.tests[name] = 'PASS'; save();
    console.log(`[PASS] ${name}`);
}

async function negativeGuard(plan, property, value, name) {
    const directory = path.join(output, name); fs.mkdirSync(directory, { recursive: true });
    const files = { elf: path.join(directory, 'image.elf'), readback: path.join(directory, 'readback.bin') };
    fs.writeFileSync(files.elf, plan.image.buffer);
    const target = { ...plan.target, [property]: value };
    let rejected = false;
    try {
        await service.execute(plan.config,
            endpoint => workflows.flashCommands(endpoint, plan.image, target, files),
            new AbortController().signal, directory, 'guard-');
    } catch { rejected = true; }
    const log = fs.readFileSync(path.join(directory, 'guard-output.log'), 'utf8');
    assert(rejected && log.includes('Target identity changed; operation aborted'), log);
    assert(!fs.existsSync(files.readback));
    state.tests[name] = 'PASS'; save(); console.log(`[PASS] ${name}`);
}

async function main() {
    state.probe = await verifyProbe(config, version);
    delete state.error;
    let original;
    phase('original-full-backup');
    if (!state.originalManifest) {
        const saved = await service.createBackup(config);
        state.originalManifest = saved.manifestPath;
        state.originalSha256 = saved.manifest.sha256;
        state.target = saved.target;
        save();
    }
    original = await readBackup(state.originalManifest);
    assert.equal(sha256(original.bytes), state.originalSha256);
    const current = await probeInspectTarget(config);
    assert.equal(current.source, 'magic_info');
    assert.equal(current.magicInfoMode, 'identity-v1');
    assert.equal(current.identity.schema, 1);
    assert.equal(current.identity.uidWords, 3);
    assert.equal(current.identity.uidAddr, family === 'f1' ? 0x1ffff7e8 : 0x1fff7a10);
    assert.equal(current.family, family === 'f1' ? 'STM32F1' : 'STM32F4');
    assert.equal(original.bytes.length, current.flashBytes);
    assert.equal(current.flashBytes, current.flashKiB * 1024);
    assertSameTarget(original.manifest.target, current);
    state.originalBlank = original.bytes.every(byte => byte === 255);
    state.restoreMode = 'extension-restore';
    await service.prepareRestore(config, state.originalManifest);
    const ram = current.ramRegions.find(region => region.start === 0x20000000);
    assert(ram && ram.length % 1024 === 0, 'Missing base SRAM geometry');
    const sramKiB = ram.length / 1024;
    state.geometry = { flashKiB: current.flashKiB, sramKiB, uid: current.uid,
        deviceId: current.deviceId, flashRegions: current.flashRegions };
    save();
    console.log(`[PASS] original full backup verified: ${state.originalSha256}`);
    if (process.argv.includes('--backup-only')) { phase('backup-ready-no-programming'); return; }
    state.tests ??= {};
    let modificationAttempted = false;
    try {
        const py = path.join(root, '.tooling/python-env/Scripts/python.exe');
        const tool = name => path.join(root, 'tools', name);
        const expectedVersion = ['--expect-version', version];
        await test('build-fixture', 'powershell.exe', ['-NoProfile', '-File', tool('build_f4_fixture.ps1'),
            '-Family', family, '-FixtureMagic', fixtureMagic,
            '-FlashKiB', String(current.flashKiB), '-SramKiB', String(sramKiB), '-OutputDirectory', output]);
        await test('control-sequences', process.execPath, [tool('test_extension_sequence.cjs'),
            config.host, path.join(output, 'control-sequences.json')]);
        await test('rapid-sessions', process.execPath, [path.join(root, 'tools/test_extension_reconnect.cjs'),
            config.host, path.join(output, 'rapid-sessions.json')]);
        const fixture = path.join(output, 'fixture.elf');
        const plan = await service.prepareFlash(config, fixture);
        assertSameTarget(original.manifest.target, plan.target);
        phase('identity-guards-before-erase');
        modificationAttempted = true; state.restored = false; save();
        const wrongUid = (plan.target.uid[0] === '0' ? '1' : '0') + plan.target.uid.slice(1);
        await negativeGuard(plan, 'uid', wrongUid, 'wrong-uid-guard');
        await negativeGuard(plan, 'flashSignatureKiB', current.flashKiB === 256 ? 128 : 256,
            'wrong-signature-guard');
        phase('program-fixture-backup-load-compare-readback');
        state.fixture = await service.flash(plan); save();
        await test('flash-ownership', py, [tool('test_flash_ownership.py'), config.host,
            '--backup-manifest', state.originalManifest, ...expectedVersion,
            '--family', family, '--fixture-magic', fixtureMagic,
            '--report', path.join(output, 'flash-ownership.json')]);
        await test('debug-core', py, [tool('test_stm32_debug.py'), config.host, '--family', family,
            '--sram-kib', String(sramKiB),
            '--sessions', '2', '--exercise-core', '--report', path.join(output, 'debug-core.json')]);
        await test('target-info', py, [tool('test_probe_target.py'), config.host, '--family', family,
            '--exercise-gdb', ...expectedVersion, '--report', path.join(output, 'target-info.json')]);
        await test('sleep-modes', py, [tool('test_f4_sleep.py'), config.host,
            '--fixture-magic', fixtureMagic, '--report', path.join(output, 'sleep-modes.json')]);
        await test('live-watch', py, [tool('test_live_watch.py'), config.host, '--exercise-gdb',
            ...expectedVersion,
            '--require-uptime', '--sample-seconds', '60', '--report', path.join(output, 'live-watch.json')]);
        await test('diagnostics', py, [tool('test_diagnostics.py'), config.host, '--reconnects', '100',
            ...expectedVersion,
            '--idle-timeout', '--report', path.join(output, 'diagnostics.json')]);
        await test('transport', py, [tool('test_transport_limits.py'), config.host, '--exercise-target',
            ...expectedVersion,
            '--report', path.join(output, 'transport.json')]);
        await test('extension-client', process.execPath, [tool('test_extension_live_watch.cjs'), config.host,
            path.join(output, 'extension-client.json'), '0x200001b8']);
        await test('retained-ram-map', process.execPath, [tool('test_extension_live_map.cjs'), config.host,
            path.join(output, 'retained-ram-map.json')]);
        await test('discovery-unicast', py, [tool('test_discovery.py'), config.host,
            ...expectedVersion,
            '--expect-id', config.probeId]);
        await test('discovery-broadcast', py, [tool('test_discovery.py'), '192.168.137.255',
            ...expectedVersion,
            '--expect-id', config.probeId]);
        phase('bootloader-offset-0x4000');
        const head = await service.createBackup(config);
        assertSameTarget(original.manifest.target, head.target);
        const before = (await readBackup(head.manifestPath)).bytes.subarray(0, 0x4000);
        const offsetConfig = { ...config, flashOffset: 0x4000 };
        const offsetPlan = await service.prepareFlash(offsetConfig, path.join(output, 'fixture-offset.elf'));
        assertSameTarget(original.manifest.target, offsetPlan.target);
        state.offset = await service.flash(offsetPlan); save();
        const after = await service.createBackup(config);
        assertSameTarget(original.manifest.target, after.target);
        const afterBytes = (await readBackup(after.manifestPath)).bytes;
        assert(before.equals(afterBytes.subarray(0, 0x4000)), 'Offset programming changed the bootloader');
        state.tests['offset-bootloader-preserved'] = 'PASS'; save();
        console.log('[PASS] offset flash/verify and bootloader preservation');
    } finally {
        if (modificationAttempted) {
            phase('restore-original-full-flash');
            const restorePlan = await service.prepareRestore(config, state.originalManifest);
            assertSameTarget(original.manifest.target, restorePlan.target);
            state.restore = await service.restore(restorePlan); save();
            phase('verify-original-full-flash');
            const finalBackup = await service.createBackup(config);
            const final = await readBackup(finalBackup.manifestPath);
            assertSameTarget(original.manifest.target, final.manifest.target);
            assert.equal(sha256(final.bytes), state.originalSha256, 'Full original flash differs after restore');
            assert(original.bytes.equals(final.bytes));
            state.finalBackup = finalBackup.manifestPath;
            state.restored = true; save();
            console.log(`[PASS] restored all ${original.bytes.length} original bytes: ${state.originalSha256}`);
        }
    }
    phase('acceptance-complete-original-restored');
}

main().catch(error => { state.error = error.stack; save(); console.error(error); process.exitCode = 1; });
