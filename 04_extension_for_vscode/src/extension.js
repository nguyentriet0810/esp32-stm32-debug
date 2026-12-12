/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file extension.js @brief VS Code extension entry point (activate/deactivate). */
const { Controller } = require('./controller');

let activeController;

/**
 * @brief Activate the extension for this VS Code host.
 * @param context VS Code owns the subscriptions registered through this context.
 * @returns The controller shared by commands and host integrations.
 */
function activate(context) {
    activeController = new Controller(context);
    // The API is also used by the Extension Host smoke test; methods retain the same ownership guards.
    return activeController;
}

/**
 * @brief Release probe connections before the extension host reloads.
 * @returns A promise that resolves when controller cleanup finishes.
 */
async function deactivate() {
    await activeController?.dispose();
    activeController = undefined;
}

module.exports = { activate, deactivate };
