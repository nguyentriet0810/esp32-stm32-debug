/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file clean.js @brief Remove generated packaging outputs and temporary smoke caches. */
const fs = require('node:fs/promises');
const path = require('node:path');

async function main() {
    const root = path.resolve(__dirname, '..');
    const targets = [
        path.join(root, 'dist'),
        path.join(root, '.cache', 'smoke'),
        path.join(root, '.cache', 'gateway-smoke'),
        path.join(root, '.cache', 'recovery')
    ];
    for (const target of targets) {
        await fs.rm(target, { recursive: true, force: true });
    }
    console.log('Cleaned dist/ and temporary smoke cache directories.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
