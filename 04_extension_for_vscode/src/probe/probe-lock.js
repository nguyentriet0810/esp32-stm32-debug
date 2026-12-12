/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file probe-lock.js @brief Reserve a probe across local VS Code windows using OS-owned sockets. */
const net = require('node:net');
const crypto = require('node:crypto');

function lockIdentity(config) {
    if (typeof config?.probeId === 'string' && config.probeId.trim()) {
        return { key: `probe:${config.probeId.trim().toLowerCase()}`, label: config.probeId.trim() };
    }
    const endpoint = `${config.host.toLowerCase()}:${config.port}`;
    return { key: `endpoint:${endpoint}`, label: endpoint };
}

/**
 * @brief Reserve both the probe identity and its configured endpoint.
 * @param config Probe ID, host and GDB port.
 * @param namespace Prefix for isolating independent lock sets.
 * @returns A promise for an async release function. Rejects if a lease is unavailable.
 * @note Call release.claimEndpoint after discovery and await release in finally.
 */
async function acquireProbeLock(config, namespace = 'magic-probe') {
    const leases = new Map();
    let closed = false;
    const release = async () => {
        closed = true;
        await Promise.all([...leases.values()].map(unlock => unlock()));
    };
    // Keep old and new addresses locked until the operation ends, including DHCP changes.
    const claim = async identity => {
        if (closed) { throw new Error('Probe lease closed.'); }
        if (leases.has(identity.key)) { return; }
        const unlock = await acquireLease(identity, namespace);
        // Cancellation may have released the other leases while this bind was pending.
        if (closed) { await unlock(); throw new Error('Probe lease closed.'); }
        leases.set(identity.key, unlock);
    };
    release.claimEndpoint = endpoint => claim(lockIdentity({ host: endpoint.host, port: endpoint.port }));
    try {
        await claim(lockIdentity(config));
        await release.claimEndpoint(config);
        return release;
    } catch (error) {
        await release();
        throw error;
    }
}

async function acquireLease({ key, label }, namespace) {
    const hash = crypto.createHash('sha256').update(`${namespace}:${key}`).digest('hex');
    // A fixed-size name fits local socket limits. A loopback port collision fails closed.
    const address = process.platform === 'win32' ? `\\\\.\\pipe\\magic-probe-${hash}` :
        process.platform === 'linux' ? `\0magic-probe-${hash}` :
            { host: '127.0.0.1', port: 20000 + Number.parseInt(hash.slice(0, 8), 16) % 20000, exclusive: true };
    const server = net.createServer(socket => socket.destroy());
    await new Promise((resolve, reject) => {
        server.once('error', error => reject(new Error(
            `Probe ${label} is owned by another MAGIC operation or VS Code window (${error.code}).`)));
        server.listen(address, resolve);
    });
    server.on('error', () => {});
    // The lease alone must not keep the extension host alive.
    server.unref();
    let released = false;
    return async () => {
        if (released) { return; }
        released = true;
        await new Promise(resolve => server.close(resolve));
    };
}

module.exports = { lockIdentity, acquireProbeLock };
