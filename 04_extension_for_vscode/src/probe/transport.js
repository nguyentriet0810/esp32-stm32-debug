/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file transport.js @brief Resolve LAN endpoints and bridge batch GDB jobs through a local socket. */
const net = require('node:net');

const { discoverProbes, computeBroadcastAddresses } = require('./discovery');
const { setTimeout: delay } = require('node:timers/promises');

function formatNetworkError(error, endpoint) {
    const code = error?.code;
    if (code === 'ECONNREFUSED') {
        return `Connection refused by ${endpoint}. Verify the probe is powered on and its GDB TCP server is listening.`;
    }
    if (code === 'ETIMEDOUT') {
        return `Timed out connecting to ${endpoint}. Check Wi-Fi connectivity, router AP/Client Isolation, firewall, and probe IP.`;
    }
    if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') {
        return `Network unreachable for ${endpoint}. Ensure the PC and probe are on the same LAN subnet.`;
    }
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
        return `Could not resolve probe host for ${endpoint}. Check mDNS/DNS or enter the probe IPv4 address.`;
    }
    if (code === 'ECONNRESET') {
        return `Connection reset by ${endpoint}. Another debugger or PC may already be using this probe.`;
    }
    return error?.message ?? `Could not connect to ${endpoint}.`;
}

// A cached IP is a unicast hint only. DHCP can reassign a reachable address to another board.
class LanTcpTransport {
    constructor({ keepAliveMs = 1000, discover = discoverProbes, onEndpointUpdated = undefined, onVerified = undefined,
        onOutput = () => {}, discoveryTimeoutMs = 600,
        cacheTtlMs = 5 * 60 * 1000 } = {}) {
        this.name = 'lan-tcp';
        this.keepAliveMs = keepAliveMs;
        this.discover = discover;
        this.onEndpointUpdated = onEndpointUpdated;
        this.onOutput = onOutput;
        this.onVerified = onVerified;
        this.discoveryTimeoutMs = discoveryTimeoutMs;
        this.cacheTtlMs = cacheTtlMs;
        this.resolvedEndpoints = new Map();
    }

    openSocket(host, port, { signal, timeoutMs }) {
        const endpoint = `${host}:${port}`;
        return new Promise((resolve, reject) => {
            if (signal?.aborted) {
                reject(new Error('Probe connection cancelled.'));
                return;
            }
            const socket = net.createConnection({ host, port });
            let settled = false;
            const cleanup = () => {
                clearTimeout(timer);
                signal?.removeEventListener('abort', onAbort);
                socket.off('connect', onConnect);
                socket.off('error', onError);
                socket.off('close', onClose);
            };
            const fail = (message, code) => {
                if (settled) { return; }
                settled = true;
                cleanup();
                socket.destroy();
                const wrapped = new Error(message);
                if (code) { wrapped.code = code; }
                reject(wrapped);
            };
            const onAbort = () => fail('Probe connection cancelled.', 'ABORT_ERR');
            const onError = error => fail(formatNetworkError(error, endpoint), error?.code);
            const onClose = () => fail(`Probe connection closed before handshake (${endpoint}).`, 'ECONNRESET');
            const onConnect = () => {
                if (settled) { return; }
                settled = true;
                cleanup();
                socket.setNoDelay(true);
                socket.setKeepAlive(true, this.keepAliveMs);
                resolve(socket);
            };
            const timer = setTimeout(() => {
                fail(formatNetworkError({ code: 'ETIMEDOUT' }, endpoint), 'ETIMEDOUT');
            }, timeoutMs);
            timer.unref?.();
            signal?.addEventListener('abort', onAbort, { once: true });
            socket.once('connect', onConnect);
            socket.once('error', onError);
            socket.once('close', onClose);
        });
    }

    async locate(config, signal, channel) {
        const { probeId, discoveryPort = 2023 } = config;
        const cached = this.resolvedEndpoints.get(probeId);
        const hint = cached && Date.now() - cached.at < this.cacheTtlMs ? cached.host : config.host;
        const lookup = async (targets, timeoutMs) => {
            const replies = await this.discover({ port: discoveryPort, probeId, timeoutMs, targets, signal });
            return replies.find(p => p.id === probeId);
        };
        let found = await lookup([hint], Math.min(250, this.discoveryTimeoutMs));
        if (!found) {
            this.onOutput(`Probe '${probeId}' not confirmed at ${hint}. Searching LAN...\n`);
            found = await lookup(computeBroadcastAddresses(), this.discoveryTimeoutMs);
        }
        // Allow the previous batch GDB connection to drain before reporting contention.
        if (found?.busy && channel === 'gdb') {
            await delay(210, undefined, { signal });
            found = await lookup([found.host], this.discoveryTimeoutMs);
        }
        if (!found) {
            this.resolvedEndpoints.delete(probeId);
            throw new Error(`Cannot verify probe '${probeId}' on LAN (UDP ${discoveryPort}). Check Wi-Fi and run Scan LAN.`);
        }
        if (channel === 'gdb' && found.busy) {
            throw new Error(`Probe '${found.name}' (${found.host}:${found.port}) is currently busy with another debugger or PC.`);
        }
        if (channel === 'live' && found.caps?.length && !found.caps.includes('live-watch')) {
            throw new Error(`Probe '${probeId}' does not advertise Live Watch.`);
        }
        return found;
    }

    // Live Watch and GDB share a probe ID but can move to different TCP ports.
    async connect(config, { signal, timeoutMs = (config.remoteTimeoutSeconds ?? 15) * 1000, channel = 'gdb' } = {}) {
        const live = channel === 'live';
        const port = live ? config.liveWatchPort ?? 2024 : config.port;
        if (!config.probeId) { return this.openSocket(config.host, port, { signal, timeoutMs }); }

        const found = await this.locate(config, signal, channel);
        signal?.throwIfAborted();
        if (!live) { await this.onVerified?.(found); }
        const previous = this.resolvedEndpoints.get(config.probeId);
        const changed = found.host !== config.host || found.port !== config.port ||
            (found.liveWatchPort && found.liveWatchPort !== config.liveWatchPort);
        if (changed && (previous?.host !== found.host || previous?.port !== found.port ||
            previous?.liveWatchPort !== found.liveWatchPort)) {
            this.onOutput(`Verified '${found.id}' at ${found.host}:${found.port}.\n`);
            await this.onEndpointUpdated?.(found);
        }
        this.resolvedEndpoints.set(config.probeId, { ...found, at: Date.now() });
        return this.openSocket(found.host, live ? found.liveWatchPort ?? port : found.port, { signal, timeoutMs });
    }
}

function createTransport(config = {}, options = {}) {
    const mode = config.connectionMode ?? 'lan';
    if (mode === 'lan' || mode === 'auto' || mode === 'manual') {
        return new LanTcpTransport(options);
    }
    throw new Error(`Unsupported connection mode: ${mode}.`);
}

/**
 * @brief Give batch GDB a local port while the transport verifies the probe.
 * @param config Probe endpoint and identity settings.
 * @param options Transport, timeout in milliseconds, cancellation and logging.
 * @returns A promise for the listening port, last transport error and close method.
 * @note Close the bridge when the job exits, including on cancellation.
 */
async function createLocalBridge(config, { transport = createTransport(config), signal,
    timeoutMs = (config.remoteTimeoutSeconds ?? 15) * 1000, onOutput = () => {} } = {}) {
    let closed = false;
    let lastError;
    const sockets = new Set();

    const server = net.createServer(local => {
        if (closed) { local.destroy(); return; }
        sockets.add(local);
        local.on('close', () => sockets.delete(local));
        local.on('error', error => {
            if (!closed) { lastError ??= error; }
            local.destroy();
        });
        local.pause();
        local.setNoDelay(true);
        const bridgeAbort = new AbortController();
        const forwardAbort = () => bridgeAbort.abort();
        signal?.addEventListener('abort', forwardAbort, { once: true });
        local.once('close', forwardAbort);

        void (async () => {
            try {
                const remote = await transport.connect(config, { signal: bridgeAbort.signal, timeoutMs });
                if (closed || local.destroyed) { remote.destroy(); return; }
                remote.setNoDelay?.(true);
                const activeEndpoint = remote.remoteAddress && remote.remotePort
                    ? `${remote.remoteAddress}:${remote.remotePort}`
                    : `${config.host}:${config.port}`;
                sockets.add(remote);
                remote.on('close', () => sockets.delete(remote));
                const onPairError = error => {
                    if (!closed && !lastError) {
                        lastError = new Error(formatNetworkError(error, activeEndpoint));
                    }
                    local.destroy();
                    remote.destroy();
                };
                remote.on('error', onPairError);
                local.on('close', () => remote.destroy());
                remote.on('close', () => local.destroy());
                local.pipe(remote);
                remote.pipe(local);
                local.resume();
            } catch (error) {
                if (!closed) {
                    lastError = error;
                    onOutput(`\nMAGIC transport: ${error.message}\n`);
                }
                local.destroy();
            } finally {
                signal?.removeEventListener('abort', forwardAbort);
            }
        })();
    });

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', reject);
            resolve();
        });
    });

    return {
        port: server.address().port,
        get lastError() { return lastError; },
        async close() {
            if (closed) { return; }
            closed = true;
            for (const socket of sockets) { socket.destroy(); }
            sockets.clear();
            await new Promise(resolve => server.close(() => resolve()));
        }
    };
}

module.exports = { formatNetworkError, LanTcpTransport, createTransport, createLocalBridge };
