#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Test the Wi-Fi form codec and scan/reconnect behavior without a radio or board."""
import argparse
from pathlib import Path
import shutil
import subprocess


def main():
    """Build production codec with strict host warnings and propagate assertion failures."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cc", default="gcc")
    args = parser.parse_args()
    compiler = shutil.which(args.cc)
    if not compiler:
        parser.error("host C compiler not found")
    root = Path(__file__).resolve().parents[1]
    component = root / "components" / "probe_wifi_setup"
    output = root / ".cache" / "wifi_form_tests"
    output.mkdir(parents=True, exist_ok=True)
    executable = output / "wifi_form_test.exe"
    subprocess.run([compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion",
                    "-Wsign-conversion", "-Wstrict-prototypes", "-Wmissing-prototypes",
                    "-I", str(component), str(component / "probe_wifi_form.c"),
                    str(root / "tests" / "wifi_form_test.c"), "-o", str(executable)], check=True)
    subprocess.run([str(executable)], check=True)

    # The radio fixture provides only the IDF types and calls used by probe_network.c.
    stubs = output / "stubs"
    (stubs / "freertos").mkdir(parents=True, exist_ok=True)
    for header in ("esp_err.h", "esp_event.h", "esp_log.h", "esp_netif.h", "esp_timer.h",
                   "esp_wifi.h", "freertos/FreeRTOS.h", "freertos/task.h", "nvs.h", "probe_state.h"):
        (stubs / header).touch()
    radio = output / "wifi_network_test.exe"
    subprocess.run([compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-Wconversion",
                    "-Wsign-conversion", "-Wstrict-prototypes", "-Wmissing-prototypes",
                    "-I", str(stubs), "-I", str(root / "components/probe_network/include"),
                    str(root / "tests/wifi_network_test.c"), "-o", str(radio)], check=True)
    subprocess.run([str(radio)], check=True)


if __name__ == "__main__":
    main()
