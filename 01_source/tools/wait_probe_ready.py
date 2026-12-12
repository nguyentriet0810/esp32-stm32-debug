#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Wait for serial boot/Wi-Fi and validate discovery at the probe's current DHCP address.

Read-only readiness check; no SWD request or target-memory access.
"""
import argparse
import ipaddress
import json
from pathlib import Path
import re
import socket
import time
import serial
from test_diagnostics import Console
from test_discovery import discover


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--serial', default='COM9')
    parser.add_argument('--expect-version', default='0.9.0')
    parser.add_argument('--expect-id', required=True)
    parser.add_argument('--timeout', type=float, default=60)
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    assert 0 < args.timeout <= 120
    started = time.monotonic()
    last = 'Serial boot not ready'
    while time.monotonic() - started < args.timeout:
        try:
            console = Console(args.serial)
            try:
                console.port.reset_input_buffer()
                console.port.write(b'\nstatus\n')
                data = bytearray()
                deadline = min(started + args.timeout, time.monotonic() + 2)
                match = None
                while time.monotonic() < deadline:
                    data.extend(console.port.read(2048))
                    match = re.search(rb'STATUS ([^\r\n]*)\r?\n', data)
                    if match:
                        break
                if not match:
                    raise TimeoutError('No serial status line yet')
                fields = dict(re.findall(r'(\w+)=([^\s]+)', match[1].decode()))
                assert fields['fw'] == args.expect_version, fields
                host = str(ipaddress.IPv4Address(fields['ip']))
                if host == '0.0.0.0':
                    raise TimeoutError('Waiting for Wi-Fi address')
            finally:
                console.close()
            source, probe = discover(host, 2023)
            assert source == host and probe['fw'] == args.expect_version, probe
            assert probe['id'] == args.expect_id and not probe['busy'], probe
            report = {'host': host, 'probe': probe, 'serial': args.serial,
                      'wait_seconds': round(time.monotonic() - started, 3), 'passed': True}
            args.report.parent.mkdir(parents=True, exist_ok=True)
            args.report.write_text(json.dumps(report, indent=2) + '\n')
            print(json.dumps(report))
            return
        except (serial.SerialException, OSError, socket.timeout) as error:
            last = str(error)
            time.sleep(0.25)
    raise TimeoutError('Probe did not become ready: ' + last)


if __name__ == '__main__':
    main()
