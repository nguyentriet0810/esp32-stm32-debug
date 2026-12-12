/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file dashboard-view.js @brief Getting Started, LAN Probes overview, SWD wiring guide, and Environment Health Dashboard Webview. */
const crypto = require('node:crypto');
const { escapeHtml } = require('../core/diagnostics');

function renderDashboardHtml(nonce, initialState = {}) {
    const safeTitle = escapeHtml(initialState.title ?? 'MAGIC Debugger Dashboard');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data:;">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle}</title>
<style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
        margin: 0; padding: 18px 22px; font-family: var(--vscode-font-family, sans-serif);
        background: var(--vscode-editor-background); color: var(--vscode-foreground);
        line-height: 1.5; max-width: 1100px;
    }
    h1 { font-size: 20px; margin: 0 0 4px 0; }
    h2 { font-size: 14px; margin: 0 0 10px 0; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.85; }
    .sub { font-size: 12px; opacity: 0.75; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; margin-bottom: 14px; }
    .card {
        border: 1px solid var(--vscode-panel-border); border-radius: 8px; padding: 14px;
        background: var(--vscode-sideBar-background);
    }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    button {
        background: var(--vscode-button-background); color: var(--vscode-button-foreground);
        border: none; border-radius: 4px; padding: 6px 11px; cursor: pointer; font-size: 12px;
    }
    button.secondary {
        background: var(--vscode-input-background); color: var(--vscode-input-foreground);
        border: 1px solid var(--vscode-panel-border);
    }
    button:hover { opacity: 0.9; }
    button:disabled { opacity: 0.5; cursor: default; }
    .error { color: var(--vscode-errorForeground); overflow-wrap: anywhere; font-size: 12px; }
    .kv { display: grid; grid-template-columns: 120px 1fr; gap: 4px 10px; font-size: 12px; }
    .kv .k { opacity: 0.7; }
    .kv .v { font-family: var(--vscode-editor-font-family, monospace); word-break: break-all; }
    .row {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        padding: 8px 10px; border: 1px solid var(--vscode-panel-border); border-radius: 6px; margin-bottom: 8px;
    }
    .pill { font-size: 11px; padding: 2px 7px; border-radius: 999px; font-weight: 600; }
    .pill.ok { background: rgba(74, 222, 128, 0.16); color: #4ade80; }
    .pill.warn { background: rgba(250, 204, 21, 0.16); color: #facc15; }
    .pill.err { background: rgba(248, 113, 113, 0.16); color: #f87171; }
    .wiring { width: 100%; max-width: 460px; height: auto; display: block; margin-top: 6px; }
    ol.steps { margin: 6px 0 0 18px; padding: 0; font-size: 12px; }
    ol.steps li { margin-bottom: 6px; }
</style>
</head>
<body>
    <h1>MAGIC Wi-Fi Probe</h1>
    <div id="subtitle" class="sub">Loading workspace status...</div>

    <div class="grid">
        <div class="card">
            <h2>Active Probe &amp; Target</h2>
            <div id="probeInfo" class="kv"></div>
            <div id="error" role="alert" class="error"></div>
            <div class="actions">
                <button data-cmd="discoverProbes">Scan LAN</button>
                <button data-cmd="checkConnection" class="secondary">Check Connection</button>
                <button data-cmd="scanTarget" class="secondary">Scan SWD</button>
                <button data-cmd="inspectTarget" class="secondary">Inspect target</button>
                <button data-cmd="resetTarget" class="secondary">Reset MCU</button>
                <button data-cmd="startProjectDebug">Start Debug (F5)</button>
                <button data-cmd="attach" class="secondary">Attach without flashing</button>
                <button data-cmd="restart" class="secondary">Restart target</button>
                <button data-cmd="disconnect" class="secondary">Disconnect</button>
            </div>
        </div>
        <div class="card">
            <h2>Live Watch &amp; backups</h2>
            <div id="toolsInfo" class="kv"></div>
            <div class="actions">
                <button data-cmd="liveWatchStart">Start Live Watch</button>
                <button data-cmd="liveWatchStop">Stop Live Watch</button>
                <button data-cmd="liveWatchPlot" class="secondary">Open Live Plotter</button>
                <button data-cmd="createBackup" class="secondary">Create backup</button>
                <button data-cmd="manageBackup" class="secondary">Browse backups</button>
            </div>
        </div>

        <div class="card">
            <h2>Environment Health Check</h2>
            <div id="healthList"></div>
            <div class="actions">
                <button data-cmd="useProbe" class="secondary">Add MAGIC Profile to Project</button>
                <button data-cmd="exportDiagnostics" class="secondary">Export Diagnostics</button>
            </div>
        </div>
    </div>

    <div class="grid">
        <div class="card">
            <h2>Discovered LAN Probes</h2>
            <div id="probeList"></div>
        </div>

        <div class="card">
            <h2>SWD Wiring &amp; Router LAN Quick Start</h2>
            <svg class="wiring" viewBox="0 0 440 155" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="ESP32-S3 to STM32 SWD wiring">
                <rect x="10" y="16" width="140" height="122" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.8"/>
                <text x="80" y="38" text-anchor="middle" fill="currentColor" font-size="12" font-weight="bold">MAGIC Probe (ESP32)</text>
                <rect x="290" y="16" width="140" height="122" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.8"/>
                <text x="360" y="38" text-anchor="middle" fill="currentColor" font-size="12" font-weight="bold">STM32 Target</text>
                <line x1="150" y1="58" x2="290" y2="58" stroke="#94a3b8" stroke-width="2"/>
                <text x="220" y="53" text-anchor="middle" fill="#94a3b8" font-size="11">GND (required)</text>
                <line x1="150" y1="82" x2="290" y2="82" stroke="#38bdf8" stroke-width="2"/>
                <text x="220" y="77" text-anchor="middle" fill="#38bdf8" font-size="11">SWDIO</text>
                <line x1="150" y1="106" x2="290" y2="106" stroke="#4ade80" stroke-width="2"/>
                <text x="220" y="101" text-anchor="middle" fill="#4ade80" font-size="11">SWCLK</text>
                <line x1="150" y1="128" x2="290" y2="128" stroke="#facc15" stroke-width="1.8" stroke-dasharray="5,4"/>
                <text x="220" y="123" text-anchor="middle" fill="#facc15" font-size="11">nRST (optional, connect_rst)</text>
            </svg>
            <ol class="steps">
                <li>Connect both PC and ESP32 probe to the same LAN router (disable router AP/Client Isolation).</li>
                <li>Click <b>Scan LAN</b> to select your probe by ID (auto-recovers if DHCP changes its IP).</li>
                <li>Click <b>Add MAGIC Profile to Project</b>, then press <b>F5</b> in Run and Debug.</li>
            </ol>
        </div>
    </div>

<script nonce="${nonce}">
(function () {
    const vscode = acquireVsCodeApi();
    const subtitle = document.getElementById('subtitle');
    const probeInfo = document.getElementById('probeInfo');
    const healthList = document.getElementById('healthList');
    const probeList = document.getElementById('probeList');

    document.addEventListener('click', event => {
        const button = event.target.closest('button[data-cmd]');
        if (!button) { return; }
        vscode.postMessage({ type: 'command', command: button.dataset.cmd });
    });

    function addKv(parent, k, v) {
        const dk = document.createElement('div'); dk.className = 'k'; dk.textContent = k;
        const dv = document.createElement('div'); dv.className = 'v'; dv.textContent = v;
        parent.append(dk, dv);
    }

    function render(data) {
        subtitle.textContent = 'Extension v' + data.extensionVersion + ' · LAN · ' + (data.debugName || 'No active MAGIC session');
        document.getElementById('error').textContent = data.error || '';
        const tools = document.getElementById('toolsInfo');
        tools.textContent = '';
        const meta = data.metadata;
        addKv(tools, 'Live Watch', data.liveStatus);
        addKv(tools, 'Saved backups', String(data.backupsCount));
        addKv(tools, 'Firmware', data.firmware || 'Check connection');
        addKv(tools, 'Metadata', meta?.mode || 'Inspect target to read');
        if (meta) {
            addKv(tools, 'UID', meta.uid ? meta.uid + ' (' + (meta.uid.length * 4) + ' bits)' : 'Unavailable');
            if (meta.canFlash !== undefined) {
                addKv(tools, 'Managed flash', meta.error || (meta.canFlash ? 'Available' : 'Attach only'));
            }
            if (meta.canFlash && Number.isInteger(meta.flashStart)) {
                addKv(tools, 'Flash base', '0x' + meta.flashStart.toString(16).padStart(8, '0'));
            }
        }
        const occupied = data.busy || data.debugActive;
        for (const button of document.querySelectorAll('button[data-cmd]')) {
            const cmd = button.dataset.cmd;
            button.disabled = Boolean(occupied);
            if (['discoverProbes', 'exportDiagnostics', 'liveWatchPlot'].includes(cmd)) { button.disabled = false; }
            if (cmd === 'restart') { button.disabled = !data.debugActive || data.pending; }
            if (cmd === 'disconnect') {
                button.disabled = !data.debugActive && !data.pending;
                button.textContent = data.pending ? 'Cancel startup' : 'Disconnect';
            }
            if (cmd === 'liveWatchStart') { button.hidden = data.liveActive; button.disabled = data.busy; }
            if (cmd === 'liveWatchStop') { button.hidden = !data.liveActive; button.disabled = false; }
        }

        probeInfo.textContent = '';
        addKv(probeInfo, 'Endpoint', data.endpoint);
        addKv(probeInfo, 'Probe ID', data.probeId || 'Manual IP (unbound)');
        addKv(probeInfo, 'Status', data.status + (data.latencyMs ? ' (' + data.latencyMs + ' ms)' : ''));
        addKv(probeInfo, 'Target', data.target || 'Not scanned');
        addKv(probeInfo, 'SWD Clock', data.clockLabel);
        addKv(probeInfo, 'Connect Reset', data.connectUnderReset ? 'Enabled (nRST)' : 'Disabled');
        addKv(probeInfo, 'Flash Offset', data.flashOffsetLabel);

        healthList.textContent = '';
        for (const h of data.health || []) {
            const row = document.createElement('div'); row.className = 'row';
            const left = document.createElement('div');
            const title = document.createElement('div'); title.style.fontWeight = '600'; title.style.fontSize = '12px'; title.textContent = h.label;
            const detail = document.createElement('div'); detail.style.fontSize = '11px'; detail.style.opacity = '0.75'; detail.textContent = h.detail;
            left.append(title, detail);
            const pill = document.createElement('span');
            pill.className = 'pill ' + (h.status === 'OK' ? 'ok' : h.status === 'WARN' ? 'warn' : 'err');
            pill.textContent = h.status;
            row.append(left, pill);
            healthList.append(row);
        }

        probeList.textContent = '';
        if (!(data.discovered && data.discovered.length)) {
            const empty = document.createElement('div');
            empty.style.fontSize = '12px'; empty.style.opacity = '0.75';
            empty.textContent = 'No probes discovered yet. Click "Scan LAN" or configure an IPv4 address manually.';
            probeList.append(empty);
            return;
        }
        for (const p of data.discovered) {
            const row = document.createElement('div'); row.className = 'row';
            const left = document.createElement('div');
            const title = document.createElement('div'); title.style.fontWeight = '600'; title.style.fontSize = '12px';
            title.textContent = p.name + ' [' + p.id + ']';
            const detail = document.createElement('div'); detail.style.fontSize = '11px'; detail.style.opacity = '0.75';
            detail.textContent = p.host + ':' + p.port + (p.rssi !== undefined ? ' · ' + p.rssi + ' dBm' : '') + (p.caps && p.caps.length ? ' · ' + p.caps.join(', ') : '');
            left.append(title, detail);

            const right = document.createElement('div'); right.style.display = 'flex'; right.style.alignItems = 'center'; right.style.gap = '6px';
            const pill = document.createElement('span');
            pill.className = 'pill ' + (p.busy ? 'warn' : 'ok');
            pill.textContent = p.busy ? 'Busy' : 'Ready';
            const btn = document.createElement('button');
            btn.className = 'secondary';
            btn.disabled = Boolean(occupied);
            btn.textContent = data.probeId === p.id ? 'Selected' : 'Select';
            btn.addEventListener('click', () => vscode.postMessage({ type: 'selectProbe', probe: p }));
            right.append(pill, btn);
            row.append(left, right);
            probeList.append(row);
        }
    }

    window.addEventListener('message', event => {
        if (event.data?.type === 'state') { render(event.data.payload); }
    });
    vscode.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}

class DashboardPanel {
    constructor({ onCommand = () => {}, onSelectProbe = () => {} } = {}) {
        this.onCommand = onCommand;
        this.onSelectProbe = onSelectProbe;
        this.panel = undefined;
    }

    show(vscode, getState) {
        if (this.panel) {
            this.panel.reveal();
            this.postState(getState());
            return;
        }
        const nonce = crypto.randomBytes(16).toString('hex');
        this.panel = vscode.window.createWebviewPanel(
            'magicProbe.dashboard',
            'MAGIC Probe Dashboard',
            vscode.ViewColumn.Active,
            { enableScripts: true, retainContextWhenHidden: true }
        );
        const html = renderDashboardHtml(nonce);
        this.commands = new Set([...html.matchAll(/data-cmd="(\w+)"/g)].map(match => match[1]));
        this.panel.webview.html = html;
        this.panel.webview.onDidReceiveMessage(message => {
            // Wait for the webview listener before sending the first snapshot.
            if (message?.type === 'ready') { this.postState(getState()); return; }
            if (message?.type === 'command' && this.commands.has(message.command)) {
                void this.onCommand(message.command);
            } else if (message?.type === 'selectProbe' && message.probe) {
                void this.onSelectProbe(message.probe);
            }
        });
        this.panel.onDidChangeViewState(() => {
            if (this.panel?.visible) { this.postState(getState()); }
        });
        this.panel.onDidDispose(() => { this.panel = undefined; });
    }

    isVisible() {
        return Boolean(this.panel && this.panel.visible !== false);
    }

    postState(payload) {
        if (!this.isVisible()) { return; }
        void this.panel.webview.postMessage({ type: 'state', payload });
    }

    dispose() {
        this.panel?.dispose();
        this.panel = undefined;
    }
}

module.exports = { renderDashboardHtml, DashboardPanel };
