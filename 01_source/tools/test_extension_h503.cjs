/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** H503/C562 hardware acceptance through the immutable VSIX; always restore full Flash. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const extension = require('./extension_under_test.cjs');
const { ProbeService } = extension.require('src/probe/probe-service');
const { resolveGdb } = extension.require('src/core/config');
const { readBackup, assertSameTarget } = extension.require('src/core/backup');
const { probeInspectTarget } = extension.require('src/probe/rsp');
const { LiveWatchClient } = extension.require('src/probe/live-watch');
const workflows = extension.require('src/probe/workflows');
const root = path.resolve(__dirname, '..');
function option(name) { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; }
const output = path.resolve(option('--output') || path.join(root, '.cache/h503-acceptance'));
assert(output.toLowerCase().startsWith((root + path.sep).toLowerCase()));
const backupOnly = process.argv.includes('--backup-only');
assert(backupOnly || option('--backup-manifest'), 'Supply the verified ORIGINAL full backup manifest');
const version = option('--expect-version') || process.env.MAGIC_FIRMWARE_VERSION || '0.9.0';
const { verifyProbe } = require('./hil_probe.cjs');
process.env.MAGIC_FIRMWARE_VERSION = version;
const family = option('--family') || 'h5';
assert(['h5', 'c5'].includes(family));
const expectedFamily = family === 'c5' ? 'STM32C5' : 'STM32H5';
const expectedDevice = family === 'c5' ? 0x44e : 0x474;
const expectedFlashBytes = family === 'c5' ? 524288 : 131072;
const fixtureMagic = family === 'c5' ? 0xc562cafe : 0x5030cafe;
const config = { host: process.argv[2], port: 2022, liveWatchPort: 2024,
    probeId: process.env.MAGIC_PROBE_ID, discoveryPort: 2023,
    clockHz: 400000, targetIndex: 1, connectUnderReset: false,
    remoteTimeoutSeconds: 30, operationTimeoutSeconds: 600, gdbPath: resolveGdb() };
assert(config.host && !config.host.startsWith('--'));
fs.mkdirSync(output, { recursive: true });
const statePath = path.join(output, 'state.json');
assert(!fs.existsSync(statePath), 'Select a fresh output directory to preserve earlier evidence');
const state = { extension: extension.version, firmware: version, config,
    nrstConnected: false, requestedFamily: family, tests: {}, restored: false };
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function save() { fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n'); }
function phase(name) { state.phase = name; save(); console.log(`[PHASE] ${name}`); }
const service = new ProbeService({ storage: path.join(output, 'acceptance-storage'),
    onOutput: text => fs.appendFileSync(path.join(output, 'acceptance-output.log'), text) });

async function run(name, executable, args, timeout = 180000) {
    phase(name);
    const log = fs.createWriteStream(path.join(output, `${name}.log`));
    const child = spawn(executable, args, { cwd: root, shell: false, windowsHide: true });
    child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
    const timer = setTimeout(() => child.kill(), timeout);
    let code;
    try { code = await new Promise((resolve, reject) => {
        child.once('error', reject); child.once('close', resolve);
    }); } finally { clearTimeout(timer); await new Promise(resolve => log.end(resolve)); }
    assert.equal(code, 0, `${name} failed; see ${name}.log`);
    state.tests[name] = 'PASS'; save(); console.log(`[PASS] ${name}`);
}

async function negativeGuard(plan, property, value, name) {
    phase(name);
    const directory = path.join(output, name); fs.mkdirSync(directory, { recursive: true });
    const files = { elf: path.join(directory, 'image.elf'), readback: path.join(directory, 'readback.bin') };
    fs.writeFileSync(files.elf, plan.image.buffer);
    let rejected = false;
    try {
        await service.execute(plan.config, endpoint => workflows.flashCommands(endpoint, plan.image,
            { ...plan.target, [property]: value }, files), new AbortController().signal, directory, 'guard-');
    } catch { rejected = true; }
    const log = fs.readFileSync(path.join(directory, 'guard-output.log'), 'utf8');
    assert(rejected && log.includes('Target identity changed; operation aborted'), log);
    assert(!fs.existsSync(files.readback));
    state.tests[name] = 'PASS'; save(); console.log(`[PASS] ${name}`);
}

async function packagedLive() {
    phase('packaged-live-watch');
    const samples = [], errors = [];
    const client = new LiveWatchClient({ onError: error => errors.push(error.message),
        onUpdate: watches => { if (watches.every(item => item.rawHex))
            samples.push({ time: Date.now(), values: watches.map(item => item.value) }); } });
    for (const [name, address] of [['magic', 0x20000000], ['counter', 0x20000004],
        ['ticks', 0x20000018], ['CPUID', 0xe000ed00], ['DHCSR', 0xe000edf0]])
        client.addWatch({ name, address, type: 'uint32' });
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    try {
        await client.start(config, { rateHz: 20 });
        await wait(3000);
        if (extension.version === '0.9.0') {
            assert(samples.length >= 20 && client.socket);
            const previous = client.socket;
            const count = samples.length;
            const start = Date.now();
            previous.destroy();
            while (samples.length < count + 5 && Date.now() - start < 10000) await wait(50);
            assert(client.socket && client.socket !== previous && samples.length >= count + 5);
            assert.equal(client.socket.remotePort, state.probe.liveWatchPort);
            assert.notEqual(samples[count - 1].values[1], samples.at(-1).values[1]);
            state.liveReconnect = { before: count, firstNewSampleMs: samples[count].time - start };
            state.tests['packaged-live-reconnect'] = 'PASS';
        }
    }
    finally { client.stop(); }
    assert.deepEqual(errors, []);
    assert(samples.length >= 20, `Only ${samples.length} packaged client samples`);
    assert(samples.every(sample => Number(sample.values[0]) === fixtureMagic));
    assert(samples.every(sample => Number(sample.values[3]) === state.target.cpuid));
    assert(samples.every(sample => !(Number(sample.values[4]) & (1 << 17))));
    assert.notEqual(samples.at(-1).values[1], samples[0].values[1]);
    assert.notEqual(samples.at(-1).values[2], samples[0].values[2]);
    fs.writeFileSync(path.join(output, 'packaged-live-watch.json'), JSON.stringify({ samples, errors, passed: true }, null, 2));
    state.tests['packaged-live-watch'] = 'PASS'; save(); console.log('[PASS] packaged-live-watch');
}

async function main() {
    state.probe = await verifyProbe(config, version);
    phase('verify-original-before-programming');
    const current = await probeInspectTarget(config);
    assert.equal(current.firmware, version);
    assert.equal(current.family, expectedFamily);
    assert.equal(current.deviceId & 0xfff, expectedDevice);
    assert.equal(current.flashBytes, expectedFlashBytes);
    assert(current.canFlash && current.mapValid && current.uid && current.magicInfoMode === 'identity-v1');
    if (option('--expect-uid')) assert.equal(current.uid, option('--expect-uid'));
    if (extension.version === '0.9.0') {
        const regions = current.eraseRegions;
        assert(regions?.length && regions.every(r => r.blockSize === 8192));
        assert.equal(regions.reduce((sum, r) => sum + r.length, 0), expectedFlashBytes);
    }
    const manifestPath = backupOnly ? (await service.createBackup(config)).manifestPath :
        path.resolve(option('--backup-manifest'));
    state.originalManifest = manifestPath;
    const original = await readBackup(manifestPath);
    assertSameTarget(original.manifest.target, current);
    assert.equal(original.bytes.length, current.flashBytes);
    assert.equal(sha256(original.bytes), original.manifest.sha256);
    state.originalSha256 = original.manifest.sha256; state.target = current; save();
    const recovery = await service.prepareRestore(config, manifestPath);
    assertSameTarget(original.manifest.target, recovery.target);
    if (backupOnly) {
        phase('backup-verified');
        console.log(JSON.stringify({ manifestPath, bytes: original.bytes.length, sha256: state.originalSha256 }));
        return;
    }
    const ram = current.ramRegions.find(region => region.start === 0x20000000);
    assert(ram && ram.length === (family === 'c5' ? 131072 : 32768));
    state.geometry = { flashBytes: current.flashBytes, ramBytes: ram.length,
        bankBytes: current.flashBytes / 2, sectorBytes: 8192, fixtureMagic }; save();
    const fixtureRoot = path.join(root, 'tests/fixtures/stm32h503');
    const fixture = path.join(output, 'fixture.elf');
    await run('build-fixture', path.join(path.dirname(config.gdbPath), 'arm-none-eabi-gcc.exe'),
        ['-mcpu=cortex-m33', '-mthumb', '-mfloat-abi=soft', '-std=gnu17', '-Os', '-g3',
            `-DFIXTURE_MAGIC=0x${fixtureMagic.toString(16)}`,
            `-DFIXTURE_STACK_TOP=0x${(ram.start + ram.length).toString(16)}`,
            `-Wl,--defsym=FIXTURE_FLASH_BYTES=${current.flashBytes}`,
            `-Wl,--defsym=FIXTURE_SRAM_BYTES=${ram.length}`,
            '-Wall', '-Wextra', '-Werror', '-ffreestanding', '-fno-builtin', '-fdata-sections',
            '-ffunction-sections', '-nostdlib', '-Wl,--gc-sections', '-T', path.join(fixtureRoot, 'linker.ld'),
            path.join(fixtureRoot, 'startup.S'), path.join(fixtureRoot, 'main.c'), '-o', fixture]);
    const plan = await service.prepareFlash(config, fixture);
    assertSameTarget(original.manifest.target, plan.target);
    await verifyProbe(config, version);
    let attempted = false;
    try {
        attempted = true;
        await negativeGuard(plan, 'uid', (current.uid[0] === '0' ? '1' : '0') + current.uid.slice(1), 'wrong-uid-guard');
        await negativeGuard(plan, 'flashSignatureKiB', 256, 'wrong-signature-guard');
        phase('program-both-banks-compare-readback');
        state.fixture = await service.flash(plan); state.tests['program-both-banks'] = 'PASS'; save();
        const py = path.join(root, '.tooling/python-env/Scripts/python.exe');
        const tool = name => path.join(root, 'tools', name);
        const report = name => path.join(output, `${name}.json`);
        const coreTest = family === 'c5' ? 'c5-core-banks-sleep' : 'h503-core-banks-sleep';
        await verifyProbe(config, version);
        await run(coreTest, py, [tool('test_h503.py'), config.host,
            '--family', family, '--backup-manifest', manifestPath, '--report', report(coreTest)]);
        await run('live-watch-concurrent', py, [tool('test_live_watch.py'), config.host,
            '--exercise-gdb', '--expect-version', version, '--sample-seconds', '60',
            '--report', report('live-watch-concurrent')]);
        await run('retained-ram-map', process.execPath, [tool('test_extension_live_map.cjs'), config.host, report('retained-ram-map')]);
        await packagedLive();
        state.compliance = await require('./probe_contract.cjs').runCompliance(config);
        assert(state.compliance.passed);
        state.tests['compliance'] = 'PASS'; save();
        await run('rapid-sessions', process.execPath, [tool('test_extension_reconnect.cjs'), config.host, report('rapid-sessions')]);
        await run('control-sequences', process.execPath, [tool('test_extension_sequence.cjs'), config.host, report('control-sequences')]);
        await run('diagnostics-reconnect', py, [tool('test_diagnostics.py'), config.host,
            '--reconnects', '100', '--idle-timeout', '--expect-version', version, '--report', report('diagnostics-reconnect')]);
        await run('transport-budgets', py, [tool('test_transport_limits.py'), config.host,
            '--exercise-target', '--expect-version', version, '--report', report('transport-budgets')]);
        await run('discovery', py, [tool('test_discovery.py'), config.host, '--expect-version', version, '--expect-id', config.probeId]);
    } catch (error) { state.error = error.stack; save(); throw error; }
    finally {
        if (attempted) {
            phase('restore-original-full-flash');
            try {
                const restorePlan = await service.prepareRestore(config, manifestPath);
                assertSameTarget(original.manifest.target, restorePlan.target);
                state.restore = await service.restore(restorePlan); save();
                phase('independent-final-backup');
                const finalBackup = await service.createBackup(config);
                const final = await readBackup(finalBackup.manifestPath);
                assertSameTarget(original.manifest.target, final.manifest.target);
                assert.equal(sha256(final.bytes), state.originalSha256);
                assert.deepEqual(final.bytes, original.bytes);
                state.finalManifest = finalBackup.manifestPath;
                state.finalSha256 = final.manifest.sha256;
                state.restored = true; save();
                console.log(`[PASS] restored all ${original.bytes.length} original Flash bytes: ${state.finalSha256}`);
            } catch (error) { state.restoreError = error.stack; save(); throw error; }
        }
    }
    phase('acceptance-complete-original-restored');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
