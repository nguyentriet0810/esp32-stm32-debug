#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Validate default 5-second protocol budgets and scan cleanup on an ESP32 probe.

--exercise-target scans/attaches/pauses the fixture, reads it, then detaches. No target
flash/RAM is written. Close other debugger/serial clients before running.
"""
import argparse
import json
from pathlib import Path
import re
import socket
import time

from test_diagnostics import Console, coherent, idle, live_idle
from test_discovery import discover
from test_gdb_transport import Remote
from test_live_watch import Live
from test_stm32_debug import monitor, scan_driver, stopped


def closed_within(stream, console, drip=False):
    started = time.monotonic()
    next_byte = started + 0.5
    stream.settimeout(0.15)
    while True:
        now = time.monotonic()
        assert now - started < 8, "Incomplete connection was not released"
        if drip and now >= next_byte:
            try:
                stream.sendall(b" ")
            except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
                break
            next_byte = now + 0.5
        try:
            data = stream.recv(64)
            if not data:
                break
        except socket.timeout:
            pass
        except (ConnectionResetError, ConnectionAbortedError):
            break
        console.drain()
    elapsed = time.monotonic() - started
    assert 3.5 <= elapsed <= 7.5, f"Unexpected default protocol budget: {elapsed:.2f} s"
    return round(elapsed, 3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--serial", default="COM9")
    parser.add_argument("--exercise-target", action="store_true")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--expect-version", default="0.8.1")
    args = parser.parse_args()
    host, identity = discover(args.host, 2023)
    assert identity["fw"] == args.expect_version and not identity["busy"], identity
    console = Console(args.serial)
    report = {"identity": identity}
    try:
        before = console.snapshot()
        with socket.create_connection((host, 2022), timeout=2) as connection:
            report["silent_gdb_close_s"] = closed_within(connection, console)
        idle(host, console)
        after = console.snapshot()
        assert after["DIAG_GDB"]["protocol_timeouts"] - before["DIAG_GDB"]["protocol_timeouts"] == 1
        print("PASS silent GDB socket released:", report["silent_gdb_close_s"], "s", flush=True)

        gdb = Remote(host, 2022)
        try:
            gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            assert gdb.command("!") == b"OK"
            # A complete handshake allows an idle/paused debugger to stay connected.
            deadline = time.monotonic() + 6.2
            while time.monotonic() < deadline:
                console.drain()
                time.sleep(0.1)
            assert b"PacketSize=" in gdb.command("qSupported")
            assert console.snapshot()["DIAG_GDB"]["protocol_timeouts"] == after["DIAG_GDB"]["protocol_timeouts"]
            gdb.connection.sendall(b"$qSupported#")
            report["partial_gdb_close_s"] = closed_within(gdb.connection, console)
        finally:
            gdb.close()
        idle(host, console)
        current = console.snapshot()
        assert current["DIAG_GDB"]["protocol_timeouts"] - after["DIAG_GDB"]["protocol_timeouts"] == 1
        print("PASS established GDB idle survives; incomplete checksum is bounded", flush=True)

        for name, payload, drip in (("live_drip_close_s", b"{", True),
                                    ("live_oversized_close_s", b"x" * 5000, False)):
            baseline = console.snapshot()
            with socket.create_connection((host, 2024), timeout=2) as connection:
                connection.sendall(payload)
                report[name] = closed_within(connection, console, drip=drip)
            current = live_idle(console)
            assert current["DIAG_LIVE"]["protocol_timeouts"] - baseline["DIAG_LIVE"]["protocol_timeouts"] == 1
            assert current["DIAG_LIVE"]["frames"] == baseline["DIAG_LIVE"]["frames"]
            assert current["DIAG_LIVE"]["io_errors"] == baseline["DIAG_LIVE"]["io_errors"]
        print("PASS slow-drip and oversized unterminated Live Watch frames released", flush=True)

        client = Live(host, 2024)
        try:
            client.socket.sendall(b'{"op":')
            time.sleep(2)
            client.socket.sendall(b'"ping"}\n')
            assert client.reply()["ok"]
            assert client.call({"op": "ping"})["ok"]
        finally:
            client.close()
        current = live_idle(console)
        assert current["DIAG_LIVE"]["protocol_timeouts"] - before["DIAG_LIVE"]["protocol_timeouts"] == 2
        print("PASS fragmented valid frame and new connection remain usable", flush=True)

        if args.exercise_target:
            releases = current["DIAG_GDB"]["scan_releases"]
            gdb = Remote(host, 2022)
            try:
                assert monitor(gdb, "connect_rst disable")[0] == b"OK"
                result, scan = monitor(gdb, "swd_scan")
                assert result == b"OK"
                driver = scan_driver(scan, 1)
                # Extra scan-only DBGMCU cleanup is a verified F1/F4 workaround,
                # not a lifecycle operation required from every Cortex-M driver.
                extra_cleanup = int(re.match(r"^(?:Clone\s+)?STM32F[14]", driver) is not None)
            finally:
                gdb.close()
            idle(host, console)
            after_scan = console.snapshot()
            assert after_scan["DIAG_GDB"]["scan_releases"] == releases + extra_cleanup
            gdb = Remote(host, 2022)
            attached = False
            try:
                assert monitor(gdb, "swd_scan")[0] == b"OK"
                stopped(gdb.command("vAttach;1"))
                attached = True
                # Remain genuinely halted longer than either protocol budget.
                deadline = time.monotonic() + 6.2
                while time.monotonic() < deadline:
                    console.drain()
                    time.sleep(0.1)
                assert len(gdb.command("m20000000,4")) == 8
            finally:
                try:
                    if attached:
                        assert gdb.command("D") == b"OK"
                finally:
                    gdb.close()
            idle(host, console)
            after_detach = console.snapshot()
            assert after_detach["DIAG_GDB"]["scan_releases"] == releases + extra_cleanup
            report["scan_cleanup_without_duplicate_detach"] = True
            report["scan_driver"] = driver
            report["scan_extra_cleanup_expected"] = extra_cleanup
            print(f"PASS {driver}: {extra_cleanup} expected scan-only cleanups; explicit detach is not repeated; paused target survives", flush=True)

        final = live_idle(console)
        coherent(final)
        assert final["DIAG_GDB"]["recoveries"] == before["DIAG_GDB"]["recoveries"]
        assert final["DIAG_READ"] == before["DIAG_READ"], "Transport-only tests caused Live Watch jobs"
        report["before"] = before
        report["after"] = final
    finally:
        console.close()
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
