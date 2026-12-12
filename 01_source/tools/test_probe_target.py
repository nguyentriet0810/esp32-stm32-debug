#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Compare probe-side F1/F4 identity, factory-sized GDB map and non-halting Live Watch.

--exercise-gdb temporarily attaches/pauses/continues the currently running application.
No target flash/RAM is programmed and no reset is requested. Close other clients.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import re
import socket
import time

from test_diagnostics import Console, coherent, idle
from test_discovery import discover
from test_gdb_transport import Remote
from test_live_watch import DHCSR, Live, held_console_packet, number
from test_stm32_debug import identity, memory_map, monitor, scan_driver, send, stopped


class TargetConsole(Console):
    def target(self):
        self.port.reset_input_buffer()
        self.port.write(b"\ntarget\n")
        data = bytearray()
        deadline = time.monotonic() + 5
        while True:
            data.extend(self.port.read(2048))
            match = re.search(rb"TARGET_INFO ([^\r\n]*)\r?\n", data)
            if match:
                return dict(re.findall(r"(\w+)=([^\s]+)", match[1].decode()))
            assert time.monotonic() < deadline, data.decode(errors="replace")


def require_target(info):
    assert info["result"] == "OK", info
    assert info["family"] in ("STM32F1", "F1_COMPATIBLE", "STM32F4"), info
    assert info["signature"] == "VALID", info
    assert info["group"] != "UNKNOWN" and int(info["flash_kib"]) > 0, info
    assert len(info["uid"]) == 24, info
    assert info["uid_format"] == "stm32-u32-words-hex", info
    return info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--serial", default="COM9")
    parser.add_argument("--exercise-gdb", action="store_true")
    parser.add_argument("--queries", type=int, default=25)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--family", choices=("auto", "f1", "f4"), default="auto")
    parser.add_argument("--expect-version", default="0.8.1")
    args = parser.parse_args()
    assert 1 <= args.queries <= 1000
    host, probe = discover(args.host, 2023)
    assert probe["fw"] == args.expect_version and not probe["busy"], probe
    console = TargetConsole(args.serial)
    live = Live(host, 2024)
    report = {"probe": probe}
    try:
        before = console.snapshot()
        first = require_target(console.target())
        family = "f4" if first["family"] == "STM32F4" else "f1"
        assert args.family in ("auto", family), first
        assert number(live.read([(DHCSR, 4)])["data"][0]) & (1 << 17) == 0
        baseline = console.snapshot()
        for _ in range(args.queries):
            assert require_target(console.target()) == first
        after = console.snapshot()
        assert after["DIAG_READ"] == baseline["DIAG_READ"]
        assert after["DIAG_TIME"] == baseline["DIAG_TIME"]
        assert number(live.read([(DHCSR, 4)])["data"][0]) & (1 << 17) == 0
        report["identity"] = first
        print("PASS repeated standalone target identity without Live Watch job counters or halt:", first, flush=True)

        def read_live():
            ok = busy = 0
            for _ in range(args.queries):
                reply = live.call({"op": "read", "items": [{"addr": DHCSR, "len": 4}]})
                if reply.get("ok"):
                    assert number(reply["data"][0]) & (1 << 17) == 0
                    ok += 1
                else:
                    assert reply["code"] == "SWD_BUSY", reply
                    busy += 1
                time.sleep(0.01)
            return {"ok": ok, "busy": busy}

        with ThreadPoolExecutor(max_workers=1) as worker:
            pending = worker.submit(read_live)
            info_ok = info_busy = 0
            for _ in range(args.queries):
                info = console.target()
                if info["result"] == "OK":
                    assert require_target(info) == first
                    info_ok += 1
                else:
                    assert info["result"] == "SWD_BUSY", info
                    info_busy += 1
            report["concurrent_live"] = pending.result()
            report["concurrent_info"] = {"ok": info_ok, "busy": info_busy}
        assert require_target(console.target()) == first
        print("PASS target queries and Live Watch share one mailbox and recover after contention", flush=True)

        if args.exercise_gdb:
            gdb = Remote(host, 2022)
            gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            attached = running = False
            try:
                assert gdb.command("!") == b"OK"
                assert console.target()["result"] == "NO_TARGET"
                send(gdb, "qRcmd," + b"version".hex())
                held_console_packet(gdb)
                try:
                    assert console.target()["result"] == "SWD_BUSY"
                finally:
                    gdb.connection.sendall(b"+")
                assert gdb.reply() == b"OK"
                assert monitor(gdb, "connect_rst disable")[0] == b"OK"
                result, scan = monitor(gdb, "swd_scan")
                assert result == b"OK"
                stopped(gdb.command("vAttach;1"))
                attached = True
                actual = identity(gdb, scan_driver(scan, 1), family=family)
                info = require_target(console.target())
                assert info == first
                assert actual["flash_kib"] == int(info["flash_kib"])
                assert actual["uid"] == info["uid"]
                regions = memory_map(gdb)
                flash = [r for r in regions if r["type"] == "flash" and
                         0x08000000 <= r["start"] < 0x08200000]
                assert sum(r["length"] for r in flash) == actual["flash_kib"] * 1024, flash
                assert max(r["start"] + r["length"] for r in flash) == 0x08000000 + actual["flash_kib"] * 1024
                report["gdb_identity"] = actual
                report["gdb_memory_map"] = regions
                print("PASS probe/GDB signatures agree and flash map exactly matches factory capacity", flush=True)
                result, output = monitor(gdb, "magic_info")
                assert result == b"OK"
                lines = [line for line in output.splitlines() if line.startswith("MAGIC_INFO_V1 ")]
                assert len(lines) == 1 and len(lines[0].encode()) <= 1024, output
                structured = json.loads(lines[0][len("MAGIC_INFO_V1 "):])
                metadata = structured["target"]
                assert structured["proto"] == 1
                assert {"memory-map", "magic-info"} <= set(structured["probe"]["caps"])
                assert metadata["attached"] and metadata["map_valid"] and metadata["can_flash"], metadata
                assert metadata["error"] is None and metadata["uid_status"] == "ok", metadata
                assert metadata["uid_format"] == first["uid_format"]
                assert metadata["uid"] == actual["uid"] == first["uid"]
                assert int(metadata["cpuid"], 0) == int(actual["cpuid"], 0)
                assert int(metadata["device_id"], 0) == int(actual["device_id"], 0)
                assert metadata["flash_signature_kib"] == metadata["flash_usable_kib"] == actual["flash_kib"]
                report["magic_info"] = structured
                result, advanced_output = monitor(gdb, "magic_info identity-v1")
                assert result == b"OK"
                advanced_lines = [line for line in advanced_output.splitlines()
                                  if line.startswith("MAGIC_INFO_V1 ")]
                assert len(advanced_lines) == 1 and len(advanced_lines[0].encode()) <= 1024
                advanced = json.loads(advanced_lines[0][len("MAGIC_INFO_V1 "):])
                assert "identity-metadata" in advanced["probe"]["caps"]
                assert advanced["target"] == metadata, (advanced, structured)
                descriptor = advanced["target"]["identity"]
                profile = {"schema": 1, "device_addr": "0xe0042000",
                           "flash_size_addr": "0x1fff7a22" if family == "f4" else "0x1ffff7e0",
                           "flash_size_width": 2, "flash_size_encoding": "kib",
                           "uid_addr": "0x1fff7a10" if family == "f4" else "0x1ffff7e8",
                           "uid_words": 3, "flash_start": "0x08000000"}
                assert descriptor == profile, descriptor
                report["magic_info_identity_v1"] = advanced
                result, uid_output = monitor(gdb, "uid")
                assert result == b"OK" and uid_output.strip() == first["uid"]
                print("PASS ICD v1.4 legacy/identity-v1 descriptor, UID, console and raw GDB agree", flush=True)
                send(gdb, "c")
                assert gdb.byte() == b"+"
                running = True
                time.sleep(0.1)
                dhcsr = number(live.read([(DHCSR, 4)])["data"][0])
                info = console.target()
                if family in ("f1", "f4") and dhcsr & (1 << 18):
                    assert info["result"] == "SLEEP" and info["signature"] == "UNREAD", info
                    report["sleep_signature_skipped"] = True
                    print("PASS sleeping F1/F4 does not publish a fabricated factory signature", flush=True)
                else:
                    assert require_target(info) == first
            finally:
                try:
                    if running:
                        gdb.connection.sendall(b"\x03")
                        stopped(gdb.reply())
                    if attached:
                        assert gdb.command("D") == b"OK"
                finally:
                    gdb.close()
            idle(host, console)
            assert require_target(console.target()) == first
        live.close()
        time.sleep(0.05)
        final = console.snapshot()
        coherent(final)
        assert final["DIAG_GDB"]["recoveries"] == before["DIAG_GDB"]["recoveries"]
        report["final_diag"] = final
    finally:
        live.close()
        console.close()
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
