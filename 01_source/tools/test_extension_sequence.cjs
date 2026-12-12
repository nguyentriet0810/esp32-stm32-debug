/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const extension = require('./extension_under_test.cjs');
/** @file test_extension_sequence.cjs @brief Real no-delay control/scan/inspect session transitions. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateSettings } = extension.require('src/core/config');
const { probeCheckConnection, probeScanTargets, probeInspectTarget } = extension.require('src/probe/rsp');
async function main() {
    const config = validateSettings({ probeId: process.env.MAGIC_PROBE_ID, host: process.argv[2], clockHz: 400000 });
    const iterations = Number(process.argv[4] || 10);
    assert(Number.isSafeInteger(iterations) && iterations > 0 && iterations <= 100);
    const report = {};
    for (const [name, first, second] of [
        ['check-to-scan', probeCheckConnection, probeScanTargets],
        ['scan-to-inspect', probeScanTargets, probeInspectTarget],
        ['inspect-to-inspect', probeInspectTarget, probeInspectTarget]
    ]) {
        const result = { passed: 0, requested: iterations, added_transition_delay_ms: 0 };
        let operation;
        try {
            for (let index = 0; index < iterations; index++) {
                operation = 'first';
                await first(config);
                operation = 'second';
                const value = await second(config);
                if (second === probeInspectTarget) {
                    assert(value.mapValid && value.canFlash && value.uid);
                }
                result.passed++;
            }
        } catch (error) { result.error = error.message; result.error_operation = operation; }
        report[name] = result;
        console.log(JSON.stringify({ name, ...result }));
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (process.argv[3]) { fs.writeFileSync(process.argv[3], JSON.stringify(report, null, 2) + '\n'); }
    assert(Object.values(report).every(result => result.passed === result.requested));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
