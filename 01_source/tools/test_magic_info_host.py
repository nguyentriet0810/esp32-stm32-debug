#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Run production monitor/codec against read-only backend stubs and the selected VSIX parser."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    args = parser.parse_args()
    compiler = shutil.which(args.cc)
    node = shutil.which("node")
    assert compiler and node
    root = Path(__file__).resolve().parents[1]
    output = root / ".cache/magic_info_tests"
    includes = output / "include"
    includes.mkdir(parents=True, exist_ok=True)
    for name in ("probe_debug.h", "esp_app_desc.h", "general.h", "exception.h", "gdb_main.h",
                 "gdb_packet.h", "target_internal.h", "cortexm.h"):
        (includes / name).write_text('#include "monitor_backend.h"\n', encoding="ascii")
    component = root / "components/probe_debug"
    executable = output / "monitor_test.exe"
    subprocess.run([compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion",
                    "-Wsign-conversion", "-Wshadow", "-Wstrict-prototypes", "-Wmissing-prototypes",
                    "-pedantic", "-I", str(includes), "-I", str(root / "tests"),
                    "-I", str(component / "include"), "-I", str(component / "port"),
                    "-I", str(root / "components/probe_bmd/port"),
                    str(component / "port/probe_target_model.c"),
                    str(component / "port/probe_magic_info.c"),
                    str(component / "port/probe_monitor.c"), str(root / "tests/monitor_test.c"),
                    "-o", str(executable)], check=True)
    result = subprocess.run([str(executable)], capture_output=True, text=True, check=True)
    (output / "responses.log").write_text(result.stdout, encoding="utf-8")
    script = r"""
const assert = require('node:assert/strict');
const {parseMagicInfo, assertTargetFlashable} = require(process.argv[1]);
const lines = require('node:fs').readFileSync(0, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('MAGIC_INFO_V1 '));
assert.equal(lines.length, 35);
const parsed = lines.map(parseMagicInfo);
// The parser returns metadata; the live inspector normally adds qXfer geometry
// before calling the flashability guard. Reconcile that same boundary here.
const flashable = target => assertTargetFlashable({ ...target,
    flashStart: target.identity?.flashStart ?? 0x08000000,
    flashBytes: (target.flashUsableKiB || 0) * 1024 });
assert.equal(parsed[1].target.uid, '004e002d4731500420313348');
assert.equal(parsed[1].target.flashUsableKiB, 512);
flashable(parsed[1].target);
assert.equal(parsed[2].target.flashMapKiB, 128);
assert.equal(parsed[2].target.flashUsableKiB, 64);
flashable(parsed[2].target);
assert.notEqual(parsed[1].target.uid, parsed[3].target.uid);
for (const index of [0, 4, 5, 6, 7, 9, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]) {
    assert.equal(parsed[index].target.canFlash, false);
    assert.throws(() => flashable(parsed[index].target));
}
for (const index of [8, 10, 11, 12]) { flashable(parsed[index].target); }
assert.equal(parsed[8].target.uidStatus, 'unsupported');
assert.equal(parsed[15].target.driver, 'quoted"\\\nname');
for (const info of parsed.slice(19, 25)) {
    assert.equal(info.target.error, 'identity_profile_unsupported');
}
assert.deepEqual(parsed.slice(25, 28).map(info => info.target.flashUsableKiB), [824, 976, 1024]);
for (const index of [25, 26, 27, 34]) flashable(parsed[index].target);
for (const {target} of parsed.slice(28, 34)) {
    assert.equal(target.flashUsableKiB, 0);
    assert.equal(target.canFlash, false);
    assert.throws(() => flashable(target));
}
parsed.forEach(info => {
    assert.equal(info.probe.fw, '0.8.2');
    assert(info.probe.caps.includes('memory-map') && info.probe.caps.includes('magic-info'));
});
console.log('PASS selected extension parser and flash guards accept/reject production firmware responses');
"""
    subprocess.run([node, "-e", script,
                    str(Path(os.environ.get('MAGIC_EXTENSION_ROOT', root.parent / '04_extension_for_vscode')) / 'src/probe/target-info.js')],
                   input=result.stdout, text=True, check=True)
    print(result.stdout.splitlines()[-1])


if __name__ == "__main__":
    main()
