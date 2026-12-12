/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file live-watch-view.js @brief Dedicated Activity Bar TreeDataProvider for non-intrusive MAGIC Live Watch. */
const vscode = require('vscode');

class LiveWatchView {
    constructor(model) {
        this.model = model;
        this.changed = new vscode.EventEmitter();
        this.onDidChangeTreeData = this.changed.event;
    }

    refresh() { this.changed.fire(); }
    getTreeItem(item) { return item; }

    // Render the last sample from the model. Refreshing the tree must not trigger RAM reads.
    getChildren(element) {
        if (element) { return []; }
        const statusRow = new vscode.TreeItem(this.model.running ? 'Stop Live Watch' : 'Start Live Watch');
        statusRow.description = this.model.status;
        statusRow.iconPath = new vscode.ThemeIcon(this.model.running ? 'debug-stop' : 'pulse');
        statusRow.command = {
            command: this.model.running ? 'magicProbe.liveWatchStop' : 'magicProbe.liveWatchStart',
            title: statusRow.label
        };
        statusRow.tooltip = [
            `Status: ${this.model.status}`,
            `Sampling rate: ${this.model.rateHz} Hz`,
            this.model.supported === false
                ? 'Active probe did not advertise live-watch capability (see docs/FIRMWARE_ICD.md).'
                : 'Non-intrusive RAM read via SWD MEM-AP (does not halt CPU).'
        ].join('\n');

        const plotRow = new vscode.TreeItem('Open Live Plotter');
        plotRow.description = 'Real-time waveform & CSV';
        plotRow.iconPath = new vscode.ThemeIcon('graph-line');
        plotRow.command = { command: 'magicProbe.liveWatchPlot', title: 'Open Live Watch Plotter' };

        const rows = [statusRow, plotRow];
        for (const watch of this.model.watches ?? []) {
            const addrHex = `0x${watch.address.toString(16).padStart(8, '0')}`;
            const row = new vscode.TreeItem(watch.name);
            row.description = `${watch.value ?? '—'}  (${watch.type} @ ${addrHex})`;
            row.iconPath = new vscode.ThemeIcon(watch.error ? 'warning' : 'symbol-variable');
            row.command = {
                command: 'magicProbe.liveWatchItemAction',
                title: 'Manage Watch Item',
                arguments: [watch]
            };
            row.tooltip = [
                `Variable: ${watch.name}`,
                `Value: ${watch.value ?? 'not sampled yet'}`,
                watch.rawHex ? `Raw hex (LE): ${watch.rawHex}` : undefined,
                `Type: ${watch.type} (${watch.size} byte${watch.size > 1 ? 's' : ''})`,
                `Address: ${addrHex}`,
                watch.error ? `Error: ${watch.error}` : undefined,
                'Click to change display format, copy value, or remove.'
            ].filter(Boolean).join('\n');
            rows.push(row);
        }

        if (!(this.model.watches?.length)) {
            const addRow = new vscode.TreeItem('Add variable or RAM address...');
            addRow.iconPath = new vscode.ThemeIcon('add');
            addRow.command = { command: 'magicProbe.liveWatchAdd', title: 'Add Live Watch' };
            rows.push(addRow);
        }
        return rows;
    }

    dispose() { this.changed.dispose(); }
}

module.exports = { LiveWatchView };
