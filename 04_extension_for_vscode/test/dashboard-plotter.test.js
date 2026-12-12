/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { PlotterBuffer, escapeCsvCell } = require('../src/core/plotter-data');
const { escapeHtml, buildDiagnosticsReport, formatDiagnosticsMarkdown } = require('../src/core/diagnostics');
const { renderPlotterHtml } = require('../src/ui/live-plotter');
const { renderDashboardHtml } = require('../src/ui/dashboard-view');

test('PlotterBuffer tracks sliding window stats, caps ring buffer, and exports safe RFC-4180 CSV', () => {
    const buf = new PlotterBuffer({ maxPoints: 3 });
    const watches = [
        { id: 'w1', name: 'temp_c', type: 'float32', address: 0x20000008, value: '25.5' },
        { id: 'w2', name: '=CMD()', type: 'hex', address: 0x20000000, value: '0x00000010' }
    ];
    buf.record(watches, 1000);
    buf.record([{ ...watches[0], value: '27.5' }, { ...watches[1], value: '0x00000020' }], 2000);
    buf.record([{ ...watches[0], value: '26.5' }, { ...watches[1], value: '0x00000030' }], 3000);
    buf.record([{ ...watches[0], value: '28.5' }, { ...watches[1], value: '0x00000040' }], 4000);

    assert.equal(buf.samples.length, 3, 'ring buffer must cap at maxPoints');
    const snap = buf.snapshot(2500);
    assert.equal(snap.points.length, 3);
    const ch1 = snap.channels.find(c => c.id === 'w1');
    assert.equal(ch1.min, 26.5);
    assert.equal(ch1.max, 28.5);
    assert.equal(ch1.avg, 27.5);
    assert.equal(buf.snapshot(500).channels[0].count, 1);
    assert.equal(ch1.last, 28.5);

    const csv = buf.toCsv();
    assert(csv.includes("'=CMD() (hex)"), 'must neutralize spreadsheet formula injection in headers');
    assert(csv.includes(',0,27.5,32'));
    assert(csv.includes(',2000,28.5,64'));
    assert.equal(escapeCsvCell('-42.5'), '-42.5', 'negative numbers must remain unquoted');

    buf.markGap(4500);
    assert.equal(buf.snapshot().channels[0].last, undefined);
    assert.deepEqual(buf.snapshot().points.at(-1).values, {});
    buf.syncChannels([{ ...watches[0], type: 'uint32' }]);
    assert.equal(buf.snapshot().channels[0].count, 0, 'changing type must not relabel old values');
    buf.clear();
    assert.equal(buf.samples.length, 0);
});

test('diagnostics builder sanitizes output length and formats Markdown report', () => {
    assert.equal(escapeHtml('<script>"&\'</script>'), '&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;');
    const report = buildDiagnosticsReport({
        extensionVersion: '0.6.0',
        vscodeVersion: '1.148.0',
        trusted: true,
        settings: { host: '192.168.1.45', port: 2022, probeId: 'magic-s301', flashOffset: 0x8000, clockHz: 1000000 },
        health: [{ id: 'trust', label: 'Workspace Trust', status: 'OK', detail: 'Trusted' }],
        discovered: [{ id: 'magic-s301', name: 'Bench S3', host: '192.168.1.45', port: 2022, busy: false, rssi: -50, caps: ['swd', 'live-watch'] }],
        backupsCount: 3,
        recentOutput: 'x'.repeat(12000)
    });
    assert.equal(report.recentOutput.length, 8192);
    assert.equal(report.settings.flashOffset, '0x8000');

    const md = formatDiagnosticsMarkdown(report);
    assert(md.includes('# MAGIC Probe Diagnostics Report'));
    assert(md.includes('Bench S3'));
    assert(md.includes('0x8000'));
});

test('Webview HTML builders enforce CSP nonce, escape HTML, and contain valid inline JS syntax', () => {
    const nonce = '0123456789abcdef0123456789abcdef';
    const plotterHtml = renderPlotterHtml(nonce);
    assert(plotterHtml.includes(`script-src 'nonce-${nonce}'`));
    assert(plotterHtml.includes(`<script nonce="${nonce}">`));

    const dashHtml = renderDashboardHtml(nonce, { title: '<img src=x onerror=alert(1)>' });
    assert(dashHtml.includes(`script-src 'nonce-${nonce}'`));
    assert(!dashHtml.includes('<img src=x'));
    assert(dashHtml.includes('&lt;img src=x'));

    for (const [label, html] of [['plotter', plotterHtml], ['dashboard', dashHtml]]) {
        const match = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html);
        assert(match, `${label} must include an inline script block`);
        assert.doesNotThrow(() => new Function(match[1]), `${label} inline script must parse cleanly`);
    }
});
