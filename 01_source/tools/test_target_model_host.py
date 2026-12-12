#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Compile the production F1/F4 identity/flash model on the host, without SDK or hardware."""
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
        parser.error("Host C compiler not found")
    root = Path(__file__).resolve().parents[1]
    output = root / ".cache" / "target_model_tests"
    output.mkdir(parents=True, exist_ok=True)
    component = root / "components" / "probe_debug"
    executable = output / "target_model_test.exe"
    subprocess.run([
        compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion", "-Wshadow",
        "-Wsign-conversion", "-Wstrict-prototypes", "-Wmissing-prototypes", "-pedantic",
        "-I", str(component / "include"), "-I", str(component / "port"),
        "-I", str(root / "components/probe_bmd/port"),
        str(component / "port/probe_target_model.c"), str(root / "tests/target_model_test.c"),
        "-o", str(executable)
    ], check=True)
    subprocess.run([str(executable)], check=True)


if __name__ == "__main__":
    main()
