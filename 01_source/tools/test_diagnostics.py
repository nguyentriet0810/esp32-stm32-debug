#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Validate serial diagnostics and TCP recovery on the real probe without programming STM32.

Close other serial/debugger clients first. This test reads DHCSR, tests cancelled
SWD work while GDB awaits an ACK, and never scans, attaches, halts or resets STM32.
"""
import argparse
import json
from pathlib import Path
import re
import socket
import struct
import time

import serial

from test_discovery import discover
from test_gdb_transport import Remote
from test_live_watch import DHCSR, Live, held_console_packet, number
from test_stm32_debug import send


class Console:
    def __init__(self, port):
        self.port = serial.Serial(port=None, baudrate=115200, timeout=0.1)
        self.port.dtr = False
        self.port.rts = False
        self.port.port = port
        self.port.open()

    def close(self):
        self.port.close()

    def drain(self):
        count = self.port.in_waiting
        if count:
            self.port.read(count)

    def snapshot(self):
        self.port.reset_input_buffer()
        self.port.write(b"\ndiag\n")
        buffer = bytearray()
        deadline = time.monotonic() + 5
        while b"DIAG_END" not in buffer:
            assert time.monotonic() < deadline, buffer.decode(errors="replace")
            buffer.extend(self.port.read(2048))
        result = {}
        for tag, line in re.findall(r"(DIAG(?:_[A-Z]+)?) ([^\r\n]*)", buffer.decode(errors="replace")):
            result[tag] = {key: int(value) if value.isdecimal() else value
                           for key, value in re.findall(r"(\w+)=([^\s]+)", line)}
        assert set(result) == {"DIAG", "DIAG_GDB", "DIAG_LIVE", "DIAG_READ", "DIAG_TIME"}, result
        assert result["DIAG"]["heap_min"] <= result["DIAG"]["heap_free"]
        assert 0 < result["DIAG"]["heap_largest"] <= result["DIAG"]["heap_free"]
        return result


def rejected(host, port):
    with socket.create_connection((host, port), timeout=2) as client:
        client.settimeout(2)
        try:
            assert client.recv(1) == b"", "Second client was accepted"
        except ConnectionResetError:
            pass


def idle(host, console):
    deadline = time.monotonic() + 5
    while True:
        console.drain()
        _, state = discover(host, 2023)
        if not state["busy"]:
            return
        assert time.monotonic() < deadline, "GDB ownership was not released"
        time.sleep(0.01)


def live_idle(console):
    deadline = time.monotonic() + 5
    while True:
        snapshot = console.snapshot()
        if snapshot["DIAG_LIVE"]["active"] == "NO":
            return snapshot
        assert time.monotonic() < deadline, "Live Watch ownership was not released"
        time.sleep(0.01)


def coherent(snapshot):
    live, read, timing = (snapshot[key] for key in ("DIAG_LIVE", "DIAG_READ", "DIAG_TIME"))
    assert live["frames"] == live["pings"] + live["invalid"] + read["reads"], snapshot
    assert live["oversized"] <= live["invalid"], snapshot
    assert read["reads"] == sum(read[key] for key in
                               ("ok", "busy", "sleep", "no_target", "fault", "bad_request")), snapshot
    assert timing["owner_calls"] <= read["reads"], snapshot
    for prefix in ("read", "owner", "wait"):
        assert timing[prefix + "_last_us"] <= timing[prefix + "_max_us"]
        assert timing[prefix + "_mean_us"] <= timing[prefix + "_max_us"]
    for tag in ("DIAG_GDB", "DIAG_LIVE"):
        connection = snapshot[tag]
        assert connection["opened"] - connection["closed"] == (connection["active"] == "YES")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--serial", default="COM9")
    parser.add_argument("--reconnects", type=int, default=100)
    parser.add_argument("--idle-timeout", action="store_true", help="Also wait for the real 30-second idle close")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--expect-version", default="0.8.1")
    args = parser.parse_args()
    assert 1 <= args.reconnects <= 1000
    host, identity = discover(args.host, 2023)
    assert identity["fw"] == args.expect_version and not identity["busy"], identity
    console = Console(args.serial)
    report = {"identity": identity, "host": host}
    try:
        before = console.snapshot()
        assert before["DIAG"]["fw"] == args.expect_version
        second = console.snapshot()
        assert before["DIAG_READ"] == second["DIAG_READ"]
        assert before["DIAG_TIME"] == second["DIAG_TIME"]
        print("PASS reading diag does not perform SWD work or reset counters", flush=True)
        live = Live(host, 2024)
        gdb = None
        try:
            assert live.call({"op": "ping"})["ok"]
            assert live.call({"op": "invalid"})["code"] == "BAD_REQUEST"
            live.socket.sendall(b"x" * 5000 + b'\n{"op":"ping"}\n')
            assert live.reply()["code"] == "BAD_REQUEST"
            assert live.reply()["ok"]
            sample = live.read([(DHCSR, 4), (0xDEADBEEF, 4)])
            assert number(sample["data"][0]) & (1 << 17) == 0, sample
            assert sample["data"][1] is None, sample
            rejected(host, 2024)
            during = console.snapshot()
            assert during["DIAG_LIVE"]["active"] == "YES"
            for key, delta in (("frames", 5), ("pings", 2), ("invalid", 2), ("oversized", 1), ("rejected", 1)):
                assert during["DIAG_LIVE"][key] - before["DIAG_LIVE"][key] == delta, (key, during)
            for key, delta in (("reads", 1), ("ok", 1), ("valid_items", 1), ("null_items", 1), ("bytes", 4)):
                assert during["DIAG_READ"][key] - before["DIAG_READ"][key] == delta, (key, during)
            assert during["DIAG_TIME"]["owner_calls"] - before["DIAG_TIME"]["owner_calls"] == 1
            print("PASS exact frame/read/null/byte counters, active session and rejected client", flush=True)
            gdb = Remote(host, 2022)
            gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            assert gdb.command("!") == b"OK"
            rejected(host, 2022)
            send(gdb, "qRcmd," + b"version".hex())
            held_console_packet(gdb)
            try:
                assert live.call({"op": "read", "items": [{"addr": DHCSR, "len": 4}]})["code"] == "SWD_BUSY"
                busy = console.snapshot()
                assert busy["DIAG_READ"]["busy"] - during["DIAG_READ"]["busy"] == 1
                assert busy["DIAG_TIME"]["owner_calls"] == during["DIAG_TIME"]["owner_calls"]
            finally:
                gdb.connection.sendall(b"+")
            assert gdb.reply() == b"OK"
            # This transport-only GDB session has deliberately not scanned/attached a
            # target. After releasing the held command, the owner returns NO_TARGET.
            assert live.call({"op": "read", "items": [{"addr": DHCSR, "len": 4}]})["code"] == "NO_TARGET"
            after_busy = console.snapshot()
            assert after_busy["DIAG_TIME"]["owner_calls"] - busy["DIAG_TIME"]["owner_calls"] == 1
            assert after_busy["DIAG_READ"]["no_target"] - busy["DIAG_READ"]["no_target"] == 1
            assert after_busy["DIAG_GDB"]["rejected"] - before["DIAG_GDB"]["rejected"] == 1
            assert after_busy["DIAG_GDB"]["packets"] - before["DIAG_GDB"]["packets"] == 2
            print("PASS busy jobs are cancelled, not counted as executed reads, and recover without late work", flush=True)
        finally:
            if gdb is not None:
                gdb.close()
            live.close()
        idle(host, console)
        baseline = live_idle(console)
        coherent(baseline)
        report["before"] = before
        report["after_frame_busy_checks"] = baseline

        partials = (b"$qSupported", b"$qSupported#", b"$qSupported#0", b"$qSupported}")
        for index in range(args.reconnects):
            if index % 5 == 0:
                with socket.create_connection((host, 2022), timeout=2) as connection:
                    connection.sendall(partials[(index // 5) % len(partials)])
                    time.sleep(0.01)
            else:
                gdb = Remote(host, 2022)
                try:
                    gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                    assert gdb.command("!", fragmented=index % 7 == 0) == b"OK"
                finally:
                    gdb.close()
            idle(host, console)
            client = Live(host, 2024)
            try:
                assert client.call({"op": "ping"})["ok"]
            finally:
                client.close()
            console.drain()
        after = live_idle(console)
        coherent(after)
        for tag in ("DIAG_GDB", "DIAG_LIVE"):
            for key in ("opened", "closed"):
                assert after[tag][key] - baseline[tag][key] == args.reconnects, (tag, key, after)
            assert after[tag]["io_errors"] == baseline[tag]["io_errors"], (tag, after)
        assert after["DIAG_GDB"]["recoveries"] == baseline["DIAG_GDB"]["recoveries"]
        assert after["DIAG_LIVE"]["pings"] - baseline["DIAG_LIVE"]["pings"] == args.reconnects
        report["reconnects_per_service"] = args.reconnects
        report["after_reconnects"] = after
        print(f"PASS {args.reconnects} GDB + {args.reconnects} Live Watch reconnects, including partial RSP closes", flush=True)

        for port in (2022, 2024):
            connection = Remote(host, port) if port == 2022 else Live(host, port)
            if port == 2022:
                assert connection.command("!") == b"OK"
                stream = connection.connection
            else:
                assert connection.call({"op": "ping"})["ok"]
                stream = connection.socket
            stream.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("hh", 1, 0))
            connection.close()
            idle(host, console)
            time.sleep(0.05)
        reset = live_idle(console)
        coherent(reset)
        for tag in ("DIAG_GDB", "DIAG_LIVE"):
            assert reset[tag]["io_errors"] > after[tag]["io_errors"], (tag, reset)
        report["after_tcp_resets"] = reset
        print("PASS TCP reset errors counted and both services released", flush=True)

        if args.idle_timeout:
            client = Live(host, 2024)
            try:
                assert client.call({"op": "ping"})["ok"]
                client.socket.settimeout(1)
                deadline = time.monotonic() + 35
                while True:
                    try:
                        assert client.socket.recv(1) == b""
                        break
                    except socket.timeout:
                        console.drain()
                        assert time.monotonic() < deadline, "Idle client was not closed"
            finally:
                client.close()
            final = live_idle(console)
            coherent(final)
            assert final["DIAG_LIVE"]["idle_timeouts"] - reset["DIAG_LIVE"]["idle_timeouts"] == 1
            assert final["DIAG_LIVE"]["io_errors"] == reset["DIAG_LIVE"]["io_errors"]
            report["after_idle_timeout"] = final
            print("PASS real 30-second Live Watch idle timeout is counted separately from I/O errors", flush=True)
    finally:
        console.close()
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
