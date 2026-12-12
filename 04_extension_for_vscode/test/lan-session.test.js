/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { randomUUID } = require('node:crypto');
const { startMockProbe, CHIP_PRESETS } = require('../tools/mock-probe');
const { runCompliance } = require('../tools/compliance-check');
const { LanTcpTransport } = require('../src/probe/transport');
const { acquireProbeLock } = require('../src/probe/probe-lock');
const { LiveWatchClient } = require('../src/probe/live-watch');
const { probeInspectTarget } = require('../src/probe/rsp');
const { validateSettings } = require('../src/core/config');
const { assertSameTarget } = require('../src/core/backup');
const { validateTargetImage } = require('../src/core/elf');
const { attachConfiguration, createProbeConfiguration, flashImage, runtimeConfiguration, projectGdb } = require('../src/debug/project-debug');

async function mock(t, chip = 'f411', options = {}) {
    const host = '127.0.0.1';
    const probe = await startMockProbe({ host, chip, port: 0, discoveryPort: 0, liveWatchPort: 0, ...options });
    t.after(() => probe.close());
    return validateSettings({ host, port: probe.rspPort, discoveryPort: probe.discoveryPort, liveWatchPort: probe.liveWatchPort });
}

test('a reachable wrong probe cannot satisfy a bound ID, including after cached success', async () => {
    let discovered = { id: 'magic-a', host: '127.0.0.1', port: 1234 };
    const opened = [];
    const transport = new LanTcpTransport({ discover: async () => [discovered] });
    transport.openSocket = async (host, port) => opened.push([host, port]);
    const config = { ...discovered, probeId: discovered.id };
    await transport.connect(config);
    discovered = { ...discovered, id: 'magic-b' };
    await assert.rejects(transport.connect(config), /Cannot verify probe/);
    assert.deepEqual(opened, [['127.0.0.1', 1234]]);
});

test('DHCP unicast miss falls back to broadcast and honors the advertised live channel during GDB', async () => {
    const found = { host: '127.0.0.2', id: 'magic-new', port: 3022, liveWatchPort: 3024, busy: true };
    const hints = [];
    const transport = new LanTcpTransport({ discover: async ({ targets }) => {
        hints.push(targets);
        return targets.includes('255.255.255.255') || targets.includes(found.host) ? [found] : [];
    } });
    transport.openSocket = async (host, port) => [host, port];
    for (let i = 0; i < 2; i++) {
        assert.deepEqual(await transport.connect({ host: '127.0.0.1', probeId: found.id, port: 2022 },
            { channel: 'live' }), [found.host, 3024]);
    }
    assert.equal(hints.length, 3);
    assert.deepEqual(hints.at(-1), [found.host]);
});

test('manual and ID-bound windows cannot share either the old or renewed endpoint', async () => {
    const namespace = randomUUID();
    const first = { host: '127.0.0.1', port: 2022 };
    const second = { ...first, port: 3030 };
    const lease = await acquireProbeLock({ ...first, probeId: 'magic-a' }, namespace);
    try {
        await lease.claimEndpoint(second);
        for (const config of [first, second]) {
            await assert.rejects(acquireProbeLock(config, namespace), /owned/);
        }
        await assert.rejects(acquireProbeLock({ ...first, probeId: 'magic-b' }, namespace), /owned/);
        const other = await acquireProbeLock({ ...first, probeId: 'magic-b', port: 4040 }, namespace);
        await other();
    } finally { await lease(); }
    await (await acquireProbeLock(second, namespace))();
});

test('Live Watch verifies ID on reconnect and Stop cancels the next retry', async t => {
    const config = await mock(t, 'f411', { forceBusy: true });
    const client = new LiveWatchClient();
    t.after(() => client.stop());
    client.addWatch({ address: 0x20000000 });
    await client.start({ ...config, probeId: 'magic-mock01', liveWatchPort: 1 });
    const first = client.socket;
    assert.equal(first.remotePort, config.liveWatchPort);
    first.destroy();
    for (let i = 0; i < 80 && client.socket === first; i++) { await delay(10); }
    assert.match(client.status, /Reconnecting/);
    for (let i = 0; i < 100 && !client.running; i++) { await delay(25); }
    assert.equal(client.running, true);
    assert.notEqual(client.socket, first);
    client.socket.destroy();
    await delay(50);
    client.stop();
    await delay(600);
    assert.equal(client.active, false);
    assert.equal(client.socket, undefined);
});

test('a failed first RAM read after reconnect does not grant another retry budget', () => {
    const errors = [];
    const client = new LiveWatchClient({ onError: error => errors.push(error.message) });
    client.config = { probeId: 'magic-mock01' };
    client.socket = { destroy() {} };
    client.running = true;
    client.retryCount = 3;
    client.abort = new AbortController();
    client.handleDisconnect(new Error('read failed after ping'));
    assert.equal(client.active, false);
    assert.deepEqual(errors, ['read failed after ping']);
});

test('F411 verifies erase boundaries before launching, even where block sizes change', async t => {
    const target = await probeInspectTarget(await mock(t));
    assert.deepEqual(target.eraseRegions.map(r => r.blockSize), [16384, 65536, 131072]);
    const validate = offset => validateTargetImage({ start: target.flashStart + offset,
        end: target.flashStart + offset + 128, stack: 0x20005000 }, target);
    for (const offset of [1024, 0x14000, 0x30000]) { assert.throws(() => validate(offset), /erase block/); }
    for (const offset of [0, 0x4000, 0x10000, 0x20000, 0x40000]) { validate(offset); }
    const other = { ...target, identity: { ...target.identity, flashSizeAddr: target.identity.flashSizeAddr + 2 } };
    assert.throws(() => assertSameTarget(target, other), /descriptor/);
});

test('legacy F103 signature 0 or 0xffff cannot silently expand the usable bank to 128 KiB', async t => {
    for (const sig of [0, 0xffff]) {
        const name = 'legacy-' + sig;
        CHIP_PRESETS[name] = { ...CHIP_PRESETS['f103c8-128map'], flashSigKiB: sig };
        t.after(() => { delete CHIP_PRESETS[name]; });
        const config = await mock(t, name, { magicInfo: false });
        await assert.rejects(probeInspectTarget(config), /Invalid target flash size signature/);
    }
});

test('ICD checker fails the inspect stage on invalid UID after a successful scan', async t => {
    CHIP_PRESETS.invalid = { ...CHIP_PRESETS.f103, uid: [0, 0, 0] };
    t.after(() => { delete CHIP_PRESETS.invalid; });
    const report = await runCompliance({ ...await mock(t, 'invalid'), log: () => {} });
    assert.equal(report.passed, false);
    assert(report.results.some(r => r.name.includes('Inspect') && r.status === 'FAIL' && /UID/.test(r.detail)));
});

test('one-off attach uses native project symbols without build or download for Cortex and ST', () => {
    for (const type of ['cortex-debug', 'stlinkgdbtarget', 'jlinkgdbtarget', 'stgdbtarget']) {
        const { config } = createProbeConfiguration({ type, name: 'Wired', request: 'launch', executable: 'app.elf',
            program: 'app.elf', preLaunchTask: 'Build', preBuild: 'Build ST', runToEntryPoint: 'main',
            windows: { request: 'launch', preLaunchTask: 'Build on Windows' },
            imagesAndSymbols: [{ imageFileName: 'app.elf', symbolFileName: 'symbols.elf' }] });
        const original = structuredClone(config);
        const attach = attachConfiguration(config);
        assert.deepEqual(config, original);
        assert.equal(attach.request, 'attach');
        assert.equal(attach.preLaunchTask, undefined);
        assert.equal(attach.windows.preLaunchTask, undefined);
        assert.equal(attach.preBuild, undefined);
        assert.equal(flashImage(attach), undefined);
        const runtime = runtimeConfiguration(attach, 1234, 60, 'session');
        if (type === 'cortex-debug') { assert.equal(runtime.executable, 'app.elf'); }
        else { assert.deepEqual(runtime.imagesAndSymbols, [{ symbolFileName: 'symbols.elf', symbolOffset: '' }]); }
        assert.equal(flashImage(config), 'app.elf');
    }
});

test('project toolchain wins over defaults and ST rejects malformed offsets', () => {
    const defaults = { gdbPath: 'workspace-gdb' };
    const config = { type: 'cortex-debug' };
    assert.equal(projectGdb(config, defaults), 'workspace-gdb');
    assert.equal(projectGdb({ ...config, gdbPath: 'project-gdb' }, defaults), 'project-gdb');
    assert.match(projectGdb({ ...config, armToolchainPath: 'tools', toolchainPrefix: 'arm-gcc' }, defaults), /tools.*arm-gcc-gdb/);
    assert.throws(() => flashImage({ type: 'stgdbtarget', request: 'launch',
        imagesAndSymbols: [{ imageFileName: 'app.elf', imageOffset: '16384oops' }] }, { flashOffset: 16384 }), /offset/);
});
