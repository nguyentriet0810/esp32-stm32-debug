/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file host-project.js @brief Real CMake Tools/ST project commands and optional named F5 launch on a physical F103. */
const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const { parseElf, validateF103Image } = require('../src/core/elf');
const { readBackup } = require('../src/core/backup');

async function waitFor(action, message, timeout = 60000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
        const result = await action();
        if (result) { return result; }
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw new Error(message);
}

async function run() {
    const report = { version: vscode.version, projects: [], backends: [] };
    const reportFile = process.env.MAGIC_PROBE_TEST_REPORT;
    const progress = setInterval(() => { void fs.writeFile(`${reportFile}.progress`, JSON.stringify(report, null, 2)); }, 1000);
    let controller, stopped = 0, nativeLoads = 0, apiBuildCalls = 0;
    const subscriptions = [];
    subscriptions.push(vscode.debug.registerDebugAdapterTrackerFactory('*', {
        createDebugAdapterTracker: () => ({ onDidSendMessage: message => {
            if (message.type === 'event' && message.event === 'stopped') { stopped++; }
            if (message.event === 'output' && /Loading section/.test(message.body?.output ?? '')) { nativeLoads++; }
            if (message.type === 'event' && ['stopped', 'continued', 'output'].includes(message.event)) {
                (report.nativeEvents ??= []).push(message);
                report.nativeEvents = report.nativeEvents.slice(-25);
            }
        } })
    }));
    try {
        assert(vscode.workspace.isTrusted);
        const folder = vscode.workspace.workspaceFolders[0];
        const extension = vscode.extensions.getExtension('magic-probe.magic-debugger-tool');
        controller = await extension.activate();
        const append = controller.output.append.bind(controller.output);
        controller.output.append = text => { report.probeOutput = ((report.probeOutput ?? '') + text).slice(-10000); append(text); };
        const appendLine = controller.output.appendLine.bind(controller.output);
        controller.output.appendLine = text => { report.probeOutput = ((report.probeOutput ?? '') + text + '\n').slice(-10000); appendLine(text); };
        report.extensionPath = extension.extensionPath;
        if (process.env.MAGIC_PROBE_TEST_PACKAGE_ROOT) {
            const installed = path.relative(process.env.MAGIC_PROBE_TEST_PACKAGE_ROOT, extension.extensionPath);
            assert(!installed.startsWith('..') && !path.isAbsolute(installed));
        }
        const backend = process.env.MAGIC_PROBE_TEST_BACKEND;
        const hasSt = backend !== 'cortex';
        if (backend === 'st') { assert(!vscode.extensions.getExtension('marus25.cortex-debug')); }
        report.step = 'Activate real CMake Tools project';
        const cmake = await vscode.extensions.getExtension('ms-vscode.cmake-tools').activate();
        const api = cmake.getApi(5);
        const initialProject = await waitFor(() => api.getProject(folder.uri), 'CMake Tools did not discover the real project');
        // Instrument the real public API without replacing any compiler/build command.
        // ST invokes CMake Tools' build API directly; Cortex invokes a VS Code task.
        const prototype = Object.getPrototypeOf(initialProject);
        const build = prototype.build;
        prototype.build = function (...args) { apiBuildCalls++; return build.apply(this, args); };
        subscriptions.push({ dispose: () => { prototype.build = build; } });
        if (hasSt) {
            report.step = 'Activate ST native project/build integration';
            await vscode.extensions.getExtension('stmicroelectronics.stm32cube-ide-build-cmake').activate();
            await vscode.extensions.getExtension('stmicroelectronics.stm32cube-ide-debug-core').activate();
        }
        const settings = vscode.workspace.getConfiguration('magicProbe', folder.uri);
        if (process.env.MAGIC_PROBE_TEST_HOST) {
            await settings.update('host', process.env.MAGIC_PROBE_TEST_HOST, vscode.ConfigurationTarget.WorkspaceFolder);
        }
        await settings.update('configurations', [], vscode.ConfigurationTarget.WorkspaceFolder);
        const wired = vscode.workspace.getConfiguration('launch').get('configurations');
        assert.equal(wired.length, 2);
        await vscode.workspace.getConfiguration('launch', folder.uri).update('configurations', [], vscode.ConfigurationTarget.WorkspaceFolder);
        const profiles = [];
        for (const base of wired.filter(item => hasSt && backend !== 'both' ? item.type === 'stlinkgdbtarget' : backend === 'cortex' ? item.type === 'cortex-debug' : true)) {
            const profile = await controller.useProbe({ folder, config: base });
            profiles.push(profile);
            assert.equal(profile.preLaunchTask, base.preLaunchTask);
            assert.equal(profile.preBuild, base.preBuild);
        }
        let started = 0;
        subscriptions.push(vscode.tasks.onDidStartTask(() => { started++; }));
        for (const preset of ['Debug', 'Release']) {
            report.step = `${preset}: select/configure/build using CMake Tools API`;
            await vscode.commands.executeCommand('cmake.setConfigurePreset', preset);
            await vscode.commands.executeCommand('cmake.setBuildPreset', preset);
            let project;
            await waitFor(async () => {
                project = await api.getProject(folder.uri);
                if (project?.configurePreset?.name !== preset) {
                    await vscode.commands.executeCommand('cmake.setConfigurePreset', preset);
                    await vscode.commands.executeCommand('cmake.setBuildPreset', preset);
                    return false;
                }
                const result = await project.configureWithResult();
                // ST discovers projects asynchronously after activation; the CMake
                // driver may be configuring or waiting for its preset during setup.
                if ([2, 5].includes(result.resultType)) { return false; }
                assert.equal(result.exitCode, 0, `CMake configure failed: ${JSON.stringify(result)}`);
                return true;
            }, 'Native automatic configure did not finish');
            await project.build();
            await waitFor(() => project.codeModel?.configurations?.some(configuration => configuration.name === preset),
                'CMake code model did not update for the selected preset');
            await vscode.commands.executeCommand('cmake.selectLaunchTarget', 'stm32f103_magic_cmake');
            const elf = await vscode.commands.executeCommand('cmake.getLaunchTargetPath');
            assert(elf.toLowerCase().replaceAll('\\', '/').includes(`/build/${preset.toLowerCase()}/`),
                `Selected ${preset}, native command returned ${elf}; configure/build ${project.configurePreset?.name}/${project.buildPreset?.name}, directory ${await project.getBuildDirectory()}`);
            const image = parseElf(await fs.readFile(elf));
            validateF103Image(image, { cpuid: 0x411fc231, deviceId: 0x6410, flashKiB: 64 });
            const item = { preset, elf, sha256: image.sha256, loadBytes: image.loadBytes };
            report.projects.push(item);
            if (hasSt) {
                report.step = `${preset}: real ST binary/toolchain commands`;
                const context = { cwd: folder.uri.fsPath };
                item.stElf = await vscode.commands.executeCommand('st-stm32-ide-debug-launch.get-projects-binary-from-context1', context);
                item.stGdb = await vscode.commands.executeCommand('st-stm32-ide-debug-launch.get-gdb-executable', context);
                assert.equal(path.resolve(item.stElf).toLowerCase(), path.resolve(elf).toLowerCase());
                assert(/gdb(?:\.exe)?$/i.test(item.stGdb));
                await fs.stat(item.stGdb);
            }
            if (!process.env.MAGIC_PROBE_TEST_HOST || process.env.MAGIC_PROBE_TEST_FLASH !== '1') { continue; }
            const target = await controller.inspect();
            for (const profile of profiles) {
                report.step = `${preset}/${profile.type}: real native named F5 launch`;
                // Force a genuine recompile/link in the native build step, after variable resolution.
                await fs.writeFile(elf, 'stale ELF; native project build must replace this');
                const source = path.join(folder.uri.fsPath, 'Src/main.c');
                const now = new Date(); await fs.utimes(source, now, now);
                const beforeTasks = started;
                const beforeApiBuilds = apiBuildCalls;
                const beforeNativeLoads = nativeLoads;
                const backupRoot = path.join(controller.context.globalStorageUri.fsPath, 'backups');
                const beforeBackups = await fs.readdir(backupRoot).catch(() => []);
                const breakpoint = new vscode.FunctionBreakpoint('main');
                if (profile.type !== 'cortex-debug') { vscode.debug.addBreakpoints([breakpoint]); }
                assert.equal(await vscode.debug.startDebugging(folder, profile.name), true);
                await waitFor(() => controller.session && controller.model.status === 'Stopped' &&
                    controller.gateways.get(controller.session.configuration.__magicProbeGateway)?.gateway.ready,
                'Native debugger did not stop on the real project', 150000);
                const session = controller.session;
                const threads = await session.customRequest('threads');
                let stack = await session.customRequest('stackTrace', { threadId: threads.threads[0].id, levels: 3 });
                const inMain = frames => frames.some(frame => frame.source?.path.replaceAll('\\', '/').toLowerCase().endsWith('/src/main.c'));
                if (profile.type === 'cortex-debug') {
                    // Cortex emits a temporary dummy stop/stack before runToEntryPoint.
                    stack = await waitFor(async () => {
                        try {
                            const current = await session.customRequest('stackTrace', { threadId: threads.threads[0].id, levels: 3 });
                            return inMain(current.stackFrames) && current;
                        } catch { return false; }
                    }, 'Cortex runToEntryPoint did not reach main');
                } else if (!inMain(stack.stackFrames)) {
                    const beforeMain = stopped;
                    await controller.control('continue');
                    await waitFor(() => stopped > beforeMain && controller.model.status === 'Stopped', 'Native main breakpoint did not stop');
                    stack = await session.customRequest('stackTrace', { threadId: threads.threads[0].id, levels: 3 });
                }
                assert(inMain(stack.stackFrames), JSON.stringify(stack.stackFrames));
                const sourceLines = (await fs.readFile(source, 'utf8')).split('\n');
                const readyLine = sourceLines.findLastIndex(line => line.includes('__asm__ volatile("wfi")')) + 1;
                assert(readyLine > 0);
                vscode.debug.removeBreakpoints([breakpoint]);
                await session.customRequest('setFunctionBreakpoints', { breakpoints: [] });
                await session.customRequest('setBreakpoints', { source: { path: source }, breakpoints: [{ line: readyLine }] });
                const beforeRun = stopped;
                await controller.control('continue');
                await waitFor(() => stopped > beforeRun && controller.model.status === 'Stopped', 'New project did not reach its running loop');
                const frames = await session.customRequest('stackTrace', { threadId: threads.threads[0].id, levels: 3 });
                const watch = await session.customRequest('evaluate', { expression: 'blink_ready', context: 'watch', frameId: frames.stackFrames[0].id });
                assert.match(watch.result, /\b1\b/);
                const rebuilt = parseElf(await fs.readFile(elf));
                assert.equal(rebuilt.sha256, image.sha256);
                const added = (await fs.readdir(backupRoot)).filter(name => !beforeBackups.includes(name));
                assert.equal(added.length, 1);
                const saved = await readBackup(path.join(backupRoot, added[0], 'backup.json'));
                assert.equal(saved.manifest.target.uid, target.uid);
                const builds = profile.type === 'cortex-debug' ? started - beforeTasks : apiBuildCalls - beforeApiBuilds;
                assert.equal(builds, 1, 'one native project build invocation per F5');
                assert.equal(nativeLoads, beforeNativeLoads, 'native adapter must not load a second time');
                report.backends.push({ preset, type: profile.type, nativeCommands: true,
                    elf, stack: frames.stackFrames, watch: watch.result, backup: saved.manifestPath,
                    buildInvocations: builds, buildKind: profile.type === 'cortex-debug' ? 'VS Code task' : 'CMake Tools API' });
                await controller.disconnect();
                await waitFor(() => !controller.session && !controller.gateways.size, 'Native gateway did not close');
                vscode.debug.removeBreakpoints([breakpoint]);
            }
        }
        assert.notEqual(report.projects[0].sha256, report.projects[1].sha256, 'Debug and Release must select distinct artifacts');
        assert.deepEqual(vscode.workspace.getConfiguration('launch').get('configurations'), wired, 'wired workspace definitions must remain intact');
        report.passed = true;
    } catch (error) { report.error = error.stack; throw error; }
    finally {
        clearInterval(progress);
        if (controller?.session) { await controller.disconnect(); }
        subscriptions.forEach(item => item.dispose());
        await fs.writeFile(`${reportFile}.tmp`, JSON.stringify(report, null, 2));
        await fs.rename(`${reportFile}.tmp`, reportFile);
    }
}
module.exports = { run };
