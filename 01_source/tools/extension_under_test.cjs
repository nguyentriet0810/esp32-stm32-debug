/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file extension_under_test.cjs @brief Select an immutable extracted VSIX for integration tests. */
const path = require('node:path');
const root = path.resolve(process.env.MAGIC_EXTENSION_ROOT ||
    path.join(__dirname, '../../04_extension_for_vscode'));
const manifest = require(path.join(root, 'package.json'));
if (process.env.MAGIC_EXTENSION_VERSION && manifest.version !== process.env.MAGIC_EXTENSION_VERSION) {
    throw new Error(`Expected extension ${process.env.MAGIC_EXTENSION_VERSION}, found ${manifest.version}`);
}
module.exports = { root, version: manifest.version,
    require: relative => require(path.join(root, relative)) };
