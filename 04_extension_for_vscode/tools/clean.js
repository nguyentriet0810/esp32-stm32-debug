/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file clean.js @brief Clear only disposable smoke outputs. Keep releases and recovery data. */
const fs = require('node:fs/promises');
const path = require('node:path');

async function main() {
    const root = path.resolve(__dirname, '..');
    const targets = [
        path.join(root, '.cache', 'smoke'),
        path.join(root, '.cache', 'gateway-smoke')
    ];
    for (const target of targets) {
        await fs.rm(target, { recursive: true, force: true });
    }
    console.log('Cleaned temporary smoke outputs. Preserved dist/ and recovery data.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
