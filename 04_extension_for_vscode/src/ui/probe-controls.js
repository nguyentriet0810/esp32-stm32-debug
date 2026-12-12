/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file probe-controls.js @brief Sidebar TreeDataProvider for MAGIC Probe controls, LAN discovery, and managed backups. */
const vscode = require('vscode');
const path = require('node:path');
const { formatClockHz } = require('../core/config');

function formatShortTime(iso) {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) { return iso ?? ''; }
    const pad = n => String(n).padStart(2, '0');
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Keep tree rendering independent of network requests so expanding a row stays responsive.
class ProbeControls {
    constructor(model) {
        this.model = model;
        this.changed = new vscode.EventEmitter();
        this.onDidChangeTreeData = this.changed.event;
    }
    refresh() { this.changed.fire(); }
    getTreeItem(item) { return item; }
    getChildren(element) {
        if (element?.children) { return element.children; }
        if (element) { return []; }
        const item = (label, command, icon, args) => {
            const row = new vscode.TreeItem(label);
            if (command) {
                row.command = { command: `magicProbe.${command}`, title: label, ...(args ? { arguments: args } : {}) };
            }
            if (icon) { row.iconPath = new vscode.ThemeIcon(icon); }
            return row;
        };
        const group = (name, children, expanded = true) => {
            const row = new vscode.TreeItem(name, expanded
                ? vscode.TreeItemCollapsibleState.Expanded
                : vscode.TreeItemCollapsibleState.Collapsed);
            row.children = children;
            return row;
        };
        const endpoint = item(this.model.endpoint, 'configure', 'plug');
        const latency = this.model.latencyMs ? ` · ${this.model.latencyMs} ms` : '';
        endpoint.description = `${this.model.status}${latency}`;
        const tooltipLines = [
            this.model.error,
            this.model.probeId ? `Probe ID: ${this.model.probeId}` : undefined,
            this.model.firmware
        ].filter(Boolean);
        endpoint.tooltip = tooltipLines.length ? tooltipLines.join('\n') : 'Configure the probe address and port.';

        const elf = item('Standalone flash ELF', 'selectElf', 'file-binary');
        elf.description = this.model.elf ? path.basename(this.model.elf) : 'Select an ELF';
        elf.tooltip = this.model.elf ?? 'Only for standalone programming; F5 uses the project ELF.';

        const discovered = this.model.discovered ?? [];
        const lanRows = discovered.map(probe => {
            // Match by ID first because DHCP may have reassigned a saved address.
            const active = this.model.probeId ? this.model.probeId === probe.id :
                this.model.endpoint === `${probe.host}:${probe.port}`;
            const icon = probe.busy ? 'lock' : active ? 'check' : 'radio-tower';
            const row = item(probe.name, 'selectDiscoveredProbe', icon, [probe]);
            const state = probe.busy ? 'Busy' : active ? 'Active' : 'Ready';
            const rssi = probe.rssi !== undefined ? ` · ${probe.rssi} dBm` : '';
            row.description = `${probe.host}:${probe.port} · ${state}${rssi}`;
            row.tooltip = [
                `ID: ${probe.id}`,
                `Address: ${probe.host}:${probe.port}`,
                probe.fw ? `Firmware: ${probe.fw}` : undefined,
                probe.mode ? `Wi-Fi mode: ${probe.mode}` : undefined,
                probe.caps?.length ? `Capabilities: ${probe.caps.join(', ')}` : undefined,
                `Status: ${probe.busy ? 'Busy (in use by another client)' : 'Ready'}`,
                'Click to select this probe for the current workspace.'
            ].filter(Boolean).join('\n');
            return row;
        });
        if (!lanRows.length) {
            const empty = item(this.model.discovering ? 'Scanning LAN...' : 'No LAN probes found',
                this.model.discovering ? undefined : 'discoverProbes',
                this.model.discovering ? 'sync~spin' : 'radio-tower');
            empty.description = this.model.discovering ? '' : 'Click to scan';
            lanRows.push(empty);
        } else {
            lanRows.push(item(this.model.discovering ? 'Scanning LAN...' : 'Refresh LAN probes',
                this.model.discovering ? undefined : 'discoverProbes',
                this.model.discovering ? 'sync~spin' : 'refresh'));
        }

        const swdClock = item('SWD clock', 'setSwdClock', 'dashboard');
        swdClock.description = formatClockHz(this.model.clockHz ?? 400000);
        swdClock.tooltip = 'Click to change SWD frequency sent to the probe on connect (400 kHz is the validated baseline).';

        const connectReset = item('Connect under reset', 'toggleConnectUnderReset', 'debug-restart');
        connectReset.description = this.model.connectUnderReset ? 'Enabled' : 'Disabled';
        connectReset.tooltip = 'Click to toggle nRST assertion during SWD scan (requires target nRST wire).';

        const backups = this.model.backups ?? [];
        const backupRows = backups.map(entry => {
            const row = item(`${entry.targetName} · ${formatShortTime(entry.createdAt)}`, 'manageBackup', 'archive', [entry]);
            row.description = `${entry.flashKiB} KiB · ${entry.reason}`;
            row.tooltip = [
                `Target: ${entry.targetName} (${entry.flashKiB} KiB${Number.isSafeInteger(entry.flashStart) ? ` @ 0x${entry.flashStart.toString(16).padStart(8, '0')}` : ''})`,
                `UID: ${entry.uid}${entry.uidFormat ? ` (${entry.uidFormat})` : ''}`,
                `Created: ${entry.createdAt}`,
                `Reason: ${entry.reason}`,
                `SHA-256: ${entry.sha256}`,
                `Path: ${entry.directory}`,
                'Click to restore, open folder, or delete.'
            ].join('\n');
            return row;
        });
        if (!backupRows.length) {
            backupRows.push(item('No managed backups yet', 'createBackup', 'save'));
        } else {
            backupRows.push(item('Browse all backups...', 'manageBackup', 'list-unordered'));
            backupRows.push(item('Clean up old backups...', 'pruneBackups', 'trash'));
        }

        const targetRow = item(this.model.target ?? 'Target not scanned', 'inspectTarget', 'circuit-board');
        targetRow.tooltip = this.model.targetDetail ?? 'Click to inspect the connected SWD target (Memory Map + UID).';

        const debugActions = this.model.debugActive || this.model.pending
            ? [...(this.model.debugActive && !this.model.pending ? [item('Restart target', 'restart', 'debug-restart')] : []),
                item(this.model.pending ? 'Cancel startup' : 'Disconnect', 'disconnect', 'debug-stop')]
            : [item('Start project debugger (F5)', 'startProjectDebug', 'debug-start'),
                item('Attach without flashing', 'attach', 'debug-alt')];
        return [endpoint, item('Use MAGIC Wi-Fi probe in project', 'useProbe', 'settings-gear'),
            ...debugActions, targetRow,
            group('LAN Probes', lanRows),
            group('Probe', [item('Check connection', 'checkConnection', 'plug'),
                item('Scan SWD targets', 'scanTarget', 'search'), item('Inspect target', 'inspectTarget', 'info'),
                item('Reset MCU', 'resetTarget', 'debug-restart'),
                swdClock, connectReset]),
            group('Backups', backupRows, backups.length > 0),
            group('Tools', [item('Open Dashboard', 'openDashboard', 'home'),
                item('Output', 'showOutput', 'output'), item('Settings', 'openSettings', 'settings-gear'),
                item('Export diagnostics report', 'exportDiagnostics', 'report'),
                elf, item('Standalone STM32 flash and verify', 'flashElf', 'cloud-upload'),
                item('Create STM32 flash backup', 'createBackup', 'save'),
                item('Restore STM32 flash backup', 'restoreBackup', 'history')])];
    }
    dispose() { this.changed.dispose(); }
}

module.exports = { ProbeControls };
