/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file plotter-data.js @brief Keep a bounded history of Live Watch samples for plotting and CSV export. */

const CHANNEL_COLORS = Object.freeze([
    '#38bdf8', '#f97316', '#4ade80', '#f472b6',
    '#facc15', '#a78bfa', '#2dd4bf', '#fb7185'
]);

function parseNumericWatchValue(watch) {
    if (!watch || watch.error || watch.value === undefined || watch.value === null) { return undefined; }
    const text = String(watch.value).trim();
    if (!text) { return undefined; }
    const num = /^0x[0-9a-fA-F]+$/.test(text) ? Number.parseInt(text.slice(2), 16) : Number(text);
    return Number.isFinite(num) ? num : undefined;
}

// Protect text labels from spreadsheet formula evaluation while keeping negative numbers numeric.
function escapeCsvCell(value) {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(?:\.\d+)?$/.test(text)) {
        text = `'${text}`;
    }
    if (/[",\r\n]/.test(text)) {
        return `"${text.replaceAll('"', '""')}"`;
    }
    return text;
}

class PlotterBuffer {
    constructor({ maxPoints = 600 } = {}) {
        this.maxPoints = maxPoints;
        this.channels = new Map();
        this.samples = [];
        this.startedAt = undefined;
    }

    syncChannels(watches) {
        const activeIds = new Set();
        let colorIdx = this.channels.size;
        for (const watch of watches) {
            activeIds.add(watch.id);
            const existing = this.channels.get(watch.id);
            if (existing) {
                // An address or type change makes earlier values incomparable.
                if (existing.type !== watch.type || existing.address !== watch.address) {
                    for (const sample of this.samples) { delete sample.values[watch.id]; }
                }
                existing.name = watch.name;
                existing.type = watch.type;
                existing.address = watch.address;
            } else {
                this.channels.set(watch.id, {
                    id: watch.id,
                    name: watch.name,
                    type: watch.type,
                    address: watch.address,
                    color: CHANNEL_COLORS[colorIdx++ % CHANNEL_COLORS.length]
                });
            }
        }
        for (const id of [...this.channels.keys()]) {
            if (!activeIds.has(id)) { this.channels.delete(id); }
        }
    }

    record(watches, timestamp = Date.now()) {
        this.syncChannels(watches);
        const values = {};
        for (const watch of watches) {
            const num = parseNumericWatchValue(watch);
            if (num === undefined) { continue; }
            values[watch.id] = num;
        }
        if (!watches.length) { return undefined; }
        this.startedAt ??= timestamp;
        const sample = { ts: timestamp, values };
        this.samples.push(sample);
        if (this.samples.length > this.maxPoints) {
            this.samples.splice(0, this.samples.length - this.maxPoints);
        }
        return sample;
    }

    // An empty sample breaks the plotted line across a disconnect.
    markGap(timestamp = Date.now()) {
        if (!Object.keys(this.samples.at(-1)?.values ?? {}).length) { return; }
        this.samples.push({ ts: timestamp, values: {} });
        if (this.samples.length > this.maxPoints) { this.samples.shift(); }
    }

    clear() {
        this.samples = [];
        this.startedAt = undefined;
    }

    snapshot(windowMs = 30000) {
        // Anchor the window to the latest sample so a paused trace stays visible.
        const latest = this.samples.at(-1)?.ts ?? Date.now();
        const cutoff = latest - windowMs;
        const points = this.samples.filter(s => s.ts >= cutoff);
        const channels = [...this.channels.values()].map(ch => {
            let min, max, sum = 0, count = 0;
            for (const point of points) {
                const v = point.values[ch.id];
                if (v === undefined) { continue; }
                min = min === undefined ? v : Math.min(min, v);
                max = max === undefined ? v : Math.max(max, v);
                sum += v;
                count++;
            }
            return { ...ch, min, max, count, avg: count ? Number((sum / count).toFixed(4)) : undefined,
                last: points.at(-1)?.values[ch.id] };
        });
        return { channels, points, windowMs, latestTs: latest, totalSamples: this.samples.length };
    }

    toCsv() {
        const channels = [...this.channels.values()];
        const header = ['timestamp_iso', 'elapsed_ms', ...channels.map(ch => `${ch.name} (${ch.type})`)];
        const rows = [header.map(escapeCsvCell).join(',')];
        const origin = this.samples[0]?.ts ?? 0;
        for (const sample of this.samples) {
            const cells = [
                new Date(sample.ts).toISOString(),
                sample.ts - origin,
                ...channels.map(ch => sample.values[ch.id] ?? '')
            ];
            rows.push(cells.map(escapeCsvCell).join(','));
        }
        return rows.join('\n') + '\n';
    }
}

module.exports = { CHANNEL_COLORS, parseNumericWatchValue, escapeCsvCell, PlotterBuffer };
