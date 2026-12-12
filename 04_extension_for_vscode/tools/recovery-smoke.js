/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file recovery-smoke.js @brief Archive current flash; optionally restore those same bytes and verify the full bank. */
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { resolveGdb, validateSettings } = require('../src/core/config');
const { acquireProbeLock } = require('../src/probe/probe-lock');
const { ProbeService } = require('../src/probe/probe-service');
const { readBackup } = require('../src/core/backup');

async function main() {
    const [host, mode] = process.argv.slice(2);
    if (!host || (mode && mode !== '--restore-current')) {
        throw new Error('Usage: node tools/recovery-smoke.js <probe-ip> [--restore-current]. The flag writes the current application back to the same chip.');
    }
    const directory = path.resolve(__dirname, '../.cache/recovery', new Date().toISOString().replaceAll(':', '-'));
    const service = new ProbeService({ storage: directory, onOutput: text => process.stdout.write(text) });
    const options = { host, gdbPath: resolveGdb(), operationTimeoutSeconds: 120 };
    const release = await acquireProbeLock(validateSettings(options));
    const report = { host, mode: mode ?? 'backup-only', startedAt: new Date().toISOString() };
    try {
        const saved = await service.createBackup(options);
        const source = await readBackup(saved.manifestPath);
        report.backup = saved;
        if (mode === '--restore-current') {
            const plan = await service.prepareRestore(options, saved.manifestPath);
            const result = await service.restore(plan);
            const readback = await fs.readFile(path.join(result.directory, 'readback.bin'));
            assert(readback.equals(source.bytes), 'Restored full bank must match the original current flash');
            const rollback = await readBackup(result.manifestPath);
            assert(rollback.bytes.equals(source.bytes), 'Pre-restore rollback must match the original current flash');
            report.restored = result;
        }
        report.passed = true;
        console.log(`PASS ${mode ? 'full-bank restore/readback and rollback backup' : 'full-bank backup/checksum'}. Report: ${path.join(directory, 'result.json')}`);
    } catch (error) { report.error = error.stack; throw error; }
    finally {
        await fs.mkdir(directory, { recursive: true });
        await fs.writeFile(path.join(directory, 'result.json'), JSON.stringify(report, null, 4) + '\n');
        await release();
    }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
