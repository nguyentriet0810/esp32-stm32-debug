#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check real Live Watch framing, bounds and non-halting reads; never program target flash/RAM.

--exercise-gdb also attaches, resumes and interrupts the existing STM32 application to
test concurrent GDB/Live Watch ownership. Close other debugger clients first.
"""
import argparse
import json
from pathlib import Path
import socket
import time

from test_discovery import discover
from test_gdb_transport import Remote
from test_stm32_debug import monitor, send, stopped

DHCSR = 0xE000EDF0


class Live:
    def __init__(self, host, port):
        self.socket = socket.create_connection((host, port), timeout=4)
        self.socket.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self.socket.settimeout(4)
        self.buffer = b""

    def close(self):
        self.socket.close()

    def reply(self):
        while b"\n" not in self.buffer:
            chunk = self.socket.recv(4096)
            if not chunk:
                raise ConnectionError("Live Watch closed the connection")
            self.buffer += chunk
            assert len(self.buffer) <= 8192
        line, self.buffer = self.buffer.split(b"\n", 1)
        assert len(line) < 4096
        return json.loads(line)

    def call(self, payload):
        self.socket.sendall(json.dumps(payload, separators=(",", ":")).encode() + b"\n")
        return self.reply()

    def read(self, items):
        result = self.call({"op": "read", "items": [{"addr": addr, "len": size} for addr, size in items]})
        assert result.get("ok") and len(result["data"]) == len(items), result
        return result


def number(value):
    assert isinstance(value, str) and len(value) == 8, value
    return int.from_bytes(bytes.fromhex(value), "little")


def sample_running(client, seconds, rate=20):
    """Observe run state and SRAM values; only a known fixture proves uptime semantics."""
    addresses = [DHCSR, 0x20000018, 0x200001B8, 0x200001D0]
    deadline = time.monotonic() + seconds
    first = None
    last = None
    count = 0
    request_total = 0
    request_max = 0
    started = time.monotonic()
    while time.monotonic() < deadline:
        begin = time.monotonic()
        result = client.read([(addr, 4) for addr in addresses])
        request_time = time.monotonic() - begin
        request_total += request_time
        request_max = max(request_max, request_time)
        values = [number(value) for value in result["data"]]
        assert values[0] & (1 << 17) == 0, f"CPU was halted during Live Watch: {values[0]:08x}"
        last = (time.monotonic() - started, values)
        if first is None:
            first = last
        count += 1
        time.sleep(max(0, 1 / rate - (time.monotonic() - begin)))
    assert count >= 2
    elapsed = last[0] - first[0]
    advancing = []
    for index, address in enumerate(addresses[1:], 1):
        delta = (last[1][index] - first[1][index]) & 0xFFFFFFFF
        if 0.8 <= delta / (elapsed * 1000) <= 1.2:
            advancing.append({"address": hex(address), "delta_ms": delta})
    return {"samples": count, "seconds": round(elapsed, 3), "uptime_counters": advancing,
            "request_mean_ms": round(request_total * 1000 / count, 3),
            "request_max_ms": round(request_max * 1000, 3),
            "counter_deltas": {hex(address): ((last[1][index] - first[1][index]) & 0xFFFFFFFF)
                               for index, address in enumerate(addresses[1:], 1)}}


def held_console_packet(client):
    """Read a console packet but deliberately withhold ACK, keeping GDB backend busy."""
    while client.byte() != b"$":
        pass
    payload = bytearray()
    while True:
        value = client.byte()
        if value == b"#":
            break
        payload.extend(value)
    checksum = client.byte() + client.byte()
    assert int(checksum, 16) == sum(payload) % 256
    assert payload.startswith(b"O"), payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--port", type=int, default=2024)
    parser.add_argument("--exercise-gdb", action="store_true")
    parser.add_argument("--run-loop-address", type=lambda value: int(value, 0),
                        help="Optional existing FEE7 loop in fixture Flash; PC is restored after testing")
    parser.add_argument("--report", type=Path)
    parser.add_argument("--expect-version", default="0.8.1")
    parser.add_argument("--require-uptime", action="store_true",
                        help="Require a known millisecond counter at one of the fixture SRAM addresses")
    parser.add_argument("--sample-seconds", type=float, default=3,
                        help="Concurrent CPU-running sampling duration; increase for a soak run")
    parser.add_argument("--standalone-seconds", type=float, default=2)
    args = parser.parse_args()
    assert 1 <= args.sample_seconds <= 86400 and 1 <= args.standalone_seconds <= 86400
    host, identity = discover(args.host, 2023)
    assert identity["fw"] == args.expect_version and "live-watch" in identity.get("caps", []), identity
    assert identity["liveWatchPort"] == args.port and not identity["busy"], identity
    report = {"identity": identity, "host": host}
    live = Live(host, args.port)
    try:
        pong = live.call({"op": "ping"})
        assert pong == {"ok": True, "proto": 1, "maxItems": 32, "maxBytes": 1024}, pong
        # One frame split across writes, then two complete frames in a single TCP write.
        for byte in b'{"op":"ping"}\n':
            live.socket.sendall(bytes([byte]))
        assert live.reply()["ok"]
        live.socket.sendall(b'{"op":"ping"}\n{"op":"ping"}\n')
        assert live.reply()["ok"] and live.reply()["ok"]
        live.socket.sendall(b"x" * 5000 + b'\n{"op":"ping"}\n')
        assert live.reply()["code"] == "BAD_REQUEST"
        assert live.reply()["ok"]
        for invalid in ({"op": "write"}, {"op": "read", "items": []},
                        {"op": "read", "items": [{"addr": -1, "len": 4}]},
                        {"op": "read", "items": [{"addr": 0x20000000, "len": 257}]}):
            assert live.call(invalid)["code"] == "BAD_REQUEST"
        print("PASS fragmented/coalesced/oversized NDJSON, parser errors and stream recovery", flush=True)
        second = socket.create_connection((host, args.port), timeout=2)
        second.settimeout(2)
        try:
            try:
                assert second.recv(1) == b"", "Second Live Watch client was not rejected"
            except ConnectionResetError:
                pass
        finally:
            second.close()
        assert live.call({"op": "ping"})["ok"]
        print("PASS second Live Watch client rejected without losing first client", flush=True)
        report["standalone_running"] = sample_running(live, args.standalone_seconds)
        print("PASS standalone MEM-AP without halt:", report["standalone_running"], flush=True)
        maximum = live.read([(0x20000000 + offset * 32, 32) for offset in range(32)])
        report["max_batch_valid_items"] = sum(value is not None for value in maximum["data"])
        assert report["max_batch_valid_items"] == 32, maximum
        assert sum(len(value) // 2 for value in maximum["data"]) == 1024
        assert live.read([(0xDEADBEEF, 4)])["data"] == [None]
        # Reserved bus reads may return zero or a bus fault, depending on the STM32 matrix.
        fault = live.read([(0x5FFFFFFC, 4)])
        report["memory_fault_observed"] = fault["data"][0] is None
        assert fault["data"][0] is None or len(fault["data"][0]) == 8, fault
        assert live.read([(0x20000000, 4)])["data"][0] is not None
        print("PASS maximum 32-item/1024-byte batch, rejected ranges and reserved-bus recovery", flush=True)
        if args.exercise_gdb:
            baseline = live.read([(0x20000000, 4)])["data"][0]
            scan = Remote(host, identity["port"])
            try:
                assert scan.command("!") == b"OK"
                assert monitor(scan, "connect_rst disable")[0] == b"OK"
                assert monitor(scan, "swd_scan")[0] == b"OK"
            finally:
                scan.close()
            time.sleep(0.2)
            assert live.read([(0x20000000, 4)])["data"][0] == baseline
            report["after_scan_running"] = sample_running(live, 1)
            if args.run_loop_address is not None:
                assert report["after_scan_running"]["uptime_counters"], "Scan left fixture debug/sleep reads gated"
            print("PASS standalone samples remain correct after scan-only disconnect", flush=True)
            gdb = Remote(host, identity["port"])
            gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            attached = False
            running = False
            saved_registers = None
            try:
                assert gdb.command("!") == b"OK"
                assert monitor(gdb, "connect_rst disable")[0] == b"OK"
                assert monitor(gdb, "frequency 400000")[0] == b"OK"
                assert monitor(gdb, "swd_scan")[0] == b"OK"
                stopped(gdb.command("vAttach;1"))
                attached = True
                # While paused, normal GDB reads still agree with MEM-AP data.
                gdb_value = gdb.command("m20000000,4").decode()
                live_value = live.read([(0x20000000, 4)])["data"][0]
                assert bytes.fromhex(gdb_value) == bytes.fromhex(live_value), (gdb_value, live_value)
                send(gdb, "qRcmd," + b"version".hex())
                held_console_packet(gdb)
                try:
                    started = time.monotonic()
                    busy = live.call({"op": "read", "items": [{"addr": 0x20000000, "len": 4}]})
                    assert busy.get("code") == "SWD_BUSY", busy
                    report["busy_reply_ms"] = round((time.monotonic() - started) * 1000)
                finally:
                    gdb.connection.sendall(b"+")
                assert gdb.reply() == b"OK"
                assert live.read([(0x20000000, 4)])["data"][0] is not None
                print("PASS SWD_BUSY during held GDB command and recovery:", report["busy_reply_ms"], "ms", flush=True)
                if args.run_loop_address is not None:
                    # The fixture idles in WFI. Verify the sleep guard before temporarily
                    # selecting an existing busy loop, with no target code/data writes.
                    send(gdb, "c")
                    assert gdb.byte() == b"+"
                    running = True
                    time.sleep(0.1)
                    sleep_reply = live.call({"op": "read", "items": [{"addr": 0x20000000, "len": 4}]})
                    assert sleep_reply.get("code") == "SWD_BUSY", sleep_reply
                    dhcsr = number(live.read([(DHCSR, 4)])["data"][0])
                    assert dhcsr & (1 << 18) and not dhcsr & (1 << 17), hex(dhcsr)
                    report["wfi_safe_skip"] = True
                    gdb.connection.sendall(b"\x03")
                    stopped(gdb.reply())
                    running = False
                    loop = args.run_loop_address & ~1
                    assert gdb.command(f"m{loop:x},2").lower() == b"fee7", "Not an existing branch-to-self instruction"
                    saved_registers = gdb.command("g").decode()
                    registers = bytes.fromhex(saved_registers)
                    assert len(registers) >= 80
                    assert int.from_bytes(registers[64:68], "little") & 0x1FF == 0, "Fixture was stopped inside an exception; retry before changing PC"
                    assert gdb.command("Pf=" + loop.to_bytes(4, "little").hex()) == b"OK"
                    report["fixture_run_loop"] = hex(loop)
                    print("PASS WFI returns SWD_BUSY without waking/halting CPU", flush=True)
                send(gdb, "c")
                assert gdb.byte() == b"+", "Continue packet was not acknowledged"
                running = True
                time.sleep(0.05)
                report["gdb_running"] = sample_running(live, args.sample_seconds)
                print("Concurrent counter observations:", report["gdb_running"], flush=True)
                if args.require_uptime or args.run_loop_address is not None:
                    assert report["gdb_running"]["uptime_counters"], "Known fixture uptime did not advance"
                print("PASS simultaneous running GDB + Live Watch:", report["gdb_running"], flush=True)
                gdb.connection.sendall(b"\x03")
                stopped(gdb.reply())
                running = False
                assert gdb.command("qC") == b"QC1"
            finally:
                try:
                    if running:
                        gdb.connection.sendall(b"\x03")
                        stopped(gdb.reply())
                    if saved_registers is not None:
                        assert gdb.command("G" + saved_registers) == b"OK"
                    if attached:
                        assert gdb.command("D") == b"OK"
                finally:
                    gdb.close()
            time.sleep(0.1)
            assert live.read([(0x20000000, 4)])["data"][0] is not None
            print("PASS standalone access resumes after GDB detach", flush=True)
    finally:
        live.close()
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
