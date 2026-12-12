/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file discovery.js @brief Zero-dependency LAN UDP auto-discovery for MAGIC probes (Protocol v1). */
const dgram = require('node:dgram');
const os = require('node:os');

const DISCOVERY_REQUEST = Buffer.from('MAGIC_DISCOVER_V1', 'utf8');
const DEFAULT_DISCOVERY_PORT = 2023;
const MAX_RESPONSE_BYTES = 512;
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

function ipv4ToInt(address) {
    const parts = address.split('.').map(Number);
    if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
        return undefined;
    }
    return (((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0);
}

function intToIpv4(value) {
    return `${(value >>> 24) & 255}.${(value >>> 16) & 255}.${(value >>> 8) & 255}.${value & 255}`;
}

// Send on each IPv4 subnet because a single broadcast may use the wrong adapter.
function computeBroadcastAddresses(interfaces = os.networkInterfaces()) {
    const targets = new Set();
    for (const entries of Object.values(interfaces ?? {})) {
        for (const entry of entries ?? []) {
            if (!entry || entry.internal || (entry.family !== 'IPv4' && entry.family !== 4)) { continue; }
            const ip = ipv4ToInt(entry.address);
            const mask = ipv4ToInt(entry.netmask);
            if (ip === undefined || mask === undefined) { continue; }
            const broadcast = ((ip | (~mask >>> 0)) >>> 0);
            targets.add(intToIpv4(broadcast));
        }
    }
    targets.add('255.255.255.255');
    return [...targets];
}

/**
 * @brief Validate a LAN reply before using it to open a connection.
 * @param message Raw UDP datagram.
 * @param remoteAddress Source address reported by the socket.
 * @returns A normalized probe or undefined for an invalid reply.
 */
function parseDiscoveryReply(message, remoteAddress) {
    if (!Buffer.isBuffer(message) || message.length === 0 || message.length > MAX_RESPONSE_BYTES) {
        return undefined;
    }
    if (typeof remoteAddress !== 'string' || !/^[a-zA-Z0-9.:-]+$/.test(remoteAddress)) {
        return undefined;
    }
    let payload;
    try { payload = JSON.parse(message.toString('utf8')); }
    catch { return undefined; }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) { return undefined; }
    if (payload.proto !== 1) { return undefined; }
    if (typeof payload.id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9-]{2,31}$/.test(payload.id)) {
        return undefined;
    }
    if (typeof payload.name !== 'string' || !payload.name.trim() || payload.name.length > 48 || CONTROL_CHARS.test(payload.name)) {
        return undefined;
    }
    if (!Number.isInteger(payload.port) || payload.port < 1 || payload.port > 65535) {
        return undefined;
    }
    if (typeof payload.busy !== 'boolean') { return undefined; }

    let fw;
    if (payload.fw !== undefined) {
        if (typeof payload.fw !== 'string' || payload.fw.length > 32 || CONTROL_CHARS.test(payload.fw)) { return undefined; }
        fw = payload.fw.trim() || undefined;
    }
    let mode;
    if (payload.mode !== undefined) {
        if (!['ap', 'sta', 'apsta'].includes(payload.mode)) { return undefined; }
        mode = payload.mode;
    }
    let rssi;
    if (payload.rssi !== undefined) {
        if (!Number.isInteger(payload.rssi) || payload.rssi < -120 || payload.rssi > 0) { return undefined; }
        rssi = payload.rssi;
    }
    let caps = [];
    if (payload.caps !== undefined) {
        if (!Array.isArray(payload.caps) || payload.caps.length > 16 ||
            payload.caps.some(item => typeof item !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/i.test(item))) {
            return undefined;
        }
        caps = [...new Set(payload.caps.map(item => item.toLowerCase()))];
    }
    let liveWatchPort;
    if (payload.liveWatchPort !== undefined) {
        if (!Number.isInteger(payload.liveWatchPort) || payload.liveWatchPort < 1 || payload.liveWatchPort > 65535) {
            return undefined;
        }
        liveWatchPort = payload.liveWatchPort;
    }

    return {
        id: payload.id.toLowerCase(),
        name: payload.name.trim(),
        host: remoteAddress,
        port: payload.port,
        fw,
        mode,
        busy: payload.busy,
        rssi,
        caps,
        liveWatchPort,
        lastSeen: Date.now()
    };
}

function sortProbes(probes) {
    return [...probes].sort((a, b) => {
        if (a.busy !== b.busy) { return a.busy ? 1 : -1; }
        const rssiA = a.rssi ?? -999;
        const rssiB = b.rssi ?? -999;
        if (rssiA !== rssiB) { return rssiB - rssiA; }
        return a.name.localeCompare(b.name);
    });
}

// A targeted lookup can finish on a matching ID. A full scan waits for other probes.
function discoverProbes({
    port = DEFAULT_DISCOVERY_PORT,
    timeoutMs = 800,
    targets = computeBroadcastAddresses(),
    probeId = '',
    signal = undefined
} = {}) {
    const wantedId = typeof probeId === 'string' ? probeId.trim().toLowerCase() : '';
    return new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(new Error('LAN discovery cancelled.')); return; }
        const found = new Map();
        const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
        let finished = false;
        let retryTimer;
        let deadlineTimer;

        const finish = error => {
            if (finished) { return; }
            finished = true;
            clearTimeout(retryTimer);
            clearTimeout(deadlineTimer);
            signal?.removeEventListener('abort', onAbort);
            socket.close(() => {
                if (error) { reject(error); return; }
                const list = sortProbes(found.values());
                resolve(wantedId ? list.filter(item => item.id === wantedId) : list);
            });
        };
        const onAbort = () => finish(new Error('LAN discovery cancelled.'));
        signal?.addEventListener('abort', onAbort, { once: true });

        const broadcastAll = () => {
            if (finished) { return; }
            for (const address of targets) {
                socket.send(DISCOVERY_REQUEST, port, address, () => {});
            }
        };

        socket.on('error', error => finish(error));
        socket.on('message', (message, rinfo) => {
            const probe = parseDiscoveryReply(message, rinfo.address);
            if (!probe) { return; }
            found.set(probe.id, probe);
            if (wantedId && probe.id === wantedId) { finish(); }
        });

        socket.bind(0, () => {
            if (finished) { return; }
            try { socket.setBroadcast(true); }
            catch { /* Some virtual adapters disallow broadcast; unicast targets in tests still work. */ }
            broadcastAll();
            const retryDelay = Math.min(200, Math.floor(timeoutMs / 3));
            if (retryDelay >= 30) {
                retryTimer = setTimeout(broadcastAll, retryDelay);
                retryTimer.unref?.();
            }
            deadlineTimer = setTimeout(() => finish(), timeoutMs);
            deadlineTimer.unref?.();
        });
    });
}

module.exports = {
    DISCOVERY_REQUEST,
    DEFAULT_DISCOVERY_PORT,
    MAX_RESPONSE_BYTES,
    computeBroadcastAddresses,
    parseDiscoveryReply,
    sortProbes,
    discoverProbes
};
