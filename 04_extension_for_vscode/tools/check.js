/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file check.js @brief Recursive syntax, manifest, command-handler, asset, and packaging hygiene checks. */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function collectJsFiles(directory) {
    const files = [];
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) { files.push(...collectJsFiles(full)); }
        else if (entry.isFile() && entry.name.endsWith('.js')) { files.push(full); }
    }
    return files;
}

let checkedCount = 0;
for (const directory of ['src', 'tools', 'test']) {
    for (const file of collectJsFiles(path.join(root, directory))) {
        const result = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit', windowsHide: true });
        if (result.status !== 0) { process.exit(1); }
        checkedCount++;
    }
}

if (!fs.existsSync(path.join(root, manifest.main))) { throw new Error('Missing extension entry point.'); }

// Verify all contributed command handlers exist in src/controller.js (or entry point).
const controllerPath = path.join(root, 'src', 'controller.js');
const handlerSource = fs.existsSync(controllerPath)
    ? fs.readFileSync(controllerPath, 'utf8')
    : fs.readFileSync(path.join(root, manifest.main), 'utf8');

for (const entry of manifest.contributes.commands) {
    const name = entry.command.slice('magicProbe.'.length);
    if (!new RegExp(`\\b${name}:`).test(handlerSource)) {
        throw new Error(`Command not implemented: ${entry.command}`);
    }
}

// Verify declared activity bar icons exist on disk.
for (const container of manifest.contributes.viewsContainers?.activitybar ?? []) {
    if (container.icon && !fs.existsSync(path.join(root, container.icon))) {
        throw new Error(`Missing view container icon: ${container.icon}`);
    }
}

// Verify .vscodeignore keeps dev/test/docs artifacts out of packaged VSIX archives.
const vscodeignore = fs.readFileSync(path.join(root, '.vscodeignore'), 'utf8');
for (const required of ['.vscode/**', 'docs/**', 'test/**', 'tools/**', '.cache/**', 'dist/**']) {
    if (!vscodeignore.includes(required)) {
        throw new Error(`Missing required .vscodeignore entry: ${required}`);
    }
}

// Verify pure Node.js layers do not accidentally import the VS Code host module.
for (const layer of ['core', 'debug', 'probe']) {
    for (const file of collectJsFiles(path.join(root, 'src', layer))) {
        const source = fs.readFileSync(file, 'utf8');
        if (/require\(\s*['"]vscode['"]\s*\)/.test(source)) {
            throw new Error(`Pure layer ${layer} must not depend on vscode: ${path.relative(root, file)}`);
        }
    }
}

console.log(`PASS ${checkedCount} JS files, manifest, command handlers, layer boundaries, assets, and .vscodeignore.`);
