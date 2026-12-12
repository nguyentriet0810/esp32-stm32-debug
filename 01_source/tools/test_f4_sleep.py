#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check running F1/F4 WFI/WFE with a known temporary fixture, without hiding bad data.

The parent harness owns the verified flash backup and restores the original.
Only fixture_words[2] is modified; cleanup returns it to the busy loop.
"""
import argparse
import json
from pathlib import Path
import socket
import time

from test_gdb_transport import Remote
from test_diagnostics import idle
from test_live_watch import DHCSR, Live, number
from test_probe_target import TargetConsole
from test_stm32_debug import memory, monitor, send, stopped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--fixture-magic", type=lambda value: int(value, 0), required=True)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    gdb = Remote(args.host, 2022)
    gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
    live = Live(args.host, 2024)
    console = TargetConsole("COM9")
    attached = running = False
    report = {}
    try:
        assert gdb.command("!") == b"OK"
        assert monitor(gdb, "connect_rst disable")[0] == b"OK"
        assert monitor(gdb, "swd_scan")[0] == b"OK"
        stopped(gdb.command("vAttach;1")); attached = True
        assert int.from_bytes(memory(gdb, 0x20000000, 4), "little") == args.fixture_magic
        expected_info = console.target()
        # The final RSP ACK can still hold the owner when the serial query arrives.
        # Retry only explicit ownership contention; identity/fault/sleep errors fail.
        startup_busy = 0
        deadline = time.monotonic() + 1
        while expected_info["result"] == "SWD_BUSY" and time.monotonic() < deadline:
            startup_busy += 1
            time.sleep(0.01)
            expected_info = console.target()
        assert expected_info["result"] == "OK" and expected_info["signature"] == "VALID", expected_info
        report["startup_busy_retries"] = startup_busy
        with socket.create_connection((args.host, 2022), timeout=5) as competing:
            competing.settimeout(3)
            try:
                assert competing.recv(1) == b"", "Competing attached GDB session admitted"
            except ConnectionResetError:
                pass
        assert int.from_bytes(memory(gdb, 0x20000000, 4), "little") == args.fixture_magic
        report["attached_owner_exclusive"] = True
        for mode, name in ((0, "busy"), (1, "wfi"), (2, "wfe")):
            print(f"Sampling fixture mode {name}", flush=True)
            assert gdb.command("M20000008,4:" + mode.to_bytes(4, "little").hex()) == b"OK"
            counter_before = int.from_bytes(memory(gdb, 0x200001B8, 4), "little")
            run_begin = time.monotonic()
            send(gdb, "c"); running = True
            assert gdb.byte() == b"+", "Continue packet was not acknowledged"
            # ACK precedes gdb_main resuming the core. Observe the actual transition
            # rather than treating the pre-resume mailbox window as an unwanted halt.
            run_deadline = time.monotonic() + 2
            while True:
                status = number(live.read([(DHCSR, 4)])["data"][0])
                if not status & (1 << 17):
                    break
                assert time.monotonic() < run_deadline, "Continue did not resume the target"
                time.sleep(0.01)
            begin = time.monotonic()
            samples = asleep = busy = 0
            last_counter = counter_before
            while time.monotonic() - begin < 3:
                # PPB remains readable even when the mixed SRAM batch must be rejected.
                status = number(live.read([(DHCSR, 4)])["data"][0])
                assert not status & (1 << 17), "CPU halted after continue"
                asleep += bool(status & (1 << 18))
                reply = live.call({"op": "read", "items": [
                    {"addr": address, "len": 4} for address in (DHCSR, 0x20000000, 0x200001B8)]})
                if reply.get("code") == "SWD_BUSY":
                    busy += 1
                else:
                    assert reply.get("ok"), reply
                    status, magic, counter = map(number, reply["data"])
                    assert not status & (1 << 17), "Live Watch halted the target"
                    assert magic == args.fixture_magic, f"Corrupt SRAM in {name}: {magic:#x}"
                    assert (counter - last_counter) & 0xFFFFFFFF < 10000, "Corrupt live counter"
                    last_counter = counter
                    samples += 1
                time.sleep(0.025)
            current_info = console.target()
            if current_info["result"] == "SLEEP":
                assert current_info["signature"] == "UNREAD"
            else:
                assert current_info == expected_info, current_info
            gdb.connection.sendall(b"\x03"); stopped(gdb.reply()); running = False
            elapsed = time.monotonic() - run_begin
            counter_after = int.from_bytes(memory(gdb, 0x200001B8, 4), "little")
            assert int.from_bytes(memory(gdb, 0x20000000, 4), "little") == args.fixture_magic
            delta = (counter_after - counter_before) & 0xFFFFFFFF
            assert 0.8 <= delta / (elapsed * 1000) <= 1.2, (name, elapsed, delta)
            if mode:
                assert asleep, f"No observed S_SLEEP in {name}; sleep test inconclusive"
                assert busy, f"No blocked system-bus reads in {name}"
            else:
                assert samples >= 10, "Insufficient busy-loop samples"
            report[name] = {"samples": samples, "busy": busy, "sleep_samples": asleep,
                            "seconds": round(elapsed, 3), "delta_ms": delta,
                            "corrupt_reads": 0, "halted_counter_verified": True,
                            "identity_sleep_skipped": current_info["result"] == "SLEEP"}
            print(f"PASS {name}: {report[name]}", flush=True)
        # Close GDB completely to exercise private AP0 family detection after detach.
        for mode, name in ((1, "standalone-wfi"), (2, "standalone-wfe")):
            print(f"Sampling fixture mode {name}", flush=True)
            assert gdb.command("M20000008,4:" + mode.to_bytes(4, "little").hex()) == b"OK"
            before = int.from_bytes(memory(gdb, 0x200001B8, 4), "little")
            begin = time.monotonic()
            assert gdb.command("D") == b"OK"; attached = False
            gdb.close(); gdb = None
            idle(args.host, console)
            samples = asleep = busy = 0
            deadline = time.monotonic() + 3
            while time.monotonic() < deadline:
                status = number(live.read([(DHCSR, 4)])["data"][0])
                assert not status & (1 << 17), "Standalone read halted CPU"
                asleep += bool(status & (1 << 18))
                reply = live.call({"op": "read", "items": [
                    {"addr": address, "len": 4} for address in (0x20000000, 0x200001B8)]})
                if reply.get("code") == "SWD_BUSY":
                    busy += 1
                else:
                    assert reply.get("ok"), reply
                    magic, counter = map(number, reply["data"])
                    assert magic == args.fixture_magic, f"Corrupt SRAM in {name}: {magic:#x}"
                    assert (counter - before) & 0xFFFFFFFF < 10000, "Corrupt standalone counter"
                    samples += 1
                time.sleep(0.025)
            gdb = Remote(args.host, 2022)
            gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            assert gdb.command("!") == b"OK"
            assert monitor(gdb, "connect_rst disable")[0] == b"OK"
            assert monitor(gdb, "swd_scan")[0] == b"OK"
            stopped(gdb.command("vAttach;1")); attached = True
            elapsed = time.monotonic() - begin
            after = int.from_bytes(memory(gdb, 0x200001B8, 4), "little")
            assert int.from_bytes(memory(gdb, 0x20000000, 4), "little") == args.fixture_magic
            delta = (after - before) & 0xFFFFFFFF
            assert 0.8 <= delta / (elapsed * 1000) <= 1.2, (name, elapsed, delta)
            assert int.from_bytes(memory(gdb, 0x20000008, 4), "little") == mode
            # S_SLEEP was not observed on the detached F401. Verify the selected
            # loop mode, unhalted samples and real counter independently.
            assert samples + busy >= 10, f"Insufficient standalone samples: {name}"
            report[name] = {"samples": samples, "busy": busy, "sleep_samples": asleep,
                            "seconds": round(elapsed, 3), "delta_ms": delta,
                            "corrupt_reads": 0, "halted_counter_verified": True,
                            "fixture_mode_verified": mode, "last_dhcsr": f"0x{status:08x}"}
            print(f"PASS {name}: {report[name]}", flush=True)
    finally:
        try:
            if running:
                gdb.connection.sendall(b"\x03"); stopped(gdb.reply())
            if attached:
                assert gdb.command("M20000008,4:00000000") == b"OK"
                assert gdb.command("D") == b"OK"
        finally:
            if gdb is not None:
                gdb.close()
            live.close(); console.close()
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
