/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file probe-service.js @brief PC-side probe workflows, exclusive ownership and flash backups. */
const fs = require('node:fs/promises');
const path = require('node:path');
const { validateSettings, requireFile } = require('../core/config');
const { parseElf, validateTargetImage, verifyReadback, FLASH_BASE } = require('../core/elf');
const workflows = require('./workflows');
const { runGdb } = require('./gdb');
const { createTransport, createLocalBridge } = require('./transport');
const { probeCheckConnection, probeScanTargets, probeResetTarget, probeInspectTarget } = require('./rsp');
const { assertTargetFlashable } = require('./target-info');
const { identity, assertSameTarget, saveManifest, readBackup, backupImage } = require('../core/backup');

function checkCancellation(signal) {
    if (signal.aborted) { throw new Error('Operation cancelled.'); }
}

class ProbeService {
    constructor({ storage, onBackup = () => {}, onOutput = () => {}, onBusy = () => {}, runner = runGdb, transport = undefined }) {
        this.storage = storage;
        this.onBackup = onBackup;
        this.onOutput = onOutput;
        this.onBusy = onBusy;
        this.runner = runner;
        this.transport = transport;
        this.busy = undefined;
        this.abortController = undefined;
    }

    // Nested steps share the same cancellation signal and must not acquire a second job slot.
    async exclusive(label, action) {
        if (this.busy) { throw new Error(`Probe is busy: ${this.busy}. Wait for it to finish.`); }
        this.busy = label;
        this.abortController = new AbortController();
        this.onBusy(label);
        try { return await action(this.abortController.signal); }
        finally {
            this.busy = undefined;
            this.abortController = undefined;
            this.onBusy(undefined);
        }
    }

    cancel() { this.abortController?.abort(); }

    usesTransport() {
        return Boolean(this.transport) || this.runner === runGdb;
    }

    // Isolate command files and readback data from earlier runs.
    async jobDirectory() {
        const parent = path.join(this.storage, 'jobs');
        await fs.mkdir(parent, { recursive: true });
        return fs.mkdtemp(path.join(parent, 'probe-'));
    }

    settings(options) {
        const config = validateSettings(options);
        const gdbPath = requireFile(options.gdbPath);
        return { ...config, gdbPath };
    }

    async execute(config, scriptOrBuilder, signal, directory, logPrefix = '') {
        checkCancellation(signal);
        const folder = directory ?? await this.jobDirectory();
        this.onOutput(`\n--- ${config.host}:${config.port} / ${this.busy} ---\n`);
        if (!this.usesTransport()) {
            const script = typeof scriptOrBuilder === 'function' ? scriptOrBuilder(config) : scriptOrBuilder;
            return this.runner({ executable: config.gdbPath, script, directory: folder,
                timeoutMs: config.operationTimeoutSeconds * 1000, signal, onOutput: this.onOutput, logPrefix });
        }
        const transport = this.transport ?? createTransport(config);
        const bridge = await createLocalBridge(config, {
            transport, signal, timeoutMs: config.remoteTimeoutSeconds * 1000, onOutput: this.onOutput
        });
        try {
            const localConfig = { ...config, host: '127.0.0.1', port: bridge.port };
            const script = typeof scriptOrBuilder === 'function' ? scriptOrBuilder(localConfig) : scriptOrBuilder;
            return await this.runner({ executable: config.gdbPath, script, directory: folder,
                timeoutMs: config.operationTimeoutSeconds * 1000, signal, onOutput: this.onOutput, logPrefix });
        } catch (error) {
            // Prefer the transport error when GDB only reports a closed loopback connection.
            if (bridge.lastError && !signal.aborted) { throw bridge.lastError; }
            throw error;
        } finally {
            await bridge.close();
        }
    }

    checkConnection(options) {
        return this.exclusive('Checking connection', async signal => {
            if (this.usesTransport()) {
                const config = validateSettings(options);
                this.onOutput(`\n--- ${config.host}:${config.port} / ${this.busy} ---\n`);
                const result = await probeCheckConnection(config, {
                    signal, onOutput: this.onOutput, transport: this.transport ?? createTransport(config)
                });
                this.onOutput(`Connected in ${result.latencyMs} ms (${result.version}).\n`);
                return result;
            }
            const config = this.settings(options);
            const result = await this.execute(config, endpoint => workflows.checkCommands(endpoint), signal);
            if (!result.output.includes('MAGIC_CONNECTION_OK') || !result.output.includes('Black Magic Probe')) {
                throw new Error('The endpoint did not identify as a Black Magic Debug probe.');
            }
            return { endpoint: `${config.host}:${config.port}`, output: result.output };
        });
    }

    scan(options) {
        return this.exclusive('Scanning SWD', async signal => {
            if (this.usesTransport()) {
                const config = validateSettings(options);
                this.onOutput(`\n--- ${config.host}:${config.port} / ${this.busy} ---\n`);
                const result = await probeScanTargets(config, {
                    signal, onOutput: this.onOutput, transport: this.transport ?? createTransport(config)
                });
                this.onOutput(`SWD scan completed in ${result.latencyMs} ms (${result.targets.length} target(s)).\n`);
                return result.targets;
            }
            const config = this.settings(options);
            const result = await this.execute(config, endpoint => workflows.scanCommands(endpoint), signal);
            return workflows.parseScan(result.output);
        });
    }

    resetTarget(options) {
        return this.exclusive('Resetting MCU', async signal => {
            const config = validateSettings(options);
            this.onOutput(`\n--- ${config.host}:${config.port} / ${this.busy} ---\n`);
            const result = await probeResetTarget(config, {
                signal, onOutput: this.onOutput, transport: this.transport ?? createTransport(config)
            });
            this.onOutput(`Target '${result.driver}' reset and resumed in ${result.latencyMs} ms.\n`);
            return result;
        });
    }

    // A missing memory map permits batch inspection. A malformed reply must abort the job.
    async inspectInternal(config, signal) {
        if (this.usesTransport()) {
            const auto = await probeInspectTarget(config, {
                signal, onOutput: this.onOutput, transport: this.transport ?? createTransport(config)
            });
            if (auto) {
                const tierLabel = auto.uid ? `UID=${auto.uid} (${auto.uidFormat})` : `uid=${auto.uidStatus}`;
                const boundText = auto.flashBytes === 0
                    ? 'no internal flash'
                    : (auto.flashSignatureKiB && auto.flashMapKiB !== auto.flashKiB
                        ? `${auto.flashKiB} KiB verified (map ${auto.flashMapKiB} KiB)`
                        : `${auto.flashKiB} KiB`);
                const modeTag = auto.magicInfoMode && auto.magicInfoMode !== 'none'
                    ? `${auto.source}:${auto.magicInfoMode}`
                    : auto.source;
                const flashAddrText = auto.flashBytes > 0 ? ` @ 0x${auto.flashStart.toString(16).padStart(8, '0')}` : '';
                const errText = auto.error ? ` · error=${auto.error}` : '';
                this.onOutput(`Target [${modeTag}]: ${auto.driver} · ${boundText}${flashAddrText} · map=${auto.mapValid} · flash=${auto.canFlash} · ${tierLabel}${errText}\n`);
                return auto;
            }
        }
        const gdbConfig = config.gdbPath ? config : this.settings(config);
        const result = await this.execute(gdbConfig, endpoint => workflows.inspectCommands(endpoint), signal);
        return workflows.parseInspection(result.output);
    }

    inspect(options) {
        return this.exclusive('Inspecting target', async signal => {
            if (this.usesTransport()) {
                const config = validateSettings(options);
                const merged = options.gdbPath ? { ...config, gdbPath: requireFile(options.gdbPath) } : config;
                return this.inspectInternal(merged, signal);
            }
            return this.inspectInternal(this.settings(options), signal);
        });
    }

    // Build a reviewable plan here. Programming starts only when the caller submits it.
    prepareFlash(options, elfPath) {
        return this.exclusive('Preparing flash', async signal => {
            const config = this.settings(options);
            requireFile(elfPath);
            const rawElf = await fs.readFile(elfPath);
            const target = await this.inspectInternal(config, signal);
            assertTargetFlashable(target);
            const flashBase = target.flashStart ?? FLASH_BASE;
            const flashBytes = target.flashBytes ?? target.flashKiB * 1024;
            const image = parseElf(rawElf, {
                flashBase,
                flashOffset: config.flashOffset,
                flashEnd: flashBase + Math.max(0x00200000, flashBytes)
            });
            const profile = validateTargetImage(image, target);
            identity(target);
            return { elfPath, image, target, profile, config };
        });
    }

    async backupInternal(config, target, signal, reason) {
        assertTargetFlashable(target);
        identity(target);
        checkCancellation(signal);
        const backupFolder = path.join(this.storage, 'backups');
        await fs.mkdir(backupFolder, { recursive: true });
        const stamp = new Date().toISOString().replaceAll(':', '-');
        // GDB dump needs unquoted safe basenames; keep its cwd in the backup folder.
        const directory = await fs.mkdtemp(path.join(backupFolder, `stm32-${stamp}-`));
        const backupPath = path.join(directory, 'backup.bin');
        this.onOutput(`Backup path: ${backupPath}\n`);
        try {
            const result = await this.execute(config, endpoint => workflows.backupCommands(endpoint, target, backupPath),
                signal, directory, 'backup-');
            checkCancellation(signal);
            if (!result.output.includes('MAGIC_BACKUP_OK')) { throw new Error('Flash backup did not complete.'); }
            const bytes = await fs.readFile(backupPath);
            const saved = await saveManifest(directory, bytes, target, reason);
            this.onOutput(`Verified backup manifest: ${saved.manifestPath}\n`);
            this.onBackup(saved);
            return { directory, backupPath, target, ...saved };
        } catch (error) {
            error.message += ` Backup location: ${backupPath}`;
            throw error;
        }
    }

    createBackup(options) {
        return this.exclusive('Backing up STM32 flash', async signal => {
            const config = this.settings(options);
            const target = await this.inspectInternal(config, signal);
            return this.backupInternal(config, target, signal, 'manual');
        });
    }

    async programInternal(config, image, target, signal, reason) {
        // The raw dump and its checked manifest must exist before the first load.
        const backup = await this.backupInternal(config, target, signal, reason);
        try {
            checkCancellation(signal);
            const files = { elf: path.join(backup.directory, 'image.elf'),
                readback: path.join(backup.directory, 'readback.bin') };
            await fs.writeFile(files.elf, image.buffer, { mode: 0o600 });
            const result = await this.execute(config, endpoint => workflows.flashCommands(endpoint, image, target, files),
                signal, backup.directory, 'program-');
            checkCancellation(signal);
            if (!result.output.includes('MAGIC_FLASH_DONE')) { throw new Error('Flash workflow did not complete.'); }
            // A successful GDB exit cannot prove that the target contains the requested bytes.
            verifyReadback(image, await fs.readFile(files.readback));
            return { ...backup, loadBytes: image.loadBytes, sha256: image.sha256 };
        } catch (error) {
            error.message += ` Recovery backup: ${backup.manifestPath}`;
            throw error;
        }
    }

    // A project build can replace the reviewed ELF while the user is confirming the write.
    flash(plan) {
        return this.exclusive('Flashing ELF', async signal => {
            const config = this.settings(plan.config);
            const flashBase = plan.target.flashStart ?? FLASH_BASE;
            const flashBytes = plan.target.flashBytes ?? plan.target.flashKiB * 1024;
            const image = parseElf(await fs.readFile(plan.elfPath), {
                flashBase,
                flashOffset: config.flashOffset,
                flashEnd: flashBase + Math.max(0x00200000, flashBytes)
            });
            validateTargetImage(image, plan.target);
            if (image.sha256 !== plan.image.sha256) { throw new Error('ELF changed after review; select it again.'); }
            return this.programInternal(config, image, plan.target, signal, 'before-flash');
        });
    }

    // Use the backup to check identity. Only the live target can supply current write guards.
    prepareRestore(options, manifestPath) {
        return this.exclusive('Checking backup for restore', async signal => {
            const source = await readBackup(manifestPath);
            const config = this.settings(options);
            const sourceTarget = source.target;
            // Reject a malformed backup before opening a probe connection.
            const prelimImage = backupImage(source.bytes, sourceTarget);
            const liveTarget = await this.inspectInternal(config, signal);
            assertTargetFlashable(liveTarget);
            assertSameTarget(sourceTarget, liveTarget);
            const image = (liveTarget.flashRegions || liveTarget.identity)
                ? backupImage(source.bytes, liveTarget)
                : prelimImage;
            if (!image.bootable) {
                this.onOutput(image.blank
                    ? 'Restore image is blank/erased flash (all 0xFF); post-flash reset-run will be skipped.\n'
                    : 'Restore image is non-bootable (no valid Cortex-M vector table); post-flash reset-run will be skipped.\n');
            }
            return { source, image, target: liveTarget, config };
        });
    }

    // Recheck the file after review because the backup can change on disk.
    restore(plan) {
        return this.exclusive('Restoring target flash', async signal => {
            const source = await readBackup(plan.source.manifestPath);
            assertSameTarget(plan.target, source.target);
            if (source.manifest.sha256 !== plan.source.manifest.sha256) { throw new Error('Backup changed after review.'); }
            const image = backupImage(source.bytes, plan.target);
            return this.programInternal(this.settings(plan.config), image, plan.target, signal, 'before-restore');
        });
    }
}

module.exports = { ProbeService };
