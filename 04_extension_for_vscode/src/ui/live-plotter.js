/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file live-plotter.js @brief Zero-dependency real-time Canvas oscilloscope Webview for MAGIC Live Watch. */
const crypto = require('node:crypto');

function renderPlotterHtml(nonce) {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MAGIC Live Watch Plotter</title>
<style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
        margin: 0; padding: 14px; font-family: var(--vscode-font-family, sans-serif);
        background: var(--vscode-editor-background); color: var(--vscode-foreground);
        display: flex; flex-direction: column; height: 100vh; gap: 10px;
    }
    .toolbar {
        display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
        padding: 8px 10px; border: 1px solid var(--vscode-panel-border); border-radius: 6px;
        background: var(--vscode-sideBar-background);
    }
    button, select {
        background: var(--vscode-button-background); color: var(--vscode-button-foreground);
        border: none; border-radius: 4px; padding: 5px 10px; cursor: pointer; font-size: 12px;
    }
    button.secondary, select {
        background: var(--vscode-input-background); color: var(--vscode-input-foreground);
        border: 1px solid var(--vscode-panel-border);
    }
    button:hover { opacity: 0.9; }
    .badge {
        margin-left: auto; font-size: 12px; padding: 3px 8px; border-radius: 999px;
        border: 1px solid var(--vscode-panel-border); opacity: 0.9;
    }
    .badge.live { border-color: #4ade80; color: #4ade80; }
    .canvas-wrap {
        flex: 1; min-height: 220px; position: relative;
        border: 1px solid var(--vscode-panel-border); border-radius: 6px; overflow: hidden;
        background: var(--vscode-editor-background);
    }
    canvas { width: 100%; height: 100%; display: block; }
    .empty {
        position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
        opacity: 0.65; pointer-events: none; font-size: 13px; text-align: center; padding: 20px;
    }
    .legend {
        display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px;
    }
    .ch-card {
        display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 6px;
        border: 1px solid var(--vscode-panel-border); background: var(--vscode-sideBar-background);
        cursor: pointer; user-select: none;
    }
    .ch-card.hidden { opacity: 0.45; }
    .swatch { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
    .ch-meta { flex: 1; min-width: 0; }
    .ch-name { font-weight: 600; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .ch-stats { font-size: 11px; opacity: 0.75; margin-top: 2px; }
    .ch-val { font-family: var(--vscode-editor-font-family, monospace); font-size: 14px; font-weight: 600; }
</style>
</head>
<body>
    <div class="toolbar">
        <button id="btnToggle">Start Live Watch</button>
        <button id="btnAdd" class="secondary">+ Add Variable</button>
        <button id="btnClear" class="secondary">Clear</button>
        <button id="btnCsv" class="secondary">Export CSV</button>
        <label style="font-size:12px;display:flex;align-items:center;gap:4px;">
            Window:
            <select id="selWindow">
                <option value="10000">10s</option>
                <option value="30000" selected>30s</option>
                <option value="60000">60s</option>
            </select>
        </label>
        <span id="statusBadge" class="badge">Stopped</span>
    </div>
    <div class="canvas-wrap">
        <canvas id="plot"></canvas>
        <div id="emptyHint" class="empty">Add numeric Live Watch variables and click Start Live Watch to stream real-time waveforms.</div>
    </div>
    <div id="legend" class="legend"></div>
<script nonce="${nonce}">
(function () {
    const vscode = acquireVsCodeApi();
    const canvas = document.getElementById('plot');
    const ctx = canvas.getContext('2d');
    const btnToggle = document.getElementById('btnToggle');
    const btnAdd = document.getElementById('btnAdd');
    const btnClear = document.getElementById('btnClear');
    const btnCsv = document.getElementById('btnCsv');
    const selWindow = document.getElementById('selWindow');
    const statusBadge = document.getElementById('statusBadge');
    const emptyHint = document.getElementById('emptyHint');
    const legend = document.getElementById('legend');

    const hiddenIds = new Set();
    const cardMap = new Map();
    let lastChannelKey = '';
    let rafPending = false;
    let cachedGridColor = 'rgba(128,128,128,0.25)';
    let cachedTextColor = '#ccc';
    let state = { running: false, status: 'Stopped', rateHz: 5, windowMs: 30000, channels: [], points: [] };

    function refreshThemeColors() {
        const style = getComputedStyle(document.body);
        cachedGridColor = style.getPropertyValue('--vscode-panel-border').trim() || 'rgba(128,128,128,0.25)';
        cachedTextColor = style.getPropertyValue('--vscode-foreground').trim() || '#ccc';
    }

    function scheduleDraw() {
        if (rafPending) { return; }
        rafPending = true;
        requestAnimationFrame(() => {
            rafPending = false;
            draw();
        });
    }

    btnToggle.addEventListener('click', () => vscode.postMessage({ type: state.running ? 'stop' : 'start' }));
    btnAdd.addEventListener('click', () => vscode.postMessage({ type: 'add' }));
    btnClear.addEventListener('click', () => vscode.postMessage({ type: 'clear' }));
    btnCsv.addEventListener('click', () => vscode.postMessage({ type: 'exportCsv' }));
    selWindow.addEventListener('change', () => {
        state.windowMs = Number(selWindow.value);
        vscode.postMessage({ type: 'setWindow', windowMs: state.windowMs });
        scheduleDraw();
    });

    function resize() {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        canvas.width = Math.max(1, Math.floor(rect.width * dpr));
        canvas.height = Math.max(1, Math.floor(rect.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        refreshThemeColors();
        scheduleDraw();
    }
    window.addEventListener('resize', resize);

    function renderLegend() {
        const channelKey = state.channels.map(c => c.id + ':' + c.name + ':' + c.type + ':' + c.color).join('|');
        if (channelKey !== lastChannelKey) {
            lastChannelKey = channelKey;
            legend.textContent = '';
            cardMap.clear();
            for (const ch of state.channels) {
                const card = document.createElement('div');
                card.className = 'ch-card' + (hiddenIds.has(ch.id) ? ' hidden' : '');
                card.title = 'Click to toggle waveform visibility';
                card.addEventListener('click', () => {
                    if (hiddenIds.has(ch.id)) { hiddenIds.delete(ch.id); } else { hiddenIds.add(ch.id); }
                    card.className = 'ch-card' + (hiddenIds.has(ch.id) ? ' hidden' : '');
                    scheduleDraw();
                });
                const sw = document.createElement('div');
                sw.className = 'swatch';
                sw.style.background = ch.color;
                const meta = document.createElement('div');
                meta.className = 'ch-meta';
                const name = document.createElement('div');
                name.className = 'ch-name';
                name.textContent = ch.name + ' (' + ch.type + ')';
                const stats = document.createElement('div');
                stats.className = 'ch-stats';
                meta.append(name, stats);
                const val = document.createElement('div');
                val.className = 'ch-val';
                card.append(sw, meta, val);
                legend.append(card);
                cardMap.set(ch.id, { card, stats, val });
            }
        }
        for (const ch of state.channels) {
            const refs = cardMap.get(ch.id);
            if (!refs) { continue; }
            refs.card.className = 'ch-card' + (hiddenIds.has(ch.id) ? ' hidden' : '');
            refs.stats.textContent = ch.count
                ? 'min ' + ch.min + ' · avg ' + ch.avg + ' · max ' + ch.max
                : 'waiting for samples';
            refs.val.textContent = ch.last !== undefined ? String(ch.last) : '—';
        }
    }

    function draw() {
        const rect = canvas.getBoundingClientRect();
        const W = rect.width, H = rect.height;
        ctx.clearRect(0, 0, W, H);
        const visible = state.channels.filter(c => !hiddenIds.has(c.id));
        const points = state.points || [];
        emptyHint.style.display = points.length >= 2 && visible.length ? 'none' : 'flex';
        if (points.length < 2 || !visible.length) { return; }

        const padL = 56, padR = 14, padT = 14, padB = 24;
        const plotW = Math.max(10, W - padL - padR);
        const plotH = Math.max(10, H - padT - padB);
        const tMax = points[points.length - 1].ts;
        const tMin = tMax - state.windowMs;

        let yMin = Infinity, yMax = -Infinity;
        for (const pt of points) {
            if (pt.ts < tMin) { continue; }
            for (const ch of visible) {
                const v = pt.values[ch.id];
                if (typeof v === 'number' && Number.isFinite(v)) {
                    if (v < yMin) { yMin = v; }
                    if (v > yMax) { yMax = v; }
                }
            }
        }
        if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) { return; }
        if (yMin === yMax) { yMin -= 1; yMax += 1; }
        const margin = (yMax - yMin) * 0.08;
        yMin -= margin; yMax += margin;

        ctx.strokeStyle = cachedGridColor;
        ctx.fillStyle = cachedTextColor;
        ctx.font = '11px monospace';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 4; i++) {
            const y = padT + (plotH * i) / 4;
            const val = yMax - ((yMax - yMin) * i) / 4;
            ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke();
            ctx.fillText(Math.abs(val) >= 1000 ? val.toFixed(0) : val.toFixed(2), 4, y + 4);
        }
        for (let i = 0; i <= 4; i++) {
            const x = padL + (plotW * i) / 4;
            const sec = -((state.windowMs * (4 - i)) / 4000);
            ctx.fillText(sec === 0 ? 'now' : sec.toFixed(0) + 's', x - 10, H - 6);
        }

        for (const ch of visible) {
            ctx.strokeStyle = ch.color;
            ctx.lineWidth = 2;
            ctx.beginPath();
            let started = false;
            for (const pt of points) {
                if (pt.ts < tMin) { continue; }
                const v = pt.values[ch.id];
                if (typeof v !== 'number' || !Number.isFinite(v)) { started = false; continue; }
                const x = padL + ((pt.ts - tMin) / state.windowMs) * plotW;
                const y = padT + ((yMax - v) / (yMax - yMin)) * plotH;
                if (!started) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
            }
            ctx.stroke();
        }
    }

    window.addEventListener('message', event => {
        const msg = event.data;
        if (msg?.type !== 'state') { return; }
        state = { ...state, ...msg.payload };
        btnToggle.textContent = state.running ? 'Stop Live Watch' : 'Start Live Watch';
        statusBadge.textContent = state.status + (state.totalSamples ? ' · ' + state.totalSamples + ' pts' : '');
        statusBadge.className = 'badge' + (state.running ? ' live' : '');
        renderLegend();
        scheduleDraw();
    });

    resize();
    vscode.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}

class LivePlotterPanel {
    constructor({ onAction = () => {} } = {}) {
        this.onAction = onAction;
        this.panel = undefined;
        this.windowMs = 30000;
    }

    show(vscode, getState) {
        if (this.panel) {
            this.panel.reveal();
            this.postState(getState(this.windowMs));
            return;
        }
        const nonce = crypto.randomBytes(16).toString('hex');
        this.panel = vscode.window.createWebviewPanel(
            'magicProbe.livePlotter',
            'MAGIC Live Watch Plotter',
            vscode.ViewColumn.Beside,
            { enableScripts: true, retainContextWhenHidden: true }
        );
        this.panel.webview.html = renderPlotterHtml(nonce);
        this.panel.webview.onDidReceiveMessage(message => {
            // Bound the time window in the host even when the webview sends a custom value.
            if (message?.type === 'setWindow' && Number.isInteger(message.windowMs)) {
                this.windowMs = Math.min(60000, Math.max(5000, message.windowMs));
                this.postState(getState(this.windowMs));
                return;
            }
            if (message?.type === 'ready') {
                this.postState(getState(this.windowMs));
                return;
            }
            void this.onAction(message);
        });
        this.panel.onDidChangeViewState(() => {
            if (this.panel?.visible) { this.postState(getState(this.windowMs)); }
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

module.exports = { renderPlotterHtml, LivePlotterPanel };
