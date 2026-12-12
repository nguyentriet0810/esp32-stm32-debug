/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** Compare packaged client plans with independent ST facts and production monitor packets. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const reference = require('./uid_guard_reference.cjs');
const extensionRoot = process.argv[3];
const version = require(path.join(extensionRoot, 'package.json')).version;
const client = require(path.join(extensionRoot, 'src/probe/target-info'));
const workflows = require(path.join(extensionRoot, 'src/probe/workflows'));
const backup = require(path.join(extensionRoot, 'src/core/backup'));
const descriptorClient = typeof client.buildDescriptorGuardPlan === 'function';
const output = path.dirname(process.argv[2]);
const responses = fs.readFileSync(process.argv[2], 'utf8').split(/\r?\n/);
const lines = responses.filter(line => line.startsWith('MAGIC_INFO_V1 '));
const legacy = responses.filter(line => line.startsWith('LEGACY MAGIC_INFO_V1 '));
const facts = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/uid_sources.json'))).devices;
assert.equal(lines.length, facts.length * 12);
assert.equal(legacy.length, facts.length);
for (const [index, line] of legacy.entries()) {
    const packet = line.slice('LEGACY '.length);
    const data = JSON.parse(packet.slice('MAGIC_INFO_V1 '.length));
    assert.equal(data.target.can_flash, false);
    assert.equal(data.target.error, facts[index].encoding === 'none'
        ? 'no_internal_flash' : 'identity_metadata_client_required');
    if (descriptorClient) assert.equal(client.parseMagicInfo(packet).target.canFlash, false);
}

async function main() {
    let guardCases = 0, formatRejected = 0, packageGuardCases = 0, manifests = 0;
    const compatibility = [];
    for (let index = 0; index < lines.length; index++) {
        const data = reference.parse(lines[index]), t = data.target;
        const source = facts[Math.floor(index / 12)];
        let parsed;
        if (!descriptorClient && t.uid_status === 'ok' && source.uid_bits === 64) {
            assert.throws(() => client.parseMagicInfo(lines[index]), /UID format/);
            formatRejected++;
        } else parsed = client.parseMagicInfo(lines[index]).target;
        if (!t.can_flash) {
            assert.throws(() => reference.guardPlan(data));
            if (descriptorClient) assert.throws(() => client.buildDescriptorGuardPlan(parsed));
            continue;
        }
        const plan = reference.guardPlan(data);
        assert.equal(plan.filter(item => item.kind === 'uid').length, source.uid_bits / 32);
        const words = [0x13121110, 0x17161514, 0x1b1a1918];
        const registers = new Map([[0xe000ed00, 0x410fc241],
            [source.device_address, Number.parseInt(t.device_id, 16)]]);
        for (let word = 0; word < source.uid_bits / 32; word++)
            registers.set(source.uid_address + word * 4, words[word]);
        if (source.size_width) registers.set(source.flash_size_address,
            source.encoding === 'words-minus-one' ? 128 * 256 - 1 : 128);
        const read = (address, bytes) => {
            assert(bytes === 2 || bytes === 4);
            assert(registers.has(address));
            return registers.get(address);
        };
        reference.verify(plan, read);
        const target = parsed && { ...parsed, source: 'magic_info', magicInfoMode: 'identity-v1',
            mode: 'memory-map', flashStart: source.flash_start, flashBytes: t.flash_usable_kib * 1024,
            flashKiB: t.flash_usable_kib,
            flashRegions: [{ start: source.flash_start, length: t.flash_usable_kib * 1024 }],
            ramRegions: [{ start: 0x20000000, length: 65536 }] };
        let actualPlan;
        if (descriptorClient) {
            actualPlan = client.buildDescriptorGuardPlan(target);
            assert.deepEqual(actualPlan, plan, 'Packaged guard differs from ST/reference plan');
            client.verifyGuardPlan(actualPlan, read);
            assert.equal(target.identity.uidWords, source.uid_bits / 32);
            assert.equal(target.identity.uidAddr, source.uid_address);
            assert.equal(target.identity.flashSizeWidth, source.size_width);
        }
        for (const item of plan) {
            const before = registers.get(item.address);
            const bit = item.kind === 'protection' ? 0x80000 : 1;
            registers.set(item.address, (before ^ bit) >>> 0);
            assert.throws(() => reference.verify(plan, read));
            if (item.kind !== 'protection') guardCases++;
            if (descriptorClient) {
                assert.throws(() => client.verifyGuardPlan(actualPlan, read));
                packageGuardCases++;
            }
            registers.set(item.address, before);
        }
        assert.throws(() => reference.verify(plan, () => { throw new Error('AP fault'); }));
        guardCases++;
        if (descriptorClient) {
            assert.throws(() => client.verifyGuardPlan(actualPlan, () => { throw new Error('AP fault'); }));
            packageGuardCases++;
        }
        if (index % 12 !== 0) continue;
        let status;
        if (descriptorClient) {
            const config = { host: '127.0.0.1', port: 2022, clockHz: 400000, targetIndex: 1,
                remoteTimeoutSeconds: 30 };
            const script = workflows.backupCommands(config, target, 'backup.bin');
            assert(script.includes('monitor magic_info identity-v1'));
            for (let word = 0; word < source.uid_bits / 32; word++)
                assert(script.includes(`0x${(source.uid_address + word * 4).toString(16)}`));
            if (source.uid_bits === 64)
                assert(!script.includes(`0x${(source.uid_address + 8).toString(16)}`));
            const bytes = Buffer.alloc(target.flashBytes, 0xff);
            const directory = path.join(output, 'client-backups', source.header.replace('.h', ''));
            fs.mkdirSync(directory, { recursive: true });
            fs.writeFileSync(path.join(directory, 'backup.bin'), bytes);
            const saved = await backup.saveManifest(directory, bytes, target, 'offline identity contract');
            const reopened = await backup.readBackup(saved.manifestPath);
            assert.equal(reopened.manifest.version, 2);
            assert.equal(reopened.target.uidFormat, target.uidFormat);
            assert.equal(reopened.target.flashStart, source.flash_start);
            assert(reopened.bytes.equals(bytes));
            backup.assertSameTarget(reopened.target, target);
            assert.throws(() => backup.assertSameTarget(reopened.target,
                { ...target, uid: (target.uid[0] === '0' ? '1' : '0') + target.uid.slice(1) }));
            manifests++;
            status = 'descriptor-guards-and-v2-backup-pass';
        } else if (source.uid_bits === 64) status = 'needs-uid64-parser-backup-and-guards';
        else {
            const script = workflows.backupCommands({ host: '127.0.0.1', port: 2022,
                clockHz: 400000, targetIndex: 1, remoteTimeoutSeconds: 30 }, target, 'backup.bin');
            assert(!words.every((_, word) => script.includes(`0x${(source.uid_address + word * 4).toString(16)}`)));
            status = 'needs-identity-metadata-import';
        }
        compatibility.push({ driver: t.driver, uid_bits: source.uid_bits, status });
    }
    const report = { extension_version: version, monitor_responses: lines.length,
        guard_fault_checks: guardCases, packaged_guard_fault_checks: packageGuardCases,
        legacy_uid64_rejections: formatRejected, manifest_v2_roundtrips: manifests, compatibility };
    fs.writeFileSync(path.join(output, 'client-compatibility.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(`PASS UID client ${version}: ${guardCases} reference checks, ${packageGuardCases} packaged guard checks, ${manifests} reopened v2 backups`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
