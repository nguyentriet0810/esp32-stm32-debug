/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file controller.js @brief Coordinate VS Code UI, probe services, LAN discovery, backup store, Live Watch, gateways, and debug sessions. */
const vscode = require('vscode');
const path = require('node:path');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const { ProbeControls } = require('./ui/probe-controls');
const { LiveWatchView } = require('./ui/live-watch-view');
const { LivePlotterPanel } = require('./ui/live-plotter');
const { DashboardPanel } = require('./ui/dashboard-view');
const { validateSettings, resolveFile, requireFile, resolveGdb, formatClockHz } = require('./core/config');
const { detectElfFlashBase, parseElf } = require('./core/elf');
const { resolveTargetProfile } = require('./core/targets');
const { readBackup } = require('./core/backup');
const { listBackups, deleteBackup, pruneBackups } = require('./core/backup-store');
const { PlotterBuffer } = require('./core/plotter-data');
const { buildDiagnosticsReport, formatDiagnosticsMarkdown } = require('./core/diagnostics');
const { ProbeService } = require('./probe/probe-service');
const { ProbeGateway } = require('./probe/gateway');
const { acquireProbeLock } = require('./probe/probe-lock');
const { LanTcpTransport } = require('./probe/transport');
const { discoverProbes } = require('./probe/discovery');
const { LiveWatchClient, WATCH_TYPES, parseWatchAddress } = require('./probe/live-watch');
const { addConfiguration } = require('./debug/launch-file');
const { attachConfiguration, SUPPORTED_TYPES, NATIVE_TYPES, createProbeConfiguration, flashImage,
    runtimeConfiguration, projectGdb, validateProbeConfiguration, launchConfigurations } = require('./debug/project-debug');

class Controller {
    constructor(context) {
        this.context = context;
        this.output = vscode.window.createOutputChannel('MAGIC Probe');
        this.recentOutput = '';
        const appendLog = text => {
            this.recentOutput = (this.recentOutput + text).slice(-8192);
            this.output.append(text);
        };
        this.appendLog = appendLog;
        this.model = { endpoint: 'Probe', status: 'Idle', discovered: [], discovering: false, backups: [] };
        this.tree = new ProbeControls(this.model);
        this.plotterBuffer = new PlotterBuffer({ maxPoints: 1200 });
        this.plotterPanel = new LivePlotterPanel({
            onAction: async message => {
                if (message?.type === 'start') { await vscode.commands.executeCommand('magicProbe.liveWatchStart'); }
                else if (message?.type === 'stop') { await vscode.commands.executeCommand('magicProbe.liveWatchStop'); }
                else if (message?.type === 'add') { await vscode.commands.executeCommand('magicProbe.liveWatchAdd'); }
                else if (message?.type === 'clear') { this.plotterBuffer.clear(); this.syncPlotter(); }
                else if (message?.type === 'exportCsv') { await this.exportLiveWatchCsv(); }
            }
        });
        this.dashboardPanel = new DashboardPanel({
            onCommand: async cmd => { await vscode.commands.executeCommand(`magicProbe.${cmd}`); },
            onSelectProbe: async probe => {
                const selected = this.model.discovered.find(p => p.id === probe.id);
                if (selected) { await vscode.commands.executeCommand('magicProbe.selectDiscoveredProbe', selected); }
            }
        });
        this.liveWatchModel = { running: false, status: 'Stopped', rateHz: 5, watches: [], supported: undefined };
        this.liveWatchView = new LiveWatchView(this.liveWatchModel);
        this.contextCache = new Map();
        this.gdbHealthCache = undefined;
        this.liveWatchRefreshTimer = undefined;
        this.lastLiveWatchTreeRefresh = 0;
        this.liveWatch = new LiveWatchClient({
            transportFactory: () => this.createTransport(this.liveWatchFolder),
            onOutput: text => this.appendLog(text),
            onUpdate: (watches, timestamp) => {
                this.liveWatchModel.watches = [...watches];
                if (timestamp !== undefined) { this.plotterBuffer.record(watches, timestamp); }
                else { this.plotterBuffer.syncChannels(watches); }
                this.scheduleLiveWatchTreeRefresh();
                this.syncPlotter();
            },
            onStatus: status => {
                const running = this.liveWatch.active || this.liveWatch.suspended;
                if (this.liveWatchModel.running && !this.liveWatch.running && this.plotterBuffer.samples.length) {
                    this.plotterBuffer.markGap();
                }
                this.liveWatchModel.status = status;
                this.liveWatchModel.running = running;
                this.setContextKey('magicProbe.liveWatchActive', running);
                this.liveWatchView.refresh();
                this.syncPlotter();
                this.syncDashboard();
            },
            onError: error => {
                this.appendLog(`Live Watch ERROR: ${error.message}\n`);
                void vscode.window.showWarningMessage(`MAGIC Live Watch: ${error.message}`);
            }
        });
        this.status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 20);
        this.status.command = 'magicProbe.openControls';
        this.session = undefined;
        this.threadId = 1;
        this.operation = undefined;
        // Correlate each native debug session with its own gateway, even across folders.
        this.gateways = new Map();
        this.service = this.createService();
        context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(() => this.refresh()));
        context.subscriptions.push(this.output, this.tree, this.liveWatchView, this.plotterPanel, this.dashboardPanel, this.status,
            vscode.window.registerTreeDataProvider('magicProbe.controls', this.tree),
            vscode.window.registerTreeDataProvider('magicProbe.liveWatch', this.liveWatchView),
            vscode.workspace.onDidChangeConfiguration(event => {
                if (event.affectsConfiguration('magicProbe')) {
                    this.gdbHealthCache = undefined;
                    this.refresh();
                }
            }),
            // Ignore wired sessions and sessions started by other extensions.
            vscode.debug.onDidStartDebugSession(session => {
                const record = this.gateways.get(session.configuration.__magicProbeGateway);
                if (record) { record.session = session; this.session = session; this.threadId = 1; this.refresh(); }
            }),
            vscode.debug.onDidTerminateDebugSession(session => {
                void this.finishGateway(session.configuration.__magicProbeGateway);
                if (this.session?.id === session.id) {
                    this.session = undefined;
                    this.model.status = 'Idle';
                    this.refresh();
                }
            }));
        for (const type of NATIVE_TYPES) {
            context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider(type, {
                // Resolve paths only after VS Code has expanded project and toolchain variables.
                resolveDebugConfigurationWithSubstitutedVariables: (folder, configuration) => this.resolveDebug(folder, configuration)
            }), vscode.debug.registerDebugAdapterTrackerFactory(type, {
                createDebugAdapterTracker: session => {
                    const id = session.configuration.__magicProbeGateway;
                    if (!this.gateways.has(id)) { return undefined; }
                    return { onDidSendMessage: message => {
                        if (!this.gateways.get(id)?.gateway.ready) { return; }
                        if (message.type === 'event' && Number.isInteger(message.body?.threadId)) {
                            this.threadId = message.body.threadId;
                        }
                        if (message.type === 'event' && message.event === 'stopped') {
                            this.model.status = 'Stopped'; this.refresh();
                        } else if (message.type === 'event' && message.event === 'continued') {
                            this.model.status = 'Running'; this.refresh();
                        }
                    }, onError: () => { void this.finishGateway(id); },
                    onExit: () => { void this.finishGateway(id); } };
                }
            }));
        }
        this.registerCommands();
        this.restoreSavedLiveWatches();
        this.refresh();
        void this.refreshBackups();
    }

    restoreSavedLiveWatches() {
        const saved = this.context.workspaceState?.get('magicProbe.liveWatchItems', []);
        const count = this.liveWatch.importWatches(saved);
        if (count > 0) {
            this.liveWatchModel.watches = [...this.liveWatch.watches];
            this.plotterBuffer.syncChannels(this.liveWatch.watches);
            this.appendLog(`Restored ${count} Live Watch item(s) for this workspace.\n`);
        }
    }
    persistLiveWatches() {
        void this.context.workspaceState?.update('magicProbe.liveWatchItems', this.liveWatch.exportWatches());
    }

    createService(transport = this.createTransport()) {
        return new ProbeService({ storage: this.context.globalStorageUri.fsPath, transport,
            onBackup: () => { void this.refreshBackups(); },
            onOutput: text => this.appendLog(text), onBusy: () => this.refresh() });
    }

    // Persist a DHCP change only in the workspace folder which initiated this connection.
    createTransport(folder = this.folder(), lease = () => undefined) {
        return new LanTcpTransport({
            discover: discoverProbes,
            onOutput: text => this.appendLog(text),
            onVerified: found => lease()?.claimEndpoint(found),
            onEndpointUpdated: async found => {
                const raw = this.rawSettings(folder);
                if (raw.probeId?.trim().toLowerCase() === found.id &&
                    (raw.host !== found.host || raw.port !== found.port ||
                        (found.liveWatchPort && raw.liveWatchPort !== found.liveWatchPort))) {
                    await this.applyDiscoveredEndpoint(found, folder);
                }
            }
        });
    }

    // Keep multi-root settings tied to the project that started the operation.
    folder() {
        if (this.operationFolder) { return this.operationFolder; }
        if (this.gateways?.size) { return this.gateways.values().next().value.folder; }
        if (this.session?.workspaceFolder) { return this.session.workspaceFolder; }
        const editor = vscode.window.activeTextEditor;
        return (editor && vscode.workspace.getWorkspaceFolder(editor.document.uri)) ?? vscode.workspace.workspaceFolders?.[0];
    }
    rawSettings(folder = this.folder()) {
        const configuration = vscode.workspace.getConfiguration('magicProbe', folder?.uri);
        return Object.fromEntries(['host', 'port', 'probeId', 'discoveryPort', 'liveWatchPort', 'liveWatchRateHz',
            'flashOffset', 'clockHz', 'targetIndex', 'connectUnderReset', 'remoteTimeoutSeconds',
            'operationTimeoutSeconds', 'gdbPath', 'elfPath'].map(key => [key, configuration.get(key)]));
    }
    settings() {
        const raw = this.rawSettings();
        return { ...validateSettings(raw), gdbPath: resolveGdb(raw.gdbPath, this.folder()?.uri.fsPath) };
    }
    // Avoid a setContext round trip on every sample.
    setContextKey(key, value) {
        if (this.contextCache.get(key) === value) { return; }
        this.contextCache.set(key, value);
        void vscode.commands.executeCommand('setContext', key, value);
    }
    // A slow tree refresh must not set the RAM sampling rate.
    scheduleLiveWatchTreeRefresh() {
        const now = Date.now();
        const elapsed = now - this.lastLiveWatchTreeRefresh;
        if (elapsed >= 100) {
            this.lastLiveWatchTreeRefresh = now;
            if (this.liveWatchRefreshTimer) {
                clearTimeout(this.liveWatchRefreshTimer);
                this.liveWatchRefreshTimer = undefined;
            }
            this.liveWatchView.refresh();
            return;
        }
        if (this.liveWatchRefreshTimer) { return; }
        this.liveWatchRefreshTimer = setTimeout(() => {
            this.liveWatchRefreshTimer = undefined;
            this.lastLiveWatchTreeRefresh = Date.now();
            this.liveWatchView.refresh();
        }, 100 - elapsed);
        this.liveWatchRefreshTimer.unref?.();
    }
    refresh() {
        const raw = this.rawSettings();
        const key = JSON.stringify([this.folder()?.uri.fsPath, raw.probeId, raw.host, raw.port, raw.targetIndex]);
        if (this.endpointKey !== key) {
            this.clearTargetCache();
            this.model.error = undefined;
            this.endpointKey = key;
        }
        this.model.endpoint = `${raw.host ?? '192.168.4.1'}:${raw.port ?? 2022}`;
        this.model.probeId = typeof raw.probeId === 'string' ? raw.probeId.trim().toLowerCase() : undefined;
        this.model.clockHz = raw.clockHz ?? 400000;
        this.model.connectUnderReset = Boolean(raw.connectUnderReset);
        this.model.elf = raw.elfPath || undefined;
        this.liveWatchModel.rateHz = raw.liveWatchRateHz ?? 5;
        const activeProbe = this.model.discovered.find(p =>
            this.model.probeId ? p.id === this.model.probeId :
            this.model.endpoint === `${p.host}:${p.port}`);
        const caps = activeProbe?.caps?.length ? activeProbe.caps : this.model.probeCaps;
        this.liveWatchModel.supported = caps?.length ? caps.includes('live-watch') : undefined;
        const pending = [...this.gateways.values()].some(record => !record.gateway.ready);
        const busy = this.operation ?? this.service.busy ?? (pending ? 'Starting debugger' : undefined);
        this.model.debugActive = Boolean(this.session);
        this.model.pending = pending;
        this.model.busy = Boolean(busy);
        this.status.text = busy ? '$(sync~spin) MAGIC Probe' : '$(circuit-board) MAGIC Probe';
        this.status.tooltip = `${this.model.endpoint} — ${busy ?? this.model.status}`;
        this.status.show();
        this.setContextKey('magicProbe.busy', Boolean(busy));
        this.setContextKey('magicProbe.debugActive', Boolean(this.session));
        this.setContextKey('magicProbe.liveWatchActive', this.liveWatch.active || this.liveWatch.suspended);
        this.tree.refresh();
        this.liveWatchView.refresh();
        this.syncDashboard();
    }
    syncPlotter() {
        if (!this.plotterPanel.isVisible()) { return; }
        const snap = this.plotterBuffer.snapshot(this.plotterPanel.windowMs);
        this.plotterPanel.postState({
            running: this.liveWatch.active || this.liveWatch.suspended,
            status: this.liveWatchModel.status,
            rateHz: this.liveWatch.rateHz,
            ...snap
        });
    }
    environmentHealth() {
        const checks = [];
        checks.push({
            id: 'trust', label: 'Workspace Trust',
            status: vscode.workspace.isTrusted ? 'OK' : 'ERR',
            detail: vscode.workspace.isTrusted ? 'Trusted workspace (ARM GDB enabled)' : 'Trust this workspace to enable flashing and debugging'
        });
        const hasCortex = Boolean(vscode.extensions.getExtension('marus25.cortex-debug'));
        const hasSt = Boolean(vscode.extensions.getExtension('stmicroelectronics.stm32cube-ide-debug-generic-gdbserver'));
        checks.push({
            id: 'debugger', label: 'Native Debugger Extension',
            status: (hasCortex || hasSt) ? 'OK' : 'WARN',
            detail: [hasCortex ? 'Cortex-Debug' : undefined, hasSt ? 'ST Generic GDB Server' : undefined].filter(Boolean).join(' + ') ||
                'Install Cortex-Debug or STM32Cube Generic GDB Server for F5 debugging'
        });
        const gdbKey = `${this.rawSettings().gdbPath ?? ''}|${this.folder()?.uri.fsPath ?? ''}`;
        if (!this.gdbHealthCache || this.gdbHealthCache.key !== gdbKey) {
            let gdbDetail = 'Not found (only needed for inspect/flash/backup)';
            let gdbOk = false;
            try {
                gdbDetail = resolveGdb(this.rawSettings().gdbPath, this.folder()?.uri.fsPath);
                gdbOk = true;
            } catch { /* optional for fast RSP check/scan */ }
            this.gdbHealthCache = { key: gdbKey, ok: gdbOk, detail: gdbDetail };
        }
        checks.push({
            id: 'gdb', label: 'ARM GNU GDB Toolchain',
            status: this.gdbHealthCache.ok ? 'OK' : 'WARN',
            detail: this.gdbHealthCache.detail
        });
        const managed = this.projectConfigurations(true);
        checks.push({
            id: 'profiles', label: 'Project MAGIC Profiles',
            status: managed.length ? 'OK' : 'WARN',
            detail: managed.length ? managed.map(m => m.label).join(', ') : 'Run "Add MAGIC Profile to Project" to create a launch.json entry'
        });
        return checks;
    }
    dashboardState() {
        let parsed = {};
        try { parsed = validateSettings(this.rawSettings()); } catch { /* show raw defaults */ }
        const offset = parsed.flashOffset ?? 0;
        return {
            extensionVersion: this.context.extension?.packageJSON?.version ?? '0.9.0',
            endpoint: this.model.endpoint,
            probeId: this.model.probeId,
            status: this.model.status,
            latencyMs: this.model.latencyMs,
            target: this.model.target,
            metadata: this.model.metadata,
            firmware: this.model.firmware,
            debugActive: this.model.debugActive,
            pending: this.model.pending,
            busy: this.model.busy,
            debugName: this.session?.name,
            liveStatus: this.liveWatchModel.status,
            liveActive: this.liveWatch.active || this.liveWatch.suspended,
            error: this.model.error,
            clockLabel: formatClockHz(this.model.clockHz ?? 400000),
            connectUnderReset: Boolean(this.model.connectUnderReset),
            flashOffsetLabel: offset ? `0x${offset.toString(16)} (${offset / 1024} KiB bootloader)` : '0x0 (Standalone)',
            backupsCount: this.model.backupCount ?? this.model.backups.length,
            discovered: this.model.discovered,
            health: this.environmentHealth()
        };
    }
    syncDashboard() {
        if (!this.dashboardPanel.isVisible()) { return; }
        this.dashboardPanel.postState(this.dashboardState());
    }
    openDashboard() {
        void this.refreshBackups();
        this.dashboardPanel.show(vscode, () => this.dashboardState());
    }
    liveWatchPlot() {
        this.plotterBuffer.syncChannels(this.liveWatch.watches);
        this.plotterPanel.show(vscode, windowMs => ({
            running: this.liveWatch.active || this.liveWatch.suspended,
            status: this.liveWatchModel.status,
            rateHz: this.liveWatch.rateHz,
            ...this.plotterBuffer.snapshot(windowMs)
        }));
    }
    async exportLiveWatchCsv() {
        if (!this.plotterBuffer.samples.length) {
            void vscode.window.showInformationMessage('No Live Watch samples to export yet.');
            return undefined;
        }
        const uri = await vscode.window.showSaveDialog({
            title: 'Export MAGIC Live Watch CSV',
            defaultUri: this.folder() ? vscode.Uri.joinPath(this.folder().uri, 'magic-live-watch.csv') : undefined,
            filters: { 'CSV files': ['csv'] }
        });
        if (!uri) { return undefined; }
        await fs.writeFile(uri.fsPath, this.plotterBuffer.toCsv(), 'utf8');
        void vscode.window.showInformationMessage(`Exported ${this.plotterBuffer.samples.length} Live Watch samples to ${path.basename(uri.fsPath)}.`);
        return uri.fsPath;
    }
    async exportDiagnostics() {
        let validated = {};
        try { validated = validateSettings(this.rawSettings()); } catch { validated = this.rawSettings(); }
        const report = buildDiagnosticsReport({
            extensionVersion: this.context.extension?.packageJSON?.version ?? '0.9.0',
            vscodeVersion: vscode.version,
            trusted: vscode.workspace.isTrusted,
            settings: validated,
            health: this.environmentHealth(),
            discovered: this.model.discovered,
            backupsCount: this.model.backupCount ?? this.model.backups.length,
            recentOutput: this.recentOutput
        });
        const uri = await vscode.window.showSaveDialog({
            title: 'Save MAGIC Probe Diagnostics Report',
            defaultUri: this.folder() ? vscode.Uri.joinPath(this.folder().uri, 'magic-probe-diagnostics.md') : undefined,
            filters: { 'Markdown report': ['md'], 'JSON report': ['json'] }
        });
        if (!uri) { return undefined; }
        const content = uri.fsPath.toLowerCase().endsWith('.json')
            ? JSON.stringify(report, null, 2) + '\n'
            : formatDiagnosticsMarkdown(report);
        await fs.writeFile(uri.fsPath, content, 'utf8');
        void vscode.window.showInformationMessage(`Diagnostics report saved: ${path.basename(uri.fsPath)}`);
        return uri.fsPath;
    }
    async refreshBackups() {
        const request = this.backupRefresh = Symbol();
        try {
            const all = await listBackups(this.context.globalStorageUri.fsPath, { limit: Infinity });
            if (this.backupRefresh !== request) { return all; }
            this.model.backupCount = all.length;
            this.model.backups = all.slice(0, 15);
            this.tree.refresh();
            this.syncDashboard();
            return all;
        } catch { /* Non-fatal UI refresh */ }
    }
    // A project can select an executable, so require workspace trust before running it.
    assertTrusted() {
        if (!vscode.workspace.isTrusted) { throw new Error('Trust this workspace before running ARM GDB.'); }
    }
    assertIdle() {
        this.assertTrusted();
        if (this.operation || this.service.busy) { throw new Error('Another MAGIC Probe operation is active.'); }
        if (this.session) { throw new Error('Disconnect the debugger before starting a separate probe operation.'); }
        if (this.gateways.size) { throw new Error('A project debugger is starting. Stop it before a separate probe operation.'); }
        const other = vscode.debug.activeDebugSession;
        const otherEndpoint = other?.configuration?.gdbTarget ??
            (other?.configuration?.serverHost && other?.configuration?.serverPort !== undefined
                ? `${other.configuration.serverHost}:${other.configuration.serverPort}`
                : undefined);
        if (otherEndpoint === this.model.endpoint) {
            throw new Error('An existing debugger is using this probe endpoint. Disconnect it first.');
        }
    }
    /**
     * @brief Hold the probe lock across all steps of a standalone operation.
     * @param label Progress text shown while the probe is reserved.
     * @param action Work to run with Live Watch suspended.
     * @returns The result of the action. Rejects on contention or operation failure.
     */
    async operationRun(label, action) {
        this.assertIdle();
        this.operationFolder = this.folder();
        this.operation = label;
        this.cancelRequested = false;
        this.model.error = undefined;
        this.model.status = label;
        const pausedLiveWatch = this.liveWatch.suspend(`Paused (${label})`);
        this.refresh();
        let release;
        try {
            release = await acquireProbeLock(validateSettings(this.rawSettings()));
            this.service.transport = this.createTransport(this.operationFolder, () => release);
            return await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
                title: `MAGIC Probe: ${label}`, cancellable: true }, async (_, token) => {
                const cancellation = token.onCancellationRequested(() => {
                    this.cancelRequested = true;
                    this.service.cancel();
                });
                try { return await action(); }
                finally { cancellation.dispose(); }
            });
        } catch (error) {
            this.clearTargetCache();
            throw error;
        } finally {
            await release?.();
            this.operation = undefined;
            this.operationFolder = undefined;
            if (!this.session) { this.model.status = 'Idle'; }
            this.refresh();
            if (pausedLiveWatch && this.liveWatch.suspended) {
                try { await this.liveWatch.resume(this.liveWatch.config); } catch { /* logged by client */ }
            }
        }
    }
    async updateSetting(key, value, folder = this.folder()) {
        await vscode.workspace.getConfiguration('magicProbe', folder?.uri).update(key, value,
            folder ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.ConfigurationTarget.Global);
    }
    // A cached target may belong to a board that has since been unplugged.
    clearTargetCache() {
        this.model.target = undefined;
        this.model.metadata = undefined;
        this.model.targetDetail = undefined;
        this.model.probeCaps = undefined;
        this.model.latencyMs = undefined;
        this.model.firmware = undefined;
    }
    async applyDiscoveredEndpoint(probe, folder = this.folder()) {
        const previous = this.rawSettings(folder);
        if (previous.probeId !== probe.id && this.liveWatch.active) { this.liveWatch.stop(); }
        if (previous.host !== probe.host) { await this.updateSetting('host', probe.host, folder); }
        if (previous.port !== probe.port) { await this.updateSetting('port', probe.port, folder); }
        if (previous.probeId !== probe.id) { await this.updateSetting('probeId', probe.id, folder); }
        if (probe.liveWatchPort && previous.liveWatchPort !== probe.liveWatchPort) {
            await this.updateSetting('liveWatchPort', probe.liveWatchPort, folder);
        }
        this.model.discovered = [probe, ...this.model.discovered.filter(p => p.id !== probe.id)];
        this.clearTargetCache();
        this.model.firmware = probe.fw ? `MAGIC firmware ${probe.fw}` : undefined;
        this.refresh();
    }
    assertNotCancelled() {
        if (this.cancelRequested) { throw new Error('Operation cancelled.'); }
    }
    async selectElf() {
        this.assertTrusted();
        const selected = await vscode.window.showOpenDialog({ canSelectMany: false,
            title: 'Select STM32 / ARM ELF', filters: { 'ARM ELF': ['elf', 'axf'] } });
        if (!selected?.length) { return undefined; }
        const { flashOffset } = validateSettings(this.rawSettings());
        const bytes = await fs.readFile(selected[0].fsPath);
        const flashBase = detectElfFlashBase(bytes, { flashOffset });
        parseElf(bytes, { flashBase, flashOffset });
        await this.updateSetting('elfPath', selected[0].fsPath);
        this.refresh();
        return selected[0].fsPath;
    }
    async elf() {
        const raw = this.rawSettings();
        const { flashOffset } = validateSettings(raw);
        const file = raw.elfPath ? resolveFile(raw.elfPath, this.folder()?.uri.fsPath) : await this.selectElf();
        if (!file) { return undefined; }
        requireFile(file);
        const bytes = await fs.readFile(file);
        const flashBase = detectElfFlashBase(bytes, { flashOffset });
        parseElf(bytes, { flashBase, flashOffset });
        return file;
    }
    // Discovery only uses UDP and can run while a debugger owns the GDB socket.
    async discoverProbes({ silent = false } = {}) {
        if (this.model.discovering) { return this.model.discovered; }
        const settings = validateSettings(this.rawSettings());
        this.model.discovering = true;
        this.refresh();
        try {
            const probes = await discoverProbes({ port: settings.discoveryPort, timeoutMs: 800 });
            this.model.discovered = probes;
            this.output.appendLine(`\nLAN discovery (UDP ${settings.discoveryPort}): found ${probes.length} probe(s).`);
            for (const probe of probes) {
                const rssi = probe.rssi !== undefined ? `, ${probe.rssi} dBm` : '';
                const caps = probe.caps?.length ? `, caps=[${probe.caps.join(',')}]` : '';
                this.output.appendLine(`  - ${probe.name} [${probe.id}] @ ${probe.host}:${probe.port} (${probe.busy ? 'busy' : 'ready'}${rssi}${caps})`);
            }
            if (!silent) {
                if (!probes.length) {
                    void vscode.window.showInformationMessage('No MAGIC probes answered on the local LAN. You can still enter an IP manually via Configure Probe.');
                } else {
                    void vscode.window.showInformationMessage(
                        `Found ${probes.length} MAGIC probe(s) on the LAN.`,
                        'Select Probe'
                    ).then(choice => { if (choice) { void vscode.commands.executeCommand('magicProbe.selectDiscoveredProbe'); } });
                }
            }
            return probes;
        } finally {
            this.model.discovering = false;
            this.refresh();
        }
    }
    async selectDiscoveredProbe(probe) {
        this.assertIdle();
        let chosen = probe;
        if (!chosen) {
            const probes = this.model.discovered.length ? this.model.discovered : await this.discoverProbes({ silent: true });
            const items = [
                ...probes.map(item => ({
                    label: `${item.busy ? '$(lock)' : '$(radio-tower)'} ${item.name}`,
                    description: `${item.host}:${item.port} · ${item.busy ? 'Busy' : 'Ready'}${item.rssi !== undefined ? ` · ${item.rssi} dBm` : ''}`,
                    detail: `ID: ${item.id}${item.fw ? ` · FW ${item.fw}` : ''}${item.caps?.length ? ` · ${item.caps.join(', ')}` : ''}`,
                    probe: item
                })),
                { label: '$(edit) Enter probe address manually...', description: 'Configure host:port without discovery', manual: true }
            ];
            const picked = await vscode.window.showQuickPick(items, { title: 'Select a MAGIC LAN Probe' });
            if (!picked) { return undefined; }
            if (picked.manual) { return this.configure(); }
            chosen = picked.probe;
        }
        await this.applyDiscoveredEndpoint(chosen);
        this.output.appendLine(`Selected LAN probe '${chosen.name}' [${chosen.id}] at ${chosen.host}:${chosen.port}.`);
        if (chosen.busy) {
            void vscode.window.showWarningMessage(`Selected '${chosen.name}' (${chosen.host}:${chosen.port}), but it is currently busy with another client.`);
        } else {
            void vscode.window.showInformationMessage(`Selected MAGIC probe '${chosen.name}' (${chosen.host}:${chosen.port}).`);
        }
        return chosen;
    }
    async setSwdClock() {
        this.assertIdle();
        const raw = this.rawSettings();
        const current = raw.clockHz ?? 400000;
        const presets = [
            { label: '100 kHz', clockHz: 100000, detail: 'Long or noisy SWD wires' },
            { label: '400 kHz', clockHz: 400000, detail: 'Validated baseline' },
            { label: '1 MHz', clockHz: 1000000, detail: 'Faster flash/backup over clean SWD wires' },
            { label: '2 MHz', clockHz: 2000000, detail: 'Short SWD wires' },
            { label: '4 MHz', clockHz: 4000000, detail: 'High speed; requires very short wires' }
        ].map(preset => ({
            ...preset,
            description: preset.clockHz === current ? 'Current' : `${preset.clockHz} Hz`
        }));
        const picked = await vscode.window.showQuickPick([
            ...presets,
            { label: '$(edit) Custom frequency (Hz)...', description: `Current: ${formatClockHz(current)} (${current} Hz)`, custom: true }
        ], { title: 'Select SWD Clock Frequency (overrides probe setting on connect)' });
        if (!picked) { return undefined; }
        let clockHz = picked.clockHz;
        if (picked.custom) {
            const input = await vscode.window.showInputBox({
                title: 'SWD frequency in Hz (1000 to 8000000)',
                value: String(current),
                validateInput: text => {
                    if (!/^\d+$/.test(text)) { return 'Enter an integer frequency in Hz from 1000 to 8000000.'; }
                    try { validateSettings({ ...raw, clockHz: Number(text) }); return undefined; }
                    catch (error) { return error.message; }
                }
            });
            if (input === undefined) { return undefined; }
            clockHz = Number(input);
        }
        await this.updateSetting('clockHz', clockHz);
        this.output.appendLine(`SWD clock set to ${formatClockHz(clockHz)} (${clockHz} Hz).`);
        this.refresh();
        return clockHz;
    }
    async toggleConnectUnderReset() {
        this.assertIdle();
        const next = !Boolean(this.rawSettings().connectUnderReset);
        await this.updateSetting('connectUnderReset', next);
        this.output.appendLine(`Connect under reset ${next ? 'enabled (requires target nRST wire)' : 'disabled'}.`);
        this.refresh();
        void vscode.window.showInformationMessage(
            next ? 'MAGIC Probe: Connect under reset enabled (requires target nRST wire).' : 'MAGIC Probe: Connect under reset disabled.'
        );
        return next;
    }
    // Manual addressing opts out of ID verification and DHCP recovery.
    async configure() {
        this.assertIdle();
        const raw = this.rawSettings();
        const host = await vscode.window.showInputBox({ title: 'Probe IPv4 address or hostname', value: raw.host,
            validateInput: text => { try { validateSettings({ ...raw, host: text }); return undefined; } catch (e) { return e.message; } } });
        if (host === undefined) { return; }
        const port = await vscode.window.showInputBox({ title: 'GDB TCP port', value: String(raw.port ?? 2022),
            validateInput: text => /^\d+$/.test(text) && Number(text) > 0 && Number(text) <= 65535 ? undefined : 'Use a TCP port from 1 to 65535.' });
        if (port === undefined) { return; }
        this.liveWatch.stop();
        await this.updateSetting('host', host);
        await this.updateSetting('port', Number(port));
        if (raw.probeId) { await this.updateSetting('probeId', ''); }
        this.clearTargetCache();
        this.refresh();
    }
    checkConnection() {
        return this.operationRun('Check connection', async () => {
            const result = await this.service.checkConnection(validateSettings(this.rawSettings()));
            this.model.latencyMs = result.latencyMs;
            this.model.firmware = result.version;
            this.output.show(true);
            const details = result.latencyMs ? ` (${result.latencyMs} ms)` : '';
            void vscode.window.showInformationMessage(`MAGIC Probe connected: ${result.endpoint}${details}`);
            return result;
        });
    }
    scan() {
        return this.operationRun('Scan SWD', async () => {
            const targets = await this.service.scan(validateSettings(this.rawSettings()));
            this.model.metadata = undefined;
            this.model.targetDetail = undefined;
            this.model.target = targets.map(target => `${target.index}: ${target.driver}`).join(', ');
            this.output.show(true);
            return targets;
        });
    }
    // Use the native GDB fallback only when direct inspection cannot supply a map.
    inspect() {
        return this.operationRun('Inspect Target', async () => {
            const raw = this.rawSettings();
            const base = validateSettings(raw);
            let gdbPath;
            try { gdbPath = resolveGdb(raw.gdbPath, this.folder()?.uri.fsPath); } catch { /* optional for RSP auto-inspect */ }
            const target = await this.service.inspect(gdbPath ? { ...base, gdbPath } : base);
            this.showTarget(target);
            this.output.show(true);
            return target;
        });
    }

    showTarget(target) {
        this.model.metadata = {
            uid: target.uid, uidFormat: target.uidFormat, mode: target.magicInfoMode,
            flashStart: target.flashStart, canFlash: target.canFlash, error: target.error
        };
        if (target.firmware) { this.model.firmware = target.firmware; }
        let name = target.driver ?? `ID 0x${((target.deviceId ?? 0) & 0xfff).toString(16)}`;
        try { name = resolveTargetProfile(target).name; } catch { /* Keep driver/raw ID */ }
        const notes = [];
        if (target.identity?.flashSizeEncoding === 'none' || target.error === 'no_internal_flash') {
            notes.push('UID-only / no internal flash');
        } else if (target.canFlash === false) {
            notes.push(target.error || 'attach-only');
        }
        if (target.mapValid === false) { notes.push('invalid map'); }
        if (target.uidStatus === 'read_error') { notes.push('UID error'); }
        const suffix = notes.length ? ` (${notes.join(', ')})` : '';
        const sizeLabel = target.flashBytes === 0 ? 'No Flash' : `${target.flashKiB} KiB`;
        this.model.target = `${name} / ${sizeLabel}${suffix}`;
        if (Array.isArray(target.probeCaps) && target.probeCaps.length) {
            this.model.probeCaps = target.probeCaps;
        }
        this.model.targetDetail = [
            `Target: ${name}`,
            target.family ? `Family: ${target.family}` : undefined,
            target.flashBytes > 0 ? `Flash: ${target.flashKiB} KiB @ 0x${(target.flashStart ?? 0x08000000).toString(16).padStart(8, '0')}` : 'Flash: None (UID-only)',
            target.uid ? `UID: ${target.uid} (${target.uidFormat})` : `UID: ${target.uidStatus ?? 'unsupported'}`,
            target.magicInfoMode ? `Metadata: ${target.source}:${target.magicInfoMode}` : undefined,
            target.error ? `Status: ${target.error}` : undefined
        ].filter(Boolean).join('\n');
        this.refresh();
    }
    resetTarget() {
        return this.operationRun('Reset MCU', async () => {
            const result = await this.service.resetTarget(validateSettings(this.rawSettings()));
            this.output.show(true);
            void vscode.window.showInformationMessage(`MAGIC Probe: Reset '${result.driver}' (${result.latencyMs} ms).`);
            return result;
        });
    }
    attach() { return this.startProjectDebug(true); }
    // Keep review and programming separate so cancellation can stop before any write.
    flash() {
        return this.operationRun('Flash ELF', async () => {
            const elf = await this.elf();
            if (!elf) { return undefined; }
            this.assertNotCancelled();
            const plan = await this.service.prepareFlash(this.settings(), elf);
            this.assertNotCancelled();
            this.showTarget(plan.target);
            const chipName = plan.profile?.name ?? 'STM32';
            const choice = await vscode.window.showWarningMessage(
                `Program ${path.basename(elf)} (${plan.image.loadBytes} bytes) to ${plan.config.probeId || this.model.endpoint}?`,
                { modal: true, detail: `${chipName} · ${plan.target.flashKiB} KiB · UID ${plan.target.uid ?? 'unavailable'} · start 0x${plan.image.start.toString(16)}. The existing application will be overwritten. A full flash backup is saved before writing.` },
                'Flash and verify');
            if (choice !== 'Flash and verify') { return undefined; }
            this.assertNotCancelled();
            const result = await this.service.flash(plan);
            this.output.show(true);
            void vscode.window.showInformationMessage(`Programmed and verified ${result.loadBytes} bytes. Backup: ${result.backupPath}`);
            return result;
        });
    }
    createBackup() {
        return this.operationRun('Back up STM32 flash', async () => {
            const result = await this.service.createBackup(this.settings());
            this.showTarget(result.target);
            this.output.show(true);
            void vscode.window.showInformationMessage(`Full flash backup saved: ${result.manifestPath}`);
            return result;
        });
    }
    async restoreBackup(manifestPath) {
        this.assertIdle();
        let file = manifestPath;
        if (!file) {
            const selected = await vscode.window.showOpenDialog({ canSelectMany: false,
                title: 'Select a managed STM32 backup.json', filters: { 'MAGIC backup manifest': ['json'] },
                defaultUri: vscode.Uri.joinPath(this.context.globalStorageUri, 'backups') });
            if (!selected?.length) { return undefined; }
            file = selected[0].fsPath;
        }
        return this.operationRun('Restore STM32 flash backup', async () => {
            const plan = await this.service.prepareRestore(this.settings(), file);
            this.assertNotCancelled();
            this.showTarget(plan.target);
            let chipName = 'STM32';
            try { chipName = resolveTargetProfile(plan.target).name; } catch { /* fallback */ }
            const chipId = plan.target.uid ?? `${plan.target.driver ?? 'MCU'} (0x${plan.target.cpuid.toString(16)})`;
            const bootNote = plan.image.blank
                ? 'Backup contents: Blank/erased flash (all 0xFF). The chip will not boot an application after restore.'
                : (!plan.image.bootable
                    ? 'Backup contents: Non-bootable flash image. Post-flash reset-run will be skipped.'
                    : 'The application resumes when GDB detaches.');
            const choice = await vscode.window.showWarningMessage(
                `Restore ${plan.target.flashKiB} KiB flash to ${chipName} (${chipId})?`,
                { modal: true, detail: `Backup: ${plan.source.manifest.createdAt}\nSHA-256: ${plan.source.manifest.sha256}\nThe full bank including any bootloader will be overwritten. A fresh backup is saved first. ${plan.target.uid ? '' : 'No UID available. Check the physical board. '}${bootNote}` },
                'Restore and verify');
            if (choice !== 'Restore and verify') { return undefined; }
            this.assertNotCancelled();
            const result = await this.service.restore(plan);
            this.output.show(true);
            void vscode.window.showInformationMessage(`Restored and verified ${result.loadBytes} bytes. Previous flash: ${result.manifestPath}`);
            return result;
        });
    }
    async manageBackup(entry) {
        let chosen = entry;
        if (!chosen) {
            const all = await this.refreshBackups();
            if (!all?.length) {
                void vscode.window.showInformationMessage('No managed STM32 flash backups found.');
                return undefined;
            }
            const picked = await vscode.window.showQuickPick(
                all.map(item => ({
                    label: `${item.targetName} · ${item.flashKiB} KiB`,
                    description: `${item.createdAt} · ${item.reason}`,
                    detail: `UID: ${item.uid}`,
                    entry: item
                })),
                { title: 'Select a managed flash backup' }
            );
            if (!picked) { return undefined; }
            chosen = picked.entry;
        }
        const action = await vscode.window.showQuickPick([
            { label: '$(history) Restore to connected STM32', id: 'restore', detail: `Write ${chosen.flashKiB} KiB bank back to chip UID ${chosen.uid}` },
            { label: '$(verified) Verify backup offline', id: 'verify', detail: 'Check the manifest, size and SHA-256 without connecting to a probe' },
            { label: '$(folder-opened) Reveal backup folder', id: 'reveal', detail: chosen.directory },
            { label: '$(trash) Delete this backup', id: 'delete', detail: 'Permanently remove backup.bin and backup.json from disk' }
        ], { title: `${chosen.targetName} (${chosen.createdAt})` });
        if (!action) { return undefined; }
        if (action.id === 'restore') { return this.restoreBackup(chosen.manifestPath); }
        if (action.id === 'verify') {
            const { manifest, target } = await readBackup(chosen.manifestPath);
            this.output.appendLine(`Verified ${chosen.manifestPath} · ${manifest.length} bytes · SHA-256 ${manifest.sha256}`);
            void vscode.window.showInformationMessage(`Backup verified · ${target.flashKiB} KiB · ${target.uid ?? target.driver}`);
            return manifest;
        }
        if (action.id === 'reveal') {
            await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(chosen.manifestPath));
            return undefined;
        }
        if (action.id === 'delete') {
            const confirm = await vscode.window.showWarningMessage(
                `Delete backup for ${chosen.targetName} (${chosen.createdAt})?`,
                { modal: true, detail: chosen.directory },
                'Delete Backup'
            );
            if (confirm !== 'Delete Backup') { return undefined; }
            this.assertIdle();
            await deleteBackup(this.context.globalStorageUri.fsPath, chosen.directory);
            await this.refreshBackups();
            this.output.appendLine(`Deleted backup: ${chosen.directory}`);
        }
        return undefined;
    }
    async pruneBackups() {
        this.assertIdle();
        const picked = await vscode.window.showQuickPick([
            { label: 'Keep latest 3 backups per chip', keep: 3 },
            { label: 'Keep latest 5 backups per chip', keep: 5 },
            { label: 'Keep latest 10 backups per chip', keep: 10 }
        ], { title: 'Clean Up Old STM32 Flash Backups' });
        if (!picked) { return undefined; }
        this.assertIdle();
        const result = await pruneBackups(this.context.globalStorageUri.fsPath, { keepPerChip: picked.keep });
        await this.refreshBackups();
        const freedKiB = Math.round(result.freedBytes / 1024);
        void vscode.window.showInformationMessage(
            result.removedCount
                ? `Removed ${result.removedCount} old backup(s) (${freedKiB} KiB freed). Kept ${result.keptCount}.`
                : `No old backups to remove (${result.keptCount} kept).`
        );
        return result;
    }
    async liveWatchStart() {
        this.assertTrusted();
        if (this.operation || this.model.pending) { throw new Error('Wait for the current probe operation to finish.'); }
        if (this.liveWatch.active) { return true; }
        this.liveWatchFolder = this.folder();
        const settings = validateSettings(this.rawSettings(this.liveWatchFolder));
        if (!this.liveWatch.watches.length) {
            const added = await this.liveWatchAdd();
            if (!added) { return undefined; }
        }
        const source = settings.probeId || `${settings.host}:${settings.liveWatchPort}`;
        if (this.plotterSource !== source) { this.plotterBuffer.clear(); this.plotterSource = source; }
        await this.liveWatch.start(settings, { rateHz: settings.liveWatchRateHz });
        return true;
    }
    liveWatchStop() {
        this.liveWatch.stop();
        return true;
    }
    // Resolve symbols in the active debug session so addresses match its ELF.
    async resolveExpressionFromSession(expression) {
        if (!this.session || this.model.status !== 'Stopped') { return undefined; }
        const threads = await this.session.customRequest('threads');
        const threadId = threads?.threads?.[0]?.id ?? this.threadId;
        const stack = await this.session.customRequest('stackTrace', { threadId, levels: 1 });
        const frameId = stack?.stackFrames?.[0]?.id;
        const evalWithFallback = async expr => {
            for (const context of ['watch', 'repl']) {
                try {
                    const args = frameId !== undefined ? { expression: expr, context, frameId } : { expression: expr, context };
                    const res = await this.session.customRequest('evaluate', args);
                    if (res?.result) { return res.result; }
                } catch { /* try next context */ }
            }
            return '';
        };
        let rawAddr = await evalWithFallback(`(unsigned int)&(${expression})`);
        let addrMatch = /(0x[0-9a-fA-F]+|\b\d+\b)/.exec(rawAddr);
        if (!addrMatch) {
            rawAddr = await evalWithFallback(`&(${expression})`);
            addrMatch = /(0x[0-9a-fA-F]+)/.exec(rawAddr);
        }
        if (!addrMatch) { throw new Error(`Could not resolve address for '${expression}'.`); }
        const address = parseWatchAddress(addrMatch[1]);
        let size = 4;
        const rawSize = await evalWithFallback(`sizeof(${expression})`);
        const sizeMatch = /(\d+)/.exec(rawSize);
        if (sizeMatch) { size = Math.min(256, Math.max(1, Number(sizeMatch[1]))); }
        return { address, size };
    }
    async liveWatchAdd() {
        const canResolveExpr = Boolean(this.session && this.model.status === 'Stopped');
        const input = await vscode.window.showInputBox({
            title: canResolveExpr ? 'Live Watch: C variable name or RAM hex address' : 'Live Watch: RAM hex address (e.g. 0x20000000)',
            placeHolder: canResolveExpr ? 'e.g. blink_ready or 0x20000000' : '0x20000000',
            validateInput: text => text.trim() ? undefined : 'Enter a RAM address (0x...) or variable name.'
        });
        if (!input) { return undefined; }
        const trimmed = input.trim();
        let address;
        let name = trimmed;
        let defaultSize;
        if (/^(0x[0-9a-fA-F]+|\d+)$/.test(trimmed)) {
            address = parseWatchAddress(trimmed);
            const label = await vscode.window.showInputBox({
                title: 'Display name for this watch item',
                value: trimmed
            });
            if (label === undefined) { return undefined; }
            name = label.trim() || trimmed;
        } else {
            const resolved = await this.resolveExpressionFromSession(trimmed);
            if (!resolved) {
                throw new Error('Pause a debug session to resolve C variable names automatically, or enter a hex RAM address (e.g. 0x20000000).');
            }
            address = resolved.address;
            defaultSize = resolved.size;
        }
        const typeItems = Object.entries(WATCH_TYPES).map(([type, spec]) => ({
            label: type,
            description: `${type === 'hex' && defaultSize ? defaultSize : spec.size} byte(s)`
        }));
        const pickedType = await vscode.window.showQuickPick(typeItems, { title: `Select data type for '${name}'` });
        if (!pickedType) { return undefined; }
        const item = this.liveWatch.addWatch({
            name,
            address,
            type: pickedType.label,
            size: pickedType.label === 'hex' ? defaultSize : undefined
        });
        this.persistLiveWatches();
        this.output.appendLine(`Live Watch added: ${item.name} (${item.type} @ 0x${item.address.toString(16).padStart(8, '0')})`);
        return item;
    }
    async liveWatchItemAction(watch) {
        if (!watch) { return undefined; }
        const action = await vscode.window.showQuickPick([
            { label: '$(symbol-type-parameter) Change display format', id: 'type' },
            { label: '$(copy) Copy current value', id: 'copy' },
            { label: '$(trash) Remove from Live Watch', id: 'remove' }
        ], { title: `${watch.name} = ${watch.value ?? '—'}` });
        if (!action) { return undefined; }
        if (action.id === 'copy' && watch.value !== undefined) {
            await vscode.env.clipboard.writeText(String(watch.value));
            return undefined;
        }
        if (action.id === 'type') {
            const picked = await vscode.window.showQuickPick(Object.keys(WATCH_TYPES), { title: `Display format for ${watch.name}` });
            if (picked) {
                this.liveWatch.updateWatchType(watch.id, picked);
                this.persistLiveWatches();
            }
            return undefined;
        }
        if (action.id === 'remove') {
            this.liveWatch.removeWatch(watch.id);
            this.persistLiveWatches();
        }
        return undefined;
    }
    async liveWatchSetRate() {
        const current = this.rawSettings().liveWatchRateHz ?? 5;
        const picked = await vscode.window.showQuickPick(
            [1, 2, 5, 10, 20].map(hz => ({ label: `${hz} Hz`, hz, description: hz === current ? 'Current' : `Every ${Math.round(1000 / hz)} ms` })),
            { title: 'Select Live Watch Polling Rate' }
        );
        if (!picked) { return undefined; }
        await this.updateSetting('liveWatchRateHz', picked.hz);
        this.liveWatch.setRateHz(picked.hz);
        this.refresh();
        return picked.hz;
    }
    projectConfigurations(managedOnly = false) {
        return (vscode.workspace.workspaceFolders ?? []).flatMap(folder => {
            const configurations = launchConfigurations(vscode.workspace.getConfiguration('launch', folder.uri).inspect('configurations'));
            const managed = vscode.workspace.getConfiguration('magicProbe', folder.uri).get('configurations', []);
            return configurations.filter(config => SUPPORTED_TYPES.includes(config.type) &&
                (managedOnly ? managed.includes(config.name) : !managed.includes(config.name)))
                .map(config => ({ label: config.name, description: folder.name,
                    detail: `${config.type} / ${config.request}`, folder, config }));
        });
    }
    // Create a separate Wi-Fi profile so the original wired setup stays usable.
    async useProbe(selection) {
        this.assertIdle();
        const options = this.projectConfigurations();
        if (!options.length) { throw new Error('Create a standard Cortex-Debug or STM32CubeIDE launch.json configuration first. MAGIC will inherit that project configuration.'); }
        const selected = selection ?? await vscode.window.showQuickPick(options, { title: 'Choose the project debug configuration to use with MAGIC Wi-Fi' });
        if (!selected) { return; }
        const { config, warnings } = createProbeConfiguration(selected.config);
        const dependency = config.type === 'cortex-debug' ? 'marus25.cortex-debug' : 'stmicroelectronics.stm32cube-ide-debug-generic-gdbserver';
        if (!vscode.extensions.getExtension(dependency)) { throw new Error(`Install/enable ${dependency} in this workspace's profile before using this configuration.`); }
        const uri = vscode.Uri.joinPath(selected.folder.uri, '.vscode', 'launch.json');
        try { await vscode.workspace.fs.stat(uri); }
        catch (error) {
            if (error.code !== 'FileNotFound') { throw error; }
            await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(selected.folder.uri, '.vscode'));
            await vscode.workspace.fs.writeFile(uri, Buffer.from('{\n    "version": "0.2.0",\n    "configurations": []\n}\n'));
        }
        const document = await vscode.workspace.openTextDocument(uri);
        const text = document.getText();
        const next = addConfiguration(text, config, { eol: document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n' });
        const edit = new vscode.WorkspaceEdit();
        edit.replace(uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), next);
        if (!await vscode.workspace.applyEdit(edit) || !await document.save()) { throw new Error('Could not save the MAGIC project debug configuration.'); }
        const settings = vscode.workspace.getConfiguration('magicProbe', selected.folder.uri);
        await settings.update('configurations', [...new Set([...settings.get('configurations', []), config.name])], vscode.ConfigurationTarget.WorkspaceFolder);
        this.output.appendLine(`Created '${config.name}' using ${config.type}. The original '${selected.config.name}' remains available.`);
        if (warnings.length) { this.output.appendLine(`Features unavailable on this single-connection probe: ${warnings.join(', ')}. Disabled only in the MAGIC profile.`); }
        this.output.appendLine(config.request === 'launch' ?
            'F5 launch programs one validated standalone STM32 ELF with full backup and readback verification, then starts the native debugger.' :
            'F5 attach reads project symbols and attaches without programming flash.');
        this.output.show(true);
        void vscode.window.showInformationMessage(`Select '${config.name}' in Run and Debug, then press F5. MAGIC uses the project's ${config.type} debugger.`);
        return config;
    }
    async startProjectDebug(attachOnly = false) {
        this.assertIdle();
        const options = this.projectConfigurations(true);
        if (!options.length) { throw new Error('Run MAGIC Probe: Use MAGIC Wi-Fi Probe in Project first, then use Run and Debug / F5.'); }
        const selected = options.length === 1 ? options[0] : await vscode.window.showQuickPick(options, { title: attachOnly ? 'Attach without programming · choose a symbol profile' : 'Start a project debug configuration' });
        if (!selected) { return false; }
        try {
            const profile = attachOnly ? attachConfiguration(selected.config) : selected.config.name;
            const started = await vscode.debug.startDebugging(selected.folder, profile);
            if (!started) { await this.closePendingGateways(); }
            return started;
        } catch (error) { await this.closePendingGateways(); throw error; }
    }
    // A failed build can leave a listener waiting for a debugger that never starts.
    async closePendingGateways() {
        for (const [id, record] of this.gateways) {
            if (!record.session) { await this.finishGateway(id); }
        }
    }
    // Remove the record first because closing a socket can trigger another cleanup.
    async finishGateway(id) {
        const record = this.gateways.get(id);
        if (!record) { return; }
        this.gateways.delete(id);
        await record.gateway.close();
        if (!this.gateways.size) {
            if (!this.session) { this.model.status = 'Idle'; }
            this.clearTargetCache();
        }
        this.refresh();
    }
    // Only rewrite MAGIC profiles. The selected adapter still owns the debug session.
    async resolveDebug(folder, configuration) {
        const names = vscode.workspace.getConfiguration('magicProbe', folder?.uri).get('configurations', []);
        if (!names.includes(configuration.name)) { return configuration; }
        let id;
        try {
            this.assertTrusted();
            await this.closePendingGateways();
            if (this.session || this.operation || this.service.busy || this.gateways.size) { throw new Error('Another MAGIC operation or project debug session owns the probe.'); }
            validateProbeConfiguration(configuration);
            const raw = this.rawSettings(folder);
            const settings = validateSettings(raw);
            const file = flashImage(configuration, { flashOffset: settings.flashOffset });
            const cwd = configuration.cwd ? resolveFile(configuration.cwd, folder?.uri.fsPath) : folder?.uri.fsPath;
            const image = file ? resolveFile(file, cwd) : undefined;
            const cortex = vscode.workspace.getConfiguration('cortex-debug', folder?.uri);
            const platform = { win32: 'windows', darwin: 'osx', linux: 'linux' }[process.platform];
            const setting = key => cortex.get(`${key}.${platform}`) || cortex.get(key);
            const gdb = image ? resolveGdb(projectGdb(configuration, {
                gdbPath: setting('gdbPath'), armToolchainPath: setting('armToolchainPath')
            }) || raw.gdbPath, cwd) : undefined;
            id = crypto.randomUUID();
            const record = { folder, configuration, gateway: undefined };
            const transport = this.createTransport(folder, () => record.gateway?.release);
            const service = this.createService(transport);
            const gateway = new ProbeGateway(settings, {
                reset: configuration.request === 'launch',
                transport,
                onReady: () => { this.model.status = 'Connected'; this.refresh(); },
                onOutput: text => this.appendLog(text),
                onFailure: error => {
                    this.model.error = error.message;
                    this.output.appendLine(`ERROR: ${error.message}`);
                    void vscode.window.showErrorMessage(`MAGIC Probe: ${error.message}`);
                    if (record.session) { void vscode.debug.stopDebugging(record.session); }
                    void this.finishGateway(id);
                },
                // Wait for the native build to finish before reading the ELF for programming.
                beforeConnect: async signal => {
                    if (!image) { return; }
                    const pausedLiveWatch = this.liveWatch.suspend('Paused (F5 flashing)');
                    const cancel = () => service.cancel();
                    signal.addEventListener('abort', cancel, { once: true });
                    try {
                        if (signal.aborted) { throw new Error('Project launch cancelled.'); }
                        this.output.appendLine(`\nProject build finished. Preparing ${image} for ${settings.host}:${settings.port}.`);
                        const plan = await service.prepareFlash({ ...settings, gdbPath: gdb }, image);
                        this.showTarget(plan.target);
                        if (signal.aborted) { throw new Error('Project launch cancelled before programming.'); }
                        const result = await service.flash(plan);
                        this.output.appendLine(`Programmed and verified ${result.loadBytes} bytes. Backup: ${result.backupPath}`);
                        // A concurrent rebuild could make the debugger load symbols for a different image.
                        const flashBase = plan.target.flashStart ?? 0x08000000;
                        const flashBytes = plan.target.flashBytes ?? plan.target.flashKiB * 1024;
                        if (parseElf(await fs.readFile(image), {
                            flashBase,
                            flashOffset: settings.flashOffset,
                            flashEnd: flashBase + Math.max(0x00200000, flashBytes)
                        }).sha256 !== plan.image.sha256) {
                            throw new Error('Project ELF changed during programming. Stop concurrent builds and start a new debug session.');
                        }
                    } finally {
                        signal.removeEventListener('abort', cancel);
                        if (pausedLiveWatch && this.liveWatch.suspended) {
                            void this.liveWatch.resume(this.liveWatch.config);
                        }
                    }
                }
            });
            record.gateway = gateway;
            await gateway.start();
            this.gateways.set(id, record);
            this.model.error = undefined;
            this.model.status = `Starting ${configuration.type}`;
            this.output.appendLine(`\n${configuration.name}: ${configuration.type} → local gateway → ${settings.host}:${settings.port}`);
            this.refresh();
            // Keep the temporary loopback port out of launch.json.
            return runtimeConfiguration(configuration, gateway.port,
                settings.operationTimeoutSeconds * 3 + settings.remoteTimeoutSeconds * 4, id, settings.remoteTimeoutSeconds);
        } catch (error) {
            if (id) { await this.finishGateway(id); }
            this.output.appendLine(`ERROR: ${error.message}`);
            void vscode.window.showErrorMessage(`MAGIC Probe: ${error.message}`);
            return undefined;
        }
    }
    async control(command) {
        this.assertTrusted();
        if (!this.session) { throw new Error('Start a MAGIC project debug configuration first.'); }
        // Keep pause asynchronous: querying threads first can block behind a running GDB target.
        return this.session.customRequest(command, { threadId: this.threadId });
    }
    async restart() {
        this.assertTrusted();
        const session = this.session;
        if (!session || !this.gateways.get(session.configuration.__magicProbeGateway)?.gateway.ready) {
            throw new Error('Wait for an active MAGIC session before restarting.');
        }
        if (session.type === 'stgdbtarget') {
            await session.customRequest('adapter/resetTarget', {});
            if (this.session === session) { await this.control('continue'); }
        } else {
            // Cortex-Debug 1.12.1 may only emit events, without a successful restart response.
            void session.customRequest('restart', {}).catch(error => {
                if (this.session === session) { void vscode.window.showErrorMessage(error.message); }
            });
        }
    }
    async disconnect() {
        const session = this.session;
        if (session) {
            const id = session.configuration.__magicProbeGateway;
            if (!this.gateways.get(id)?.gateway.ready) { await this.finishGateway(id); }
            await vscode.debug.stopDebugging(session);
        } else { await this.closePendingGateways(); }
    }
    registerCommands() {
        const commands = {
            configure: () => this.configure(),
            discoverProbes: () => this.discoverProbes(),
            selectDiscoveredProbe: probe => this.selectDiscoveredProbe(probe),
            setSwdClock: () => this.setSwdClock(),
            toggleConnectUnderReset: () => this.toggleConnectUnderReset(),
            checkConnection: () => this.checkConnection(),
            scanTarget: () => this.scan(), inspectTarget: () => this.inspect(), resetTarget: () => this.resetTarget(),
            selectElf: () => { this.assertIdle(); return this.selectElf(); },
            useProbe: () => this.useProbe(), startProjectDebug: () => this.startProjectDebug(),
            attach: () => this.attach(), flashElf: () => this.flash(), continue: () => this.control('continue'),
            createBackup: () => this.createBackup(), restoreBackup: file => this.restoreBackup(file),
            manageBackup: entry => this.manageBackup(entry), pruneBackups: () => this.pruneBackups(),
            liveWatchStart: () => this.liveWatchStart(), liveWatchStop: () => this.liveWatchStop(),
            liveWatchAdd: () => this.liveWatchAdd(), liveWatchItemAction: watch => this.liveWatchItemAction(watch),
            liveWatchSetRate: () => this.liveWatchSetRate(),
            liveWatchPlot: () => this.liveWatchPlot(),
            openDashboard: () => this.openDashboard(),
            exportDiagnostics: () => this.exportDiagnostics(),
            pause: () => this.control('pause'), stepOver: () => this.control('next'),
            stepInto: () => this.control('stepIn'), stepOut: () => this.control('stepOut'),
            restart: () => this.restart(), disconnect: () => this.disconnect(), showOutput: () => this.output.show(),
            openSettings: () => vscode.commands.executeCommand('workbench.action.openSettings', '@ext:magic-probe.magic-debugger-tool'),
            openControls: () => vscode.commands.executeCommand('workbench.view.extension.magicProbe')
        };
        // Report command failures here so every entry point gives the same feedback.
        for (const [name, action] of Object.entries(commands)) {
            this.context.subscriptions.push(vscode.commands.registerCommand(`magicProbe.${name}`, async (...args) => {
                try { return await action(...args); }
                catch (error) {
                    this.model.error = error.message;
                    this.output.appendLine(`ERROR: ${error.message}`);
                    this.refresh();
                    void vscode.window.showErrorMessage(`MAGIC Probe: ${error.message}`, 'Show Output')
                        .then(choice => { if (choice) { this.output.show(); } });
                    return undefined;
                }
            }));
        }
    }
    async dispose() {
        clearTimeout(this.liveWatchRefreshTimer);
        this.liveWatchRefreshTimer = undefined;
        this.liveWatch.stop();
        this.plotterPanel.dispose();
        this.dashboardPanel.dispose();
        this.service.cancel();
        await this.disconnect();
        await Promise.all([...this.gateways.keys()].map(id => this.finishGateway(id)));
    }
}

module.exports = { Controller };
