#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Offline production regression/build gate using the actual selected VSIX package.

Default: no hardware, network or target writes. --build also builds the ESP32 app.
Hardware acceptance is separate so CI never silently programs a connected target.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time
import zipfile


def prepare_extension(archive, output, expected):
    with zipfile.ZipFile(archive) as package:
        manifest = json.loads(package.read('extension/package.json'))
        assert manifest['name'] == 'magic-debugger-tool' and manifest['version'] == expected
        destination = output / ('extension-' + expected)
        for entry in package.infolist():
            if not entry.filename.startswith('extension/') or entry.is_dir():
                continue
            target = (destination / entry.filename).resolve()
            assert target.is_relative_to(destination.resolve()), 'Unsafe VSIX entry'
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(package.read(entry))
    return {'archive': str(archive), 'sha256': hashlib.sha256(archive.read_bytes()).hexdigest(),
            'version': manifest['version'], 'extracted': str(destination / 'extension')}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cc', default=shutil.which('gcc') or 'C:/MinGW/bin/gcc.exe')
    parser.add_argument('--vsix', type=Path)
    parser.add_argument('--extension-version', default='0.9.0')
    parser.add_argument('--build', action='store_true')
    parser.add_argument('--output',type=Path,help='Report directory inside 01_source')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    output = args.output.resolve() if args.output else root / '.cache/system-regression'
    assert output.is_relative_to(root), 'Regression output must stay inside 01_source'
    output.mkdir(parents=True, exist_ok=True)
    (output / 'host-gate.json').write_text(json.dumps({'passed': False, 'phase': 'running'}) + '\n')
    archive = args.vsix or root.parent / '04_extension_for_vscode/dist' / (
        'magic-debugger-tool-' + args.extension_version + '.vsix')
    if args.extension_version == '0.9.0' and hashlib.sha256(archive.read_bytes()).hexdigest() != (
            '0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239'):
        parser.error('VSIX SHA-256 does not match the 0.9.0 handoff')
    extension = prepare_extension(archive, root / '.cache', args.extension_version)
    (output / 'extension.json').write_text(json.dumps(extension, indent=2) + '\n')
    env = {**os.environ, 'MAGIC_EXTENSION_ROOT': extension['extracted'],
           'MAGIC_EXTENSION_VERSION': extension['version']}
    tests = [('mem-ap', 'test_mem_ap_host.py', ['--mutations']),
             ('controllers', 'test_controllers_host.py', ['--mutations']),
             ('h5-controllers', 'test_h5_controller_host.py', ['--mutations']),
             ('session', 'test_session_host.py', ['--mutations']),
             ('blank-attach', 'test_blank_attach_host.py', []),
             ('uid-profiles','test_uid_profiles_host.py',['--mutations']),
             ('wb0-geometry','test_wb0_geometry_host.py',[]),
             ('magic-info', 'test_magic_info_host.py', []),
             ('f4-geometry', 'test_f4_geometry_host.py', []),
             ('target-model', 'test_target_model_host.py', []),
             ('discovery', 'test_discovery_host.py', []),
             ('live-protocol', 'test_live_watch_host.py', []),
             ('diagnostics-codec', 'test_diagnostics_host.py', [])]
    def run(name, command):
        started = time.monotonic()
        with (output / (name + '.log')).open('w', encoding='utf-8') as log:
            try:
                result = subprocess.run(command, cwd=root.parent, env=env, stdout=log,
                                        stderr=subprocess.STDOUT, timeout=900)
                code = result.returncode
            except (OSError, subprocess.TimeoutExpired) as error:
                log.write(str(error) + '\n')
                code = -1
        record = {'status': 'PASS' if code == 0 else 'FAIL',
                  'seconds': round(time.monotonic() - started, 3),
                  'log': str(output / (name + '.log')), 'command': command}
        print(record['status'], name, flush=True)
        return name, record
    records = {}
    with ThreadPoolExecutor(max_workers=3) as pool:
        pending = [pool.submit(run, name, [sys.executable, str(root / 'tools' / script),
                    '--cc', args.cc, *extra]) for name, script, extra in tests]
        pending.append(pool.submit(run, 'target-families',
            [sys.executable, str(root / 'tools/test_target_families.py')]))
        for future in as_completed(pending):
            name, result = future.result()
            records[name] = result
    if all(item['status'] == 'PASS' for item in records.values()):
        if args.build:
            name, result = run('firmware-build', ['powershell.exe', '-File',
                str(root / 'tools/dev.ps1'), 'build'])
            records[name] = result
        if all(item['status'] == 'PASS' for item in records.values()):
            name, result = run('stm32-inventory', [sys.executable,
                str(root / 'tools/audit_stm32_support.py'), '--check'])
            records[name] = result
    hashes = {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in (
        'CMakeLists.txt', 'components/probe_discovery/probe_discovery.c',
        'components/probe_discovery/probe_discovery_protocol.c',
        'components/probe_live_watch/probe_live_watch.c',
        'components/probe_live_watch/probe_live_protocol.c',
        'components/probe_debug/probe_debug.c', 'components/probe_debug/port/probe_mem_ap.c',
        'components/probe_debug/port/probe_monitor.c',
        'components/probe_debug/port/probe_magic_info.c',
        'components/probe_debug/port/probe_magic_info.h',
        'components/probe_bmd/wb0_source.cmake',
        'components/probe_bmd/cortexm_source.cmake',
        'components/probe_bmd/port/probe_stm32_attach.h',
        'components/probe_bmd/targets/probe_flash_io.h',
        'components/probe_bmd/targets/probe_stm32wba.c',
        'components/probe_bmd/targets/probe_stm32wl3.c',
        'external/blackmagic/src/target/stm32h5.c',
        'docs/controller_sources.json', 'docs/uid_sources.json', 'docs/stm32_catalog.json')}
    passed = all(item['status'] == 'PASS' for item in records.values())
    report = {'passed': passed, 'extension': extension, 'sources_sha256': hashes,
              'tests': records, 'hardware_executed': False}
    (output / 'host-gate.json').write_text(json.dumps(report, indent=2) + '\n')
    assert passed, 'Regression/build gate failed; inspect logs in ' + str(output)
    print('PASS regression/build gate; no hardware was accessed')


if __name__ == '__main__':
    main()
