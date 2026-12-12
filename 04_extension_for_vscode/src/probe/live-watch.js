/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file live-watch.js @brief Non-intrusive Live Watch NDJSON client over the shared Probe Transport abstraction. */
const { setTimeout: delay } = require('node:timers/promises');
const crypto = require('node:crypto');
const { StringDecoder } = require('node:string_decoder');
const { createTransport } = require('./transport');

const MAX_WATCH_ITEMS = 32;
const MAX_BATCH_BYTES = 1024;
const MAX_LINE_BYTES = 16384;
const RETRY_DELAYS_MS = [500, 1000, 2000];

const WATCH_TYPES = Object.freeze({
    uint8: { size: 1, decode: buf => String(buf.readUInt8(0)) },
    int8: { size: 1, decode: buf => String(buf.readInt8(0)) },
    uint16: { size: 2, decode: buf => String(buf.readUInt16LE(0)) },
    int16: { size: 2, decode: buf => String(buf.readInt16LE(0)) },
    uint32: { size: 4, decode: buf => String(buf.readUInt32LE(0)) },
    int32: { size: 4, decode: buf => String(buf.readInt32LE(0)) },
    float32: { size: 4, decode: buf => {
        const value = buf.readFloatLE(0);
        return Number.isFinite(value) ? Number(value.toFixed(4)).toString() : String(value);
    } },
    hex: { size: 4, decode: buf => {
        if ([1, 2, 4].includes(buf.length)) {
            return '0x' + Buffer.from(buf).reverse().toString('hex');
        }
        return [...buf].map(b => b.toString(16).padStart(2, '0')).join(' ');
    } }
});

function parseWatchAddress(input) {
    const text = String(input ?? '').trim();
    const value = /^0x[0-9a-fA-F]+$/.test(text) ? Number.parseInt(text.slice(2), 16) :
        /^\d+$/.test(text) ? Number.parseInt(text, 10) : NaN;
    if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) {
        throw new Error('Watch address must be a valid 32-bit hex (0x20000000) or decimal address.');
    }
    return value;
}

function decodeWatchValue(hexString, type, expectedSize) {
    const spec = WATCH_TYPES[type];
    if (!spec) { throw new Error(`Unsupported watch type: ${type}`); }
    if (typeof hexString !== 'string' || hexString.length !== expectedSize * 2 || !/^[0-9a-fA-F]+$/.test(hexString)) {
        throw new Error('Malformed hex data in Live Watch response.');
    }
    const buffer = Buffer.from(hexString, 'hex');
    return spec.decode(buffer);
}

class LiveWatchClient {
    constructor({ transportFactory = config => createTransport(config), onUpdate = () => {},
        onStatus = () => {}, onError = () => {}, onOutput = () => {} } = {}) {
        this.transportFactory = transportFactory;
        this.onUpdate = onUpdate;
        this.onStatus = onStatus;
        this.onError = onError;
        this.onOutput = onOutput;
        this.watches = [];
        this.running = false;
        this.suspended = false;
        this.savedStartOptions = undefined;
        this.rateHz = 5;
        this.status = 'Stopped';
        this.socket = undefined;
        this.buffer = '';
        this.decoder = new StringDecoder('utf8');
        this.pending = undefined;
        this.pollTimer = undefined;
        this.pollLoop = undefined;
        this.abort = undefined;
        this.lastSampleTs = undefined;
        this.lastEmittedStatus = undefined;
        this.lastEmittedRunning = undefined;
    }

    totalBatchBytes(extraSize = 0) {
        return this.watches.reduce((sum, item) => sum + item.size, 0) + extraSize;
    }

    addWatch({ name, address, type = 'uint32', size }) {
        if (this.watches.length >= MAX_WATCH_ITEMS) {
            throw new Error(`Live Watch supports at most ${MAX_WATCH_ITEMS} items.`);
        }
        const spec = WATCH_TYPES[type];
        if (!spec) { throw new Error(`Unsupported watch type: ${type}.`); }
        const parsedAddress = typeof address === 'number' ? parseWatchAddress(String(address)) : parseWatchAddress(address);
        const byteSize = size ?? spec.size;
        if (!Number.isInteger(byteSize) || byteSize < 1 || byteSize > 256) {
            throw new Error('Watch byte size must be an integer from 1 to 256.');
        }
        if (this.totalBatchBytes(byteSize) > MAX_BATCH_BYTES) {
            throw new Error(`Total Live Watch batch size cannot exceed ${MAX_BATCH_BYTES} bytes.`);
        }
        const label = String(name ?? '').trim() || `0x${parsedAddress.toString(16).padStart(8, '0')}`;
        const item = {
            id: crypto.randomUUID(),
            name: label,
            address: parsedAddress,
            type,
            size: byteSize,
            value: undefined,
            rawHex: undefined,
            updatedAt: undefined,
            error: undefined
        };
        this.watches.push(item);
        this.onUpdate(this.watches);
        return item;
    }

    updateWatchType(id, type) {
        const spec = WATCH_TYPES[type];
        if (!spec) { throw new Error(`Unsupported watch type: ${type}.`); }
        const item = this.watches.find(entry => entry.id === id);
        if (!item) { return undefined; }
        const nextSize = type === 'hex' ? item.size : spec.size;
        if (this.totalBatchBytes(nextSize - item.size) > MAX_BATCH_BYTES) {
            throw new Error(`Total Live Watch batch size cannot exceed ${MAX_BATCH_BYTES} bytes.`);
        }
        item.type = type;
        item.size = nextSize;
        if (item.rawHex && item.rawHex.length === item.size * 2) {
            item.value = decodeWatchValue(item.rawHex, item.type, item.size);
        } else {
            item.value = undefined;
        }
        this.onUpdate(this.watches);
        return item;
    }

    removeWatch(id) {
        const before = this.watches.length;
        this.watches = this.watches.filter(item => item.id !== id);
        if (this.watches.length !== before) { this.onUpdate(this.watches); }
    }

    // Persist watch definitions without carrying sampled values into the next session.
    exportWatches() {
        return this.watches.map(item => ({
            name: item.name,
            address: item.address,
            type: item.type,
            size: item.size
        }));
    }

    importWatches(entries) {
        if (!Array.isArray(entries)) { return 0; }
        let added = 0;
        for (const entry of entries) {
            if (!entry || typeof entry !== 'object') { continue; }
            try {
                this.addWatch({
                    name: entry.name,
                    address: entry.address,
                    type: entry.type,
                    size: entry.size
                });
                added++;
            } catch {
                // Keep loading valid watches even if one saved entry is unusable.
            }
        }
        return added;
    }

    setRateHz(rateHz) {
        if (!Number.isInteger(rateHz) || rateHz < 1 || rateHz > 20) {
            throw new Error('Live Watch rate must be an integer from 1 to 20 Hz.');
        }
        this.rateHz = rateHz;
        if (this.running) {
            this.setStatus(`Polling @ ${this.rateHz} Hz`);
            // Apply the new rate without waiting for the previous polling interval.
            if (this.pollTimer && this.pollLoop && !this.pending) {
                clearTimeout(this.pollTimer);
                const waitMs = Math.max(10, Math.round(1000 / this.rateHz));
                this.pollTimer = setTimeout(() => { void this.pollLoop(); }, waitMs);
                this.pollTimer.unref?.();
            }
        }
    }

    setStatus(text) {
        this.status = text;
        if (this.lastEmittedStatus === text && this.lastEmittedRunning === this.running) { return; }
        this.lastEmittedStatus = text;
        this.lastEmittedRunning = this.running;
        this.onStatus(text, this.running);
    }

    attachSocket(socket) {
        this.socket = socket;
        this.buffer = '';
        this.decoder = new StringDecoder('utf8');
        const current = fn => value => { if (this.socket === socket) { fn(value); } };
        socket.on('data', current(chunk => this.consume(chunk)));
        socket.on('error', current(error => this.handleDisconnect(error)));
        socket.on('close', current(() => this.handleDisconnect(new Error('Live Watch connection closed by probe.'))));
    }

    consume(chunk) {
        this.buffer += this.decoder.write(chunk);
        if (Buffer.byteLength(this.buffer, 'utf8') > MAX_LINE_BYTES) {
            this.handleDisconnect(new Error('Live Watch response exceeded 16 KiB limit.'));
            return;
        }
        let nl;
        while ((nl = this.buffer.indexOf('\n')) >= 0) {
            const line = this.buffer.slice(0, nl).trim();
            this.buffer = this.buffer.slice(nl + 1);
            if (!line || !this.pending) { continue; }
            try {
                this.pending.resolve(JSON.parse(line));
            } catch {
                this.pending.reject(new Error('Invalid JSON received from Live Watch channel.'));
            }
        }
    }

    handleDisconnect(error) {
        if (!this.socket) { return; }
        const socket = this.socket;
        this.socket = undefined;
        socket.destroy();
        clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
        this.pending?.reject(error);
        if (!this.running) { return; } // Initial ping or retry is owned by the caller.
        this.running = false;
        // Clear stale values before reconnecting so the UI cannot present them as fresh.
        for (const item of this.watches) {
            item.value = item.rawHex = item.updatedAt = undefined;
        }
        this.onUpdate(this.watches);
        this.onOutput(`\nLive Watch disconnected: ${error.message}\n`);
        if (this.config.probeId && this.retryCount < RETRY_DELAYS_MS.length) {
            void this.reconnect(this.abort.signal);
        } else {
            this.stop();
            this.onError(error);
        }
    }

    async reconnect(signal) {
        while (this.retryCount < RETRY_DELAYS_MS.length) {
            const wait = RETRY_DELAYS_MS[this.retryCount++];
            this.setStatus(`Reconnecting Live Watch (${this.retryCount}/${RETRY_DELAYS_MS.length})`);
            try {
                await delay(wait, undefined, { signal });
                await this.connectAndPoll(signal);
                return;
            } catch (error) {
                if (signal.aborted) { return; }
                this.socket?.destroy();
                this.socket = undefined;
                if (this.retryCount === RETRY_DELAYS_MS.length) {
                    this.stop();
                    this.onError(error);
                }
            }
        }
    }

    async request(payload, timeoutMs = 3000) {
        if (!this.socket || this.socket.destroyed) { throw new Error('Live Watch is not connected.'); }
        if (this.pending) { throw new Error('Concurrent Live Watch requests are not supported.'); }
        let request;
        try {
            return await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error('Live Watch request timed out.')), timeoutMs);
                timer.unref?.();
                this.pending = request = {
                    resolve: value => { clearTimeout(timer); resolve(value); },
                    reject: error => { clearTimeout(timer); reject(error); }
                };
                this.socket.write(JSON.stringify(payload) + '\n');
            });
        } finally {
            if (this.pending === request) { this.pending = undefined; }
        }
    }

    async pollOnce(timeoutMs = 3000) {
        if (!this.watches.length) { return []; }
        const snapshot = this.watches.map(({ id, type, size, address }) => ({ id, type, size, address }));
        const items = snapshot.map(item => ({ addr: item.address, len: item.size }));
        const socket = this.socket;
        const reply = await this.request({ op: 'read', items }, timeoutMs);
        // A watch can be edited or removed while its previous read is in flight.
        if (this.socket !== socket || snapshot.length !== this.watches.length || snapshot.some((w, i) => w.id !== this.watches[i]?.id ||
            w.type !== this.watches[i].type || w.size !== this.watches[i].size)) { return []; }
        if (!reply || typeof reply !== 'object') {
            throw new Error('Malformed Live Watch reply.');
        }
        if (!reply.ok) {
            if (reply.code === 'SWD_BUSY') {
                this.setStatus('SWD busy (retrying)');
                return snapshot;
            }
            throw new Error(reply.error || `Live Watch read failed (${reply.code ?? 'ERROR'}).`);
        }
        if (!Array.isArray(reply.data) || reply.data.length !== snapshot.length) {
            throw new Error('Live Watch response length did not match requested items.');
        }
        // A ping alone is not recovery if the subsequent RAM read keeps failing.
        this.retryCount = 0;
        const now = Date.now();
        this.lastSampleTs = reply.ts ?? now;
        for (let i = 0; i < snapshot.length; i++) {
            const watch = this.watches[i];
            const hex = reply.data[i];
            if (hex === null || hex === undefined) {
                watch.value = '<fault>';
                watch.rawHex = undefined;
                watch.error = 'Memory read fault';
            } else {
                try {
                    watch.value = decodeWatchValue(hex, watch.type, watch.size);
                    watch.rawHex = hex.toLowerCase();
                    watch.error = undefined;
                    watch.updatedAt = now;
                } catch (error) {
                    watch.value = '<invalid>';
                    watch.error = error.message;
                }
            }
        }
        if (this.running) { this.setStatus(`Polling @ ${this.rateHz} Hz`); }
        this.onUpdate(this.watches, now);
        return this.watches;
    }

    async start(config, { rateHz = this.rateHz, timeoutMs = 3000 } = {}) {
        if (this.abort) { return; }
        this.config = { ...config };
        this.retryCount = 0;
        this.suspended = false;
        this.savedStartOptions = { rateHz, timeoutMs };
        this.setRateHz(rateHz);
        this.abort = new AbortController();
        const signal = this.abort.signal;
        this.setStatus(`Connecting to ${config.host}:${config.liveWatchPort ?? 2024}...`);
        try {
            await this.connectAndPoll(signal);
        } catch (error) {
            if (signal.aborted) { return; }
            this.stop();
            throw error;
        }
    }

    async connectAndPoll(signal) {
        const { timeoutMs } = this.savedStartOptions;
        const config = this.config;
        const transport = this.transportFactory(config);
        const socket = await transport.connect(config, { signal, timeoutMs, channel: 'live' });
        if (signal.aborted) { socket.destroy(); signal.throwIfAborted(); }
        this.attachSocket(socket);
        const pong = await this.request({ op: 'ping' }, timeoutMs);
        signal.throwIfAborted();
        if (socket !== this.socket || !pong?.ok || pong.proto !== 1) {
            throw new Error('Endpoint did not answer Live Watch protocol v1 ping.');
        }
        this.running = true;
        this.setStatus(`Polling @ ${this.rateHz} Hz`);
        this.onOutput(`\nLive Watch connected to ${socket.remoteAddress}:${socket.remotePort} (${this.rateHz} Hz).\n`);
        const loop = async () => {
            if (socket !== this.socket || signal.aborted) { return; }
            this.pollTimer = undefined;
            const started = Date.now();
            try {
                await this.pollOnce(timeoutMs);
            } catch (error) {
                if (socket === this.socket) { this.handleDisconnect(error); }
                return;
            }
            if (socket !== this.socket || signal.aborted) { return; }
            const waitMs = Math.max(10, Math.round(1000 / this.rateHz) - (Date.now() - started));
            this.pollTimer = setTimeout(() => { void loop(); }, waitMs);
            this.pollTimer.unref?.();
        };
        this.pollLoop = loop;
        await loop();
    }

    // Pause sampling for probe operations without triggering network recovery.
    suspend(reason = 'Paused (probe busy)') {
        if (!this.abort) { return false; }
        this.suspended = true;
        this.running = false;
        clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
        this.pollLoop = undefined;
        this.abort?.abort();
        this.abort = undefined;
        this.pending?.reject(new Error('Live Watch paused for probe operation.'));
        this.pending = undefined;
        if (this.socket) {
            const s = this.socket;
            this.socket = undefined;
            s.destroy();
        }
        this.setStatus(reason);
        this.onOutput(`\nLive Watch paused: ${reason}.\n`);
        return true;
    }

    // A manual Stop during programming must override automatic resume.
    async resume(config) {
        if (!this.suspended || this.running) { return false; }
        const opts = this.savedStartOptions ?? { rateHz: this.rateHz, timeoutMs: 3000 };
        this.suspended = false;
        try {
            await this.start(config, { rateHz: this.rateHz, timeoutMs: opts.timeoutMs });
            return true;
        } catch (error) {
            this.onOutput(`\nLive Watch auto-resume skipped: ${error.message}\n`);
            return false;
        }
    }

    get active() { return Boolean(this.abort); }

    stop() {
        this.suspended = false;
        this.running = false;
        clearTimeout(this.pollTimer);
        this.pollTimer = undefined;
        this.pollLoop = undefined;
        this.abort?.abort();
        this.abort = undefined;
        this.pending?.reject(new Error('Live Watch stopped.'));
        this.pending = undefined;
        if (this.socket) {
            const s = this.socket;
            this.socket = undefined;
            s.destroy();
        }
        this.setStatus('Stopped');
    }
}

module.exports = {
    MAX_WATCH_ITEMS,
    MAX_BATCH_BYTES,
    WATCH_TYPES,
    parseWatchAddress,
    decodeWatchValue,
    LiveWatchClient
};
