#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Compile the production discovery codec and validate its output with the extension."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess


def main():
    """Run malformed-request, buffer-boundary and actual extension-parser contract tests."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    args = parser.parse_args()
    compiler = shutil.which(args.cc)
    node = shutil.which("node")
    if not compiler or not node:
        parser.error("host C compiler and Node.js are required")
    root = Path(__file__).resolve().parents[1]
    component = root / "components" / "probe_discovery"
    output = root / ".cache" / "discovery_tests"
    output.mkdir(parents=True, exist_ok=True)
    executable = output / "discovery_test.exe"
    subprocess.run([
        compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion",
        "-Wsign-conversion", "-Wstrict-prototypes", "-Wmissing-prototypes", "-pedantic",
        "-I", str(component), str(component / "probe_discovery_protocol.c"),
        str(root / "tests" / "discovery_test.c"), "-o", str(executable)
    ], check=True)
    result = subprocess.run([str(executable)], capture_output=True, text=True, check=True)
    extension_parser = Path(os.environ.get("MAGIC_EXTENSION_ROOT", root.parent / "04_extension_for_vscode")) / "src" / "probe" / "discovery.js"
    script = """
        const assert = require('node:assert/strict');
        const { parseDiscoveryReply } = require(process.argv[1]);
        const lines = require('node:fs').readFileSync(0, 'utf8').trim().split(/\\r?\\n/);
        assert.equal(lines.length, 4);
        const parsed = lines.map(line => parseDiscoveryReply(Buffer.from(line), '192.168.1.45'));
        parsed.forEach(probe => {
            assert(probe, 'Extension must accept the actual firmware codec output');
            assert.equal(probe.id, 'magic-001122aabbff');
            assert.equal(probe.host, '192.168.1.45');
        });
        assert.equal(parsed[0].fw, '0.5.0');
        assert.deepEqual(parsed[0].caps, ['swd', 'connect-rst', 'memory-map', 'magic-info']);
        assert.equal(parsed[0].liveWatchPort, undefined);
        assert(parsed[1].caps.includes('live-watch'));
        assert.equal(parsed[1].liveWatchPort, 2024);
        assert.equal(parsed[0].mode, 'apsta');
        assert.equal(parsed[0].busy, false);
        assert.equal(parsed[0].rssi, -54);
        assert.equal(parsed[1].busy, true);
        assert.equal(parsed[1].rssi, -120);
        assert.equal(parsed[2].mode, 'ap');
        assert.equal(parsed[2].rssi, undefined);
        assert.equal(parsed[3].port, 65535);
        assert.equal(parsed[3].fw.length, 32);
        console.log('PASS discovery codec bounds, readiness-gated capabilities and extension parser contract');
    """
    subprocess.run([node, "-e", script, str(extension_parser)], input=result.stdout,
                   text=True, check=True)


if __name__ == "__main__":
    main()
