/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file test_extension_restore.cjs @brief Packaged extension restore, always restoring the original. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const extension = require('./extension_under_test.cjs');
const { ProbeService } = extension.require('src/probe/probe-service');
const { resolveGdb } = extension.require('src/core/config');
const { readBackup, saveManifest, assertSameTarget, validateBackup } = extension.require('src/core/backup');
const { parseElf } = extension.require('src/core/elf');
const root = path.resolve(__dirname, '..');
const option = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
const output = path.resolve(option('--output') || path.join(root, '.cache/system-regression/f401-restore'));
assert(output.toLowerCase().startsWith((root + path.sep).toLowerCase()), 'Output must stay within 01_source');
const originalManifest = option('--backup-manifest');
assert(originalManifest && !originalManifest.startsWith('--') && fs.statSync(originalManifest, { throwIfNoEntry: false })?.isFile(),
    'Specify the original backup with --backup-manifest <path-to-backup.json>');
const stateFile = path.join(output, 'state.json');
const state = { extension: extension.version, extensionRoot: extension.root, restored: false, tests: {} };
fs.mkdirSync(output, { recursive: true });
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2) + '\n');
const phase = name => { state.phase = name; save(); console.log(`[PHASE] ${name}`); };
const service = new ProbeService({ storage: path.join(output, 'storage'),
    onOutput: text => fs.appendFileSync(path.join(output, 'extension.log'), text) });
const config = { probeId: process.env.MAGIC_PROBE_ID, host: process.argv[2], port: 2022, clockHz: 400000,
    targetIndex: 1, connectUnderReset: false, remoteTimeoutSeconds: 30,
    operationTimeoutSeconds: 600, gdbPath: resolveGdb() };
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
async function main() {
    state.probe = await require('./hil_probe.cjs').verifyProbe(config);
    const original = await readBackup(originalManifest);
    assert.equal(sha(original.bytes), original.manifest.sha256);
    state.originalManifest = original.manifestPath; state.originalSha256 = original.manifest.sha256;
    phase('prevalidate-original-restore');
    const recovery = await service.prepareRestore(config, original.manifestPath);
    assertSameTarget(original.manifest.target, recovery.target);
    assert.equal(recovery.image.bootable, false);
    assert.equal(recovery.image.blank, true);
    assert.throws(() => parseElf(recovery.image.buffer)); // Normal Flash ELF remains strict.
    assert.throws(() => assertSameTarget(original.manifest.target,
        { ...recovery.target, uid: (recovery.target.uid[0] === '0' ? '1' : '0') + recovery.target.uid.slice(1) }));
    const corrupt = Buffer.from(original.bytes); corrupt[0] ^= 1;
    assert.throws(() => validateBackup(original.manifest, corrupt));
    state.tests['strict-flash-and-identity-checksum-guards'] = 'PASS'; save();
    const pattern = Buffer.from(original.bytes);
    for (let i = 0; i < 64; i++) pattern[pattern.length - 64 + i] = i ^ 0xa5;
    const directory = path.join(output, 'nonbootable-backup');
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, 'backup.bin'), pattern);
    const saved = await saveManifest(directory, pattern, recovery.target, 'nonbootable acceptance fixture');
    const plan = await service.prepareRestore(config, saved.manifestPath);
    assertSameTarget(original.manifest.target, plan.target);
    assert.equal(plan.image.bootable, false); assert.equal(plan.image.blank, false);
    let attempted = false;
    try {
        const fixture = option('--ownership-fixture');
        if (fixture) {
            phase('program-ownership-fixture'); attempted = true;
            const fixturePlan = await service.prepareFlash(config, path.resolve(fixture));
            assertSameTarget(original.manifest.target, fixturePlan.target);
            state.fixture = await service.flash(fixturePlan); save();
            phase('repeat-flash-ownership');
            const ownership = spawnSync(path.join(root, '.tooling/python-env/Scripts/python.exe'),
                [path.join(root, 'tools/test_flash_ownership.py'), config.host,
                    '--backup-manifest', originalManifest, '--expect-version', process.env.MAGIC_FIRMWARE_VERSION || '0.9.0',
                    '--fixture-magic', '0xf4a0cafe', '--cycles', option('--ownership-cycles') || '10',
                    '--report', path.join(output, 'ownership-stress.json')],
                { cwd: path.dirname(root), windowsHide: true, encoding: 'utf8', timeout: 180000 });
            fs.writeFileSync(path.join(output, 'ownership-stress.log'),
                (ownership.stdout || '') + (ownership.stderr || '') + (ownership.error?.stack || ''));
            assert.equal(ownership.status, 0, 'Ownership stress failed; see ownership-stress.log');
            state.tests['repeated-flash-ownership'] = 'PASS'; save();
        }
        phase('restore-nonbootable-pattern'); attempted = true;
        state.pattern = await service.restore(plan); save();
        const patternReadback = await service.createBackup(config);
        const actual = await readBackup(patternReadback.manifestPath);
        assertSameTarget(original.manifest.target, actual.manifest.target);
        assert(pattern.equals(actual.bytes));
        state.tests['nonbootable-full-bank-byte-exact'] = 'PASS'; save();
    } finally {
        if (attempted) {
            phase('restore-original-with-extension');
            const finalPlan = await service.prepareRestore(config, original.manifestPath);
            assertSameTarget(original.manifest.target, finalPlan.target);
            state.restore = await service.restore(finalPlan); save();
            phase('independent-final-backup');
            const savedFinal = await service.createBackup(config);
            const final = await readBackup(savedFinal.manifestPath);
            assertSameTarget(original.manifest.target, final.manifest.target);
            assert(original.bytes.equals(final.bytes));
            assert.equal(sha(final.bytes), state.originalSha256);
            state.finalManifest = final.manifestPath; state.restored = true;
            state.tests['blank-full-bank-byte-exact'] = 'PASS'; save();
        }
    }
    const scripts = [];
    function visit(directory) {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            const file = path.join(directory, entry.name);
            if (entry.isDirectory()) visit(file);
            else if (entry.name.endsWith('commands.gdb')) {
                const text = fs.readFileSync(file, 'utf8');
                if (/^load$/m.test(text)) {
                    assert(text.includes('compare-sections'));
                    assert(!/^hbreak\b|^run\b/m.test(text), file);
                    scripts.push(file);
                }
            }
        }
    }
    for (const directory of new Set([state.pattern.directory, state.restore.directory])) visit(directory);
    assert.equal(scripts.length, 2);
    state.tests['nonbootable-no-reset-run'] = 'PASS'; state.programmingScripts = scripts;
    phase('complete-original-restored');
    console.log(`PASS extension ${extension.version}: nonbootable and blank restore; all ${original.bytes.length} original bytes restored`);
}
main().catch(error => { state.error = error.stack; save(); console.error(error); process.exitCode = 1; });
