#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Compile real diagnostic counters with a Windows host lock and stress concurrent snapshots."""
import argparse
from pathlib import Path
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    args = parser.parse_args()
    compiler = shutil.which(args.cc)
    if not compiler:
        parser.error("Windows host C compiler not found")
    root = Path(__file__).resolve().parents[1]
    output = root / ".cache" / "diagnostics_tests"
    output.mkdir(parents=True, exist_ok=True)
    component = root / "components" / "probe_diagnostics"
    executable = output / "diagnostics_test.exe"
    subprocess.run([
        compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion",
        "-Wsign-conversion", "-Wstrict-prototypes", "-Wmissing-prototypes", "-pedantic",
        "-I", str(component / "include"), "-I", str(root / "tests" / "diagnostics_stubs"),
        str(component / "probe_diagnostics.c"), str(root / "tests" / "diagnostics_test.c"),
        "-o", str(executable)
    ], check=True)
    subprocess.run([str(executable)], check=True, timeout=20)


if __name__ == "__main__":
    main()
