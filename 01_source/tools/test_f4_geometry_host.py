#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Execute the generated BMD attach function with host bus/map-recording stubs.

Only dependencies are stubbed. The capacity, bank mode and sector-map construction
functions are extracted from the same guarded driver copy compiled into firmware.
This checks map construction, not electrical behavior or flash programming.
"""
import argparse
from pathlib import Path
import re
import shutil
import subprocess


def function(source, name):
    match = re.search(r"^static\s+(?:inline\s+)?(?:bool|uint32_t)\s+" + name +
                      r"\([^;]*?\)\s*\{", source, re.M | re.S)
    assert match, name
    level = 1
    end = match.end()
    while level:
        assert end < len(source), name
        level += (source[end] == "{") - (source[end] == "}")
        end += 1
    return source[match.start():end]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    parser.add_argument("--cmake", default="cmake")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    output = root / ".cache/f4_geometry_tests"
    output.mkdir(parents=True, exist_ok=True)
    compiler = shutil.which(args.cc)
    cmake = shutil.which(args.cmake)
    assert compiler and cmake, "Host compiler and CMake are required"
    driver = root / "external/blackmagic/src/target/stm32f4.c"
    adapted = output / "stm32f4_probe.c"
    generator = root / "components/probe_bmd/f4_source.cmake"
    command = [cmake, f"-Dprobe_f4_input={driver.as_posix()}",
               f"-Dprobe_f4_output={adapted.as_posix()}", "-P", str(generator)]
    subprocess.run(command, check=True)
    source = adapted.read_text(encoding="utf-8")
    constants = re.findall(r"^#define\s+\w+\s+[^\n]+", source, re.M)
    names = ("stm32f4_device_is_f7", "stm32f4_device_is_dual_bank",
             "stm32f4_device_has_ccm_ram", "stm32f4_device_has_large_sectors",
             "stm32f4_remaining_bank_length", "stm32f4_attach")
    extracted = "\n".join(constants + [function(source, name) for name in names])
    (output / "f4_attach_under_test.inc").write_text(extracted + "\n", encoding="utf-8")
    executable = output / "f4_geometry_test.exe"
    # The installed MinGW host GCC accepts C11; firmware itself is built as C17/GNU17.
    subprocess.run([compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion",
                    "-Wsign-conversion", "-Wshadow", "-Wstrict-prototypes", "-Wmissing-prototypes",
                    "-pedantic", "-I", str(root / "components/probe_bmd/port"), "-I", str(output),
                    str(root / "tests/f4_geometry_test.c"), "-o", str(executable)], check=True)
    subprocess.run([str(executable)], check=True)
    # A changed backend must stop configuration, never silently omit the integration.
    changed = output / "changed_upstream.c"
    changed.write_text(driver.read_text(encoding="utf-8").replace(
        "/* And then grab back all the part properties used to configure the memory map */",
        "/* changed upstream anchor */"), encoding="utf-8")
    rejected = subprocess.run([cmake, f"-Dprobe_f4_input={changed.as_posix()}",
                               f"-Dprobe_f4_output={(output / 'rejected.c').as_posix()}",
                               "-P", str(generator)], capture_output=True, text=True)
    assert rejected.returncode != 0 and "anchor missing" in rejected.stderr
    print("PASS upstream integration drift fails configuration")


if __name__ == "__main__":
    main()
