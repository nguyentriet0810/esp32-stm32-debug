/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file diagnostics.js @brief Select probe settings and recent output for support reports. */

function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

// List settings explicitly so new workspace fields are not shared by default.
function buildDiagnosticsReport({
    extensionVersion = '0.6.0',
    vscodeVersion = 'unknown',
    nodeVersion = process.version,
    platform = `${process.platform}/${process.arch}`,
    trusted = false,
    settings = {},
    health = [],
    discovered = [],
    backupsCount = 0,
    recentOutput = ''
} = {}) {
    return {
        generatedAt: new Date().toISOString(),
        extensionVersion,
        vscodeVersion,
        nodeVersion,
        platform,
        workspaceTrusted: Boolean(trusted),
        settings: {
            host: settings.host,
            port: settings.port,
            probeId: settings.probeId || '',
            discoveryPort: settings.discoveryPort,
            liveWatchPort: settings.liveWatchPort,
            liveWatchRateHz: settings.liveWatchRateHz,
            clockHz: settings.clockHz,
            connectUnderReset: Boolean(settings.connectUnderReset),
            flashOffset: settings.flashOffset ? `0x${settings.flashOffset.toString(16)}` : '0x0',
            targetIndex: settings.targetIndex
        },
        environmentHealth: health.map(item => ({
            id: item.id,
            label: item.label,
            status: item.status,
            detail: item.detail
        })),
        discoveredProbes: discovered.map(probe => ({
            id: probe.id,
            name: probe.name,
            host: probe.host,
            port: probe.port,
            fw: probe.fw,
            mode: probe.mode,
            busy: Boolean(probe.busy),
            rssi: probe.rssi,
            caps: probe.caps ?? []
        })),
        backupsCount,
        recentOutput: String(recentOutput ?? '').slice(-8192)
    };
}

function formatDiagnosticsMarkdown(report) {
    const lines = [
        '# MAGIC Probe Diagnostics Report',
        '',
        `- **Generated**: ${report.generatedAt}`,
        `- **Extension**: v${report.extensionVersion}`,
        `- **VS Code**: ${report.vscodeVersion}`,
        `- **Runtime**: Node ${report.nodeVersion} (${report.platform})`,
        `- **Workspace Trusted**: ${report.workspaceTrusted ? 'Yes' : 'No'}`,
        `- **Managed Backups**: ${report.backupsCount}`,
        '',
        '## Probe Configuration',
        '',
        '```json',
        JSON.stringify(report.settings, null, 2),
        '```',
        '',
        '## Environment Health',
        '',
        '| Check | Status | Detail |',
        '|---|---|---|',
        ...report.environmentHealth.map(item => `| ${item.label} | ${item.status} | ${item.detail} |`),
        '',
        '## Discovered LAN Probes',
        ''
    ];
    if (!report.discoveredProbes.length) {
        lines.push('_None discovered._');
    } else {
        for (const p of report.discoveredProbes) {
            lines.push(`- **${p.name}** (\`${p.id}\`) @ \`${p.host}:${p.port}\` — ${p.busy ? 'Busy' : 'Ready'}${p.rssi !== undefined ? `, ${p.rssi} dBm` : ''}, caps: \`${p.caps.join(', ') || 'none'}\``);
        }
    }
    if (report.recentOutput.trim()) {
        lines.push('', '## Recent Output Log', '', '```text', report.recentOutput.trim(), '```');
    }
    return lines.join('\n') + '\n';
}

module.exports = { escapeHtml, buildDiagnosticsReport, formatDiagnosticsMarkdown };
