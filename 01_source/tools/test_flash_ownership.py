#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Erase the last mapped F1/F4 sector in a temporary fixture and test SWD ownership.

Requires a verified full backup and the known acceptance image magic (--fixture-magic).
The caller must restore the original after this test (test_extension_f4.cjs does).
"""
import argparse
import hashlib
import json
from pathlib import Path
import socket
import time

from test_diagnostics import coherent, idle
from test_discovery import discover
from test_gdb_transport import Remote
from test_live_watch import DHCSR, Live
from test_probe_target import TargetConsole
from test_stm32_debug import identity, memory, memory_map, monitor, scan_driver, stopped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--backup-manifest", required=True, type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--serial", default="COM9")
    parser.add_argument("--expect-version", default="0.8.1")
    parser.add_argument("--fixture-magic", type=lambda value: int(value, 0), default=0x4110CAFE)
    parser.add_argument("--cycles", type=int, default=1)
    parser.add_argument("--family", choices=("auto", "f1", "f4"), default="auto")
    args = parser.parse_args()
    assert 1 <= args.cycles <= 20
    manifest = json.loads(args.backup_manifest.read_text(encoding="utf-8"))
    backup = args.backup_manifest.with_name("backup.bin").read_bytes()
    size = manifest["target"]["flashKiB"] * 1024
    assert len(backup) == manifest["length"] == size
    assert hashlib.sha256(backup).hexdigest() == manifest["sha256"]
    host, discovered = discover(args.host, 2023)
    assert discovered["fw"] == args.expect_version and not discovered["busy"]
    console = TargetConsole(args.serial)
    live = Live(host, 2024)
    gdb = Remote(host, 2022)
    attached = in_flash = False
    report = {}
    try:
        gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        assert gdb.command("!") == b"OK"
        assert monitor(gdb, "connect_rst disable")[0] == b"OK"
        result, scan = monitor(gdb, "swd_scan")
        assert result == b"OK"
        stopped(gdb.command("vAttach;1")); attached = True
        assert int.from_bytes(memory(gdb, 0x20000000, 4), "little") == args.fixture_magic
        actual = identity(gdb, scan_driver(scan, 1), args.family, size // 1024)
        expected = manifest["target"]
        assert actual["uid"] == expected["uid"]
        assert int(actual["device_id"], 16) == expected["deviceId"]
        assert int(actual["cpuid"], 16) == expected["cpuid"]
        end = 0x08000000 + size
        last = next(r for r in memory_map(gdb) if r["type"] == "flash" and
                    r["start"] + r["length"] == end)
        block = last["blocksize"]
        start = end - block
        assert start >= last["start"] and start >= 0x08004000 and block <= size
        info = console.target()
        assert info["uid"] == expected["uid"] and info["signature"] == "VALID"
        assert int(info["flash_kib"]) * 1024 == size
        cycles = []
        for cycle in range(args.cycles):
            before = console.snapshot()
            # This fixture occupies sector 0 only; the parent restores the full original.
            in_flash = True
            assert gdb.command(f"vFlashErase:{start:x},{block:x}") == b"OK"
            for _ in range(5):
                for address in (DHCSR, 0x200001B8):
                    reply = live.call({"op": "read", "items": [{"addr": address, "len": 4}]})
                    assert reply.get("code") == "SWD_BUSY", reply
                assert console.target()["result"] == "SWD_BUSY"
            result, output = monitor(gdb, "magic_info")
            assert result == b"OK"
            structured = json.loads(next(line[len("MAGIC_INFO_V1 "):] for line in output.splitlines()
                                         if line.startswith("MAGIC_INFO_V1 ")))
            assert not structured["target"]["can_flash"] and structured["target"]["error"]
            during = console.snapshot(); coherent(during)
            assert during["DIAG_TIME"]["owner_calls"] == before["DIAG_TIME"]["owner_calls"]
            assert during["DIAG_READ"]["busy"] - before["DIAG_READ"]["busy"] == 10
            assert gdb.command("vFlashDone") == b"OK"; in_flash = False
            # Only explicit BUSY is retryable while the final RSP OK/ACK overlaps
            # a serial mailbox request. Fault/sleep/wrong UID must still fail.
            deadline = time.monotonic() + 1
            post_done_busy = 0
            while True:
                recovered = console.target()
                if recovered["result"] != "SWD_BUSY":
                    break
                post_done_busy += 1
                assert time.monotonic() < deadline, recovered
            assert recovered["result"] == "OK" and recovered["uid"] == info["uid"], recovered
            assert live.read([(DHCSR, 4)])["data"][0] is not None
            assert memory(gdb, start, 64) == bytes([255]) * 64
            assert memory(gdb, end - 64, 64) == bytes([255]) * 64
            cycles.append({"cycle": cycle + 1, "post_done_busy_retries": post_done_busy,
                           "post_done_target": recovered})
            print(f"PASS flash ownership cycle {cycle + 1}/{args.cycles}", flush=True)
        report = {"uid": info["uid"], "busy_live_reads": 10 * args.cycles,
                  "busy_console_queries": 5 * args.cycles, "cycles": cycles,
                  "owner_calls_while_flash": 0, "magic_info_flash_blocked": True,
                  "post_done_reads_recovered": True,
                  "erased_sector": f"0x{start:08x}..0x{end:08x}"}
        print("PASS actual flash mode rejects Live Watch and target queries until vFlashDone")
    finally:
        try:
            if in_flash:
                assert gdb.command("vFlashDone") == b"OK"
            if attached:
                assert gdb.command("D") == b"OK"
        finally:
            gdb.close(); live.close()
            idle(host, console); console.close()
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
