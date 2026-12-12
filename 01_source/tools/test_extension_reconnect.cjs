/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const extension = require('./extension_under_test.cjs');
/** @file test_extension_reconnect.cjs @brief Consecutive real inspect sessions with no added delay. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateSettings } = extension.require('src/core/config');
const { probeInspectTarget } = extension.require('src/probe/rsp');
const { assertSameTarget } = extension.require('src/core/backup');

async function main() {
    const config = validateSettings({ probeId: process.env.MAGIC_PROBE_ID, host: process.argv[2], clockHz: 400000 });
    let first;
    const started = Date.now();
    for (let index = 0; index < 20; index++) {
        const target = await probeInspectTarget(config);
        assert.equal(target.source, 'magic_info');
        assert(target.canFlash && target.mapValid && !target.error);
        if (first) { assertSameTarget(first, target); } else { first = target; }
        if ((index + 1) % 5 === 0) { console.log(`PASS consecutive inspect ${index + 1}/20`); }
    }
    const report = { sessions: 20, elapsed_ms: Date.now() - started, uid: first.uid,
        source: first.source, added_delay_ms: 0 };
    if (process.argv[3]) { fs.writeFileSync(process.argv[3], JSON.stringify(report, null, 2) + '\n'); }
    console.log('PASS actual extension immediate detach/reconnect:', JSON.stringify(report));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
