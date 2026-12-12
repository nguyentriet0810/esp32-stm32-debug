/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file optimization.test.js @brief Regression tests for ELF base auto-detection, DHCP cache reuse, Live Watch IPC deduplication, and Webview visibility gating. */
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const vm = require('node:vm');
const { detectElfFlashBase, parseElf } = require('../src/core/elf');
const { LanTcpTransport } = require('../src/probe/transport');
const { LiveWatchClient } = require('../src/probe/live-watch');
const { probeResetTarget } = require('../src/probe/rsp');
const { ProbeService } = require('../src/probe/probe-service');
const { renderPlotterHtml, LivePlotterPanel } = require('../src/ui/live-plotter');
const { DashboardPanel } = require('../src/ui/dashboard-view');
const { startMockProbe } = require('../tools/mock-probe');
const { validateSettings } = require('../src/core/config');
const { elfFixture } = require('./helpers');

function makeElfAt(flashBase, flashOffset = 0) {
    const start = flashBase + flashOffset;
    const buf = elfFixture(128);
    buf.writeUInt32LE(start + 0x20, 24);
    buf.writeUInt32LE(start, 60);
    buf.writeUInt32LE(start, 64);
    buf.writeUInt32LE(start, 136);
    buf.writeUInt32LE(0x20005000, 256);
    buf.writeUInt32LE(start + 0x21, 260);
    return buf;
}

test('detectElfFlashBase detects 0x08000000, 0x10040000 (WB0), 0x00000000 (nRF52), and bootloader-offset ELFs', () => {
    for (const [flashBase, flashOffset] of [[0x08000000, 0], [0x10040000, 0], [0x10040000, 0x4000], [0x00000000, 0]]) {
        const bytes = makeElfAt(flashBase, flashOffset);
        const detected = detectElfFlashBase(bytes, { flashOffset });
        assert.equal(detected, flashBase);
        const parsed = parseElf(bytes, { flashBase: detected, flashOffset });
        assert.equal(parsed.start, flashBase + flashOffset);
    }
    assert.equal(detectElfFlashBase(Buffer.from('not-an-elf')), 0x08000000);
});

test('LanTcpTransport rechecks the cached DHCP address before each new TCP session', async t => {
    const liveServer = net.createServer(socket => socket.resume());
    await new Promise(resolve => liveServer.listen(0, '127.0.0.1', resolve));
    t.after(() => liveServer.close());
    const livePort = liveServer.address().port;

    // Reserve and immediately close a dead port so the initial stale endpoint fails fast.
    const deadServer = net.createServer();
    await new Promise(resolve => deadServer.listen(0, '127.0.0.1', resolve));
    const deadPort = deadServer.address().port;
    await new Promise(resolve => deadServer.close(resolve));

    const hints = [];
    const transport = new LanTcpTransport({
        discover: async ({ targets }) => {
            hints.push(targets);
            return [{ id: 'magic-cache01', name: 'Cached Probe', host: '127.0.0.1', port: livePort, busy: false }];
        }
    });

    const staleConfig = validateSettings({ host: '127.0.0.1', port: deadPort, probeId: 'magic-cache01' });
    const first = await transport.connect(staleConfig, { timeoutMs: 2000 });
    first.destroy();
    assert.equal(hints.length, 1);

    // A valid cache avoids broadcast, never identity verification.
    const second = await transport.connect(staleConfig, { timeoutMs: 2000 });
    second.destroy();
    assert.deepEqual(hints, [['127.0.0.1'], ['127.0.0.1']]);
});

test('LiveWatchClient deduplicates onStatus events during polling and immediately reschedules on rate increase', async t => {
    const mock = await startMockProbe({ chip: 'f411', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const statuses = [];
    let updates = 0;
    const client = new LiveWatchClient({
        onStatus: (text, running) => statuses.push({ text, running }),
        onUpdate: () => { updates++; }
    });
    t.after(() => client.stop());

    client.addWatch({ name: 'tick_ms', address: 0x20000000, type: 'uint32' });
    await client.start({ host: '127.0.0.1', liveWatchPort: mock.liveWatchPort }, { rateHz: 1 });
    // Immediately bump 1 Hz -> 20 Hz; should reschedule timer and collect multiple samples well within 300 ms.
    client.setRateHz(20);
    await new Promise(resolve => setTimeout(resolve, 260));
    client.stop();

    assert(updates >= 4, `expected rapid samples after switching to 20 Hz, got ${updates}`);
    const pollingEvents = statuses.filter(s => s.text === 'Polling @ 20 Hz');
    assert.equal(pollingEvents.length, 1, 'identical polling status must not spam onStatus on every sample');
});

test('LivePlotterPanel and DashboardPanel gate postMessage by visibility and keep valid inline JS', () => {
    const html = renderPlotterHtml('testnonce123');
    const script = html.match(/<script nonce="testnonce123">([\s\S]*?)<\/script>/)?.[1];
    assert(script, 'inline plotter script must exist');
    new vm.Script(script); // Syntax check
    assert(script.includes('requestAnimationFrame'), 'plotter should coalesce draws with rAF');
    assert(script.includes('cardMap'), 'plotter should update legend cards in place');

    // Mock VS Code webview panel to verify visibility gating & auto-refresh on reveal
    const posted = [];
    let viewStateCb;
    const fakePanel = {
        visible: false,
        webview: {
            html: '',
            onDidReceiveMessage: () => {},
            postMessage: msg => posted.push(msg)
        },
        onDidChangeViewState: cb => { viewStateCb = cb; },
        onDidDispose: () => {},
        reveal: () => {},
        dispose: () => {}
    };
    const fakeVscode = {
        ViewColumn: { Active: 1, Beside: 2 },
        window: { createWebviewPanel: () => fakePanel }
    };

    const plotter = new LivePlotterPanel();
    plotter.show(fakeVscode, () => ({ running: true, points: [] }));
    plotter.postState({ running: true, points: [1] });
    assert.equal(posted.length, 0, 'hidden plotter must not send IPC messages');
    fakePanel.visible = true;
    viewStateCb();
    assert.equal(posted.length, 1, 'revealing plotter must immediately push fresh state');

    posted.length = 0;
    fakePanel.visible = false;
    const dash = new DashboardPanel();
    dash.show(fakeVscode, () => ({ status: 'Idle' }));
    dash.postState({ status: 'Busy' });
    assert.equal(posted.length, 0, 'hidden dashboard must not send IPC messages');
    fakePanel.visible = true;
    viewStateCb();
    assert.equal(posted.length, 1, 'revealing dashboard must immediately push fresh state');
});

test('LiveWatchClient persists watches safely and supports clean suspend/resume without error popups', async t => {
    const mock = await startMockProbe({ chip: 'f411', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    // 1. Export & import (including corrupt entries skipped safely)
    const src = new LiveWatchClient();
    src.addWatch({ name: 'tick_ms', address: 0x20000000, type: 'uint32' });
    src.addWatch({ name: 'temp_c', address: 0x20000008, type: 'float32' });
    const exported = src.exportWatches();
    assert.equal(exported.length, 2);

    const errors = [];
    let updates = 0;
    const restored = new LiveWatchClient({
        onError: err => errors.push(err),
        onUpdate: () => { updates++; }
    });
    t.after(() => restored.stop());
    const count = restored.importWatches([
        ...exported,
        null,
        { name: 'bad', address: 'not-an-addr', type: 'uint32' },
        { name: 'badType', address: 0x20000000, type: 'float128' }
    ]);
    assert.equal(count, 2);
    assert.deepEqual(restored.exportWatches(), exported);

    // 2. Suspend during Flash/Backup -> no error emitted -> resume reconnects & streams
    const lwConfig = { host: '127.0.0.1', liveWatchPort: mock.liveWatchPort };
    await restored.start(lwConfig, { rateHz: 20 });
    assert.equal(restored.running, true);
    assert.equal(restored.suspend('Paused (Flash ELF)'), true);
    assert.equal(restored.running, false);
    assert.equal(restored.suspended, true);
    assert.equal(restored.status, 'Paused (Flash ELF)');
    assert.equal(errors.length, 0, 'suspend must not emit disconnect error');

    const beforeResume = updates;
    assert.equal(await restored.resume(lwConfig), true);
    assert.equal(restored.running, true);
    assert.equal(restored.suspended, false);
    await new Promise(resolve => setTimeout(resolve, 120));
    assert(updates > beforeResume, 'resumed Live Watch must continue receiving samples');

    // 3. Explicit stop while suspended cancels auto-resume
    assert.equal(restored.suspend('Paused (Backup)'), true);
    restored.stop();
    assert.equal(restored.suspended, false);
    assert.equal(await restored.resume(lwConfig), false);
    assert.equal(errors.length, 0);
});

test('probeResetTarget and ProbeService.resetTarget reset MCU directly via RSP without ARM GDB', async t => {
    const mock = await startMockProbe({ chip: 'f411', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const cfg = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
    const direct = await probeResetTarget(cfg);
    assert.equal(direct.driver, 'STM32F411 M4');
    assert(direct.latencyMs >= 1);

    // Pause briefly for single-client mock socket cleanup, then verify via ProbeService without gdbPath.
    await new Promise(resolve => setTimeout(resolve, 40));
    const service = new ProbeService({ storage: process.cwd() });
    const viaService = await service.resetTarget(cfg);
    assert.equal(viaService.driver, 'STM32F411 M4');
});
