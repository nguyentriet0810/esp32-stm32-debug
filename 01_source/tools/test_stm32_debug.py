#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check STM32F1/F4 through the backend's detected family and memory map, read-only.

The default test attaches, reads identity/registers/memory, and detaches (resumes the
application). --exercise-core also single-steps, tests a hardware breakpoint, and
continues/interrupts the existing application. Close other debug clients first.
"""

import argparse
import hashlib
import json
from pathlib import Path
import re
import socket
import time
import xml.etree.ElementTree as ET

from test_gdb_transport import Remote

FAMILIES = {
    "f1": {"cpuid": 0x4100C230, "flash_size_address": 0x1FFFF7E0,
           "uid_address": 0x1FFFF7E8, "max_flash_kib": 1024},
    "f4": {"cpuid": 0x4100C240, "flash_size_address": 0x1FFF7A22,
           "uid_address": 0x1FFF7A10, "max_flash_kib": 2048}
}


def scan_driver(output, index):
    """Read the selected backend driver's name, without keeping a per-device whitelist."""
    matches = re.findall(r"^\s*(\d+)\s+(?:\*\s*)?(.+?)\s*$", output, re.MULTILINE)
    drivers = [name for number, name in matches if int(number) == index]
    assert len(drivers) == 1, f"No unambiguous backend driver for target {index}: {output}"
    return drivers[0]


def identity(client, driver, family="auto", expected_flash=None, expected_device=None):
    """Use the backend family and core to select signature registers; DEV_ID is reported raw."""
    match = re.match(r"^(?:Clone\s+)?STM32F([14])", driver, re.IGNORECASE)
    assert match, f"Backend has not identified an STM32F1/F4 driver: {driver}"
    detected = "f" + match.group(1)
    assert family == "auto" or family == detected, f"Expected {family}, backend reports {driver}"
    profile = FAMILIES[detected]
    cpuid = int.from_bytes(memory(client, 0xE000ED00, 4), "little")
    assert cpuid & 0xFF00FFF0 == profile["cpuid"], f"Expected STM32{detected.upper()} core, CPUID=0x{cpuid:08x}"
    device = int.from_bytes(memory(client, 0xE0042000, 4), "little")
    if expected_device is not None:
        assert device & 0xFFF == expected_device, f"Expected device ID 0x{expected_device:03x}, read 0x{device:08x}"
    flash_kib = int.from_bytes(memory(client, profile["flash_size_address"], 2), "little")
    assert 16 <= flash_kib <= profile["max_flash_kib"] and flash_kib % 16 == 0, \
        f"Invalid {detected} flash signature: {flash_kib} KiB"
    if expected_flash is not None:
        assert flash_kib == expected_flash, f"Expected {expected_flash} KiB flash, read {flash_kib} KiB"
    uid = memory(client, profile["uid_address"], 12)
    return {"family": detected, "backend_driver": driver, "cpuid": f"0x{cpuid:08x}",
            "device_id": f"0x{device:08x}", "flash_kib": flash_kib,
            "uid": "".join(f"{int.from_bytes(uid[offset:offset + 4], 'little'):08x}" for offset in (0, 4, 8)),
            "uid_format": "stm32-u32-words-hex"}


def memory_map(client):
    """Read bounded qXfer XML; driver ranges are reported geometry, not physical RAM proof."""
    data = bytearray()
    for _ in range(128):
        reply = client.command(f"qXfer:memory-map:read::{len(data):x},400")
        assert reply[:1] in (b"m", b"l"), f"Memory map unavailable: {reply!r}"
        chunk = reply[1:]
        assert chunk or reply[:1] == b"l", "Memory map made no progress"
        data.extend(chunk)
        assert len(data) <= 65536, "Memory map exceeds 64 KiB"
        if reply[:1] == b"l":
            break
    else:
        raise AssertionError("Memory map exceeds 128 chunks")
    assert b"<!DOCTYPE" not in data.upper() and b"<!ENTITY" not in data.upper(), "Unsupported XML declaration"
    try:
        root = ET.fromstring(data)
    except ET.ParseError as error:
        raise AssertionError(f"Invalid memory map XML: {error}") from error
    assert root.tag == "memory-map", root.tag
    regions = []
    for region in root:
        assert region.tag == "memory" and region.get("type") in ("ram", "flash", "rom"), "Unknown memory region"
        try:
            start, length = (int(region.attrib[key], 0) for key in ("start", "length"))
        except (ValueError, KeyError) as error:
            raise AssertionError("Invalid memory region bounds") from error
        assert 0 <= start < 0x100000000 and 0 < length <= 0x100000000 - start, "Memory region wraps"
        entry = {"type": region.get("type"), "start": start, "length": length}
        for prop in region:
            assert prop.tag == "property" and prop.get("name") == "blocksize", "Unknown memory property"
            try:
                block = int(prop.text, 0)
            except (ValueError, TypeError) as error:
                raise AssertionError("Invalid flash block size") from error
            assert entry["type"] == "flash" and 0 < block <= length, "Invalid flash geometry"
            assert "blocksize" not in entry, "Duplicate flash block size"
            entry["blocksize"] = block
        assert not any(entry["type"] == other["type"] and start < other["start"] + other["length"]
                       and other["start"] < start + length for other in regions), "Overlapping memory regions"
        regions.append(entry)
    assert regions, "Empty memory map"
    return regions


def monitor(client, command):
    """Run one BMD monitor command, returning its reply and console output."""
    start = len(client.console)
    reply = client.command("qRcmd," + command.encode("ascii").hex())
    output = "".join(client.console[start:])
    print(output.rstrip(), flush=True)
    return reply, output


def memory(client, address, length):
    """Read exactly length bytes through RSP; reject errors and truncated replies."""
    reply = client.command(f"m{address:x},{length:x}")
    assert len(reply) == length * 2, f"Read 0x{address:08x} failed: {reply!r}"
    return bytes.fromhex(reply.decode("ascii"))


def send(client, payload):
    """Send an RSP packet without waiting, for continue followed by an interrupt."""
    encoded = payload.encode("ascii")
    client.connection.sendall(b"$" + encoded + f"#{sum(encoded) % 256:02x}".encode("ascii"))


def stopped(reply):
    """Require a normal target stop, rejecting transport errors and target exits."""
    assert reply.startswith((b"T", b"S")), f"Target did not stop normally: {reply!r}"


def run_until_stop(client, command):
    """Run/step and interrupt on timeout so cleanup can operate on a halted CPU."""
    send(client, command)
    try:
        reply = client.reply()
    except socket.timeout:
        client.connection.sendall(b"\x03")
        stopped(client.reply())
        raise
    stopped(reply)


def exercise_core(client):
    """Test execution with hardware debug registers only; never patch target code."""
    run_until_stop(client, "s")
    registers = bytes.fromhex(client.command("g").decode("ascii"))
    assert len(registers) >= 64, "Missing Cortex-M PC register"
    pc = int.from_bytes(registers[60:64], "little") & ~1
    breakpoint = f"1,{pc:x},2"
    assert client.command("Z" + breakpoint) == b"OK", "Hardware breakpoint rejected"
    try:
        run_until_stop(client, "c")
        halted = bytes.fromhex(client.command("g").decode("ascii"))
        actual_pc = int.from_bytes(halted[60:64], "little") & ~1
        assert actual_pc == pc, f"Breakpoint PC 0x{actual_pc:x} != 0x{pc:x}"
    finally:
        assert client.command("z" + breakpoint) == b"OK", "Hardware breakpoint cleanup failed"
    send(client, "c")
    time.sleep(0.2)
    client.connection.sendall(b"\x03")
    stopped(client.reply())
    print("PASS single-step, hardware breakpoint and continue/interrupt", flush=True)


def session(args):
    """Validate one real target session and release the target on every exit path."""
    client = Remote(args.host, args.port)
    attached = False
    try:
        client.connection.settimeout(10)
        client.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        assert b"PacketSize=" in client.command("qSupported", fragmented=True)
        assert monitor(client, "connect_rst disable")[0] == b"OK"
        assert monitor(client, f"frequency {args.clock}")[0] == b"OK"
        reply, scan = monitor(client, "swd_scan")
        assert reply == b"OK", f"SWD scan failed: {scan.strip()}"
        driver = scan_driver(scan, args.target_index)
        stopped(client.command(f"vAttach;{args.target_index:x}"))
        attached = True
        registers = bytes.fromhex(client.command("g").decode("ascii"))
        assert len(registers) >= 68, "Cortex-M general registers missing"
        result = identity(client, driver, args.family, args.expect_flash, args.expect_device)
        regions = memory_map(client)
        covered = 0x08000000
        for region in sorted((r for r in regions if r["type"] == "flash"), key=lambda r: r["start"]):
            if region["start"] <= covered < region["start"] + region["length"]:
                covered = region["start"] + region["length"]
        assert covered >= 0x08000000 + result["flash_kib"] * 1024, "Factory flash exceeds backend map"
        assert any(region["type"] == "ram" and region["start"] <= 0x20000000 and
                   0x20000040 <= region["start"] + region["length"] for region in regions), "No base SRAM map"
        vectors = memory(client, 0x08000000, 64)
        tail_address = 0x08000000 + result["flash_kib"] * 1024 - 64
        flash_tail = memory(client, tail_address, 64)
        first_ram = memory(client, 0x20000000, 64)
        ram_samples = []
        for region in regions:
            if region["type"] == "ram":
                sample = memory(client, region["start"], min(64, region["length"]))
                ram_samples.append({"address": f"0x{region['start']:08x}", "bytes": len(sample),
                                    "sha256": hashlib.sha256(sample).hexdigest()})
        if args.sram_kib is not None:
            last_ram_address = 0x20000000 + args.sram_kib * 1024 - 64
            assert any(region["type"] == "ram" and region["start"] <= last_ram_address and
                       last_ram_address + 64 <= region["start"] + region["length"] for region in regions), \
                "Expected contiguous SRAM exceeds backend map"
            memory(client, last_ram_address, 64)
            result["last_ram_read_address"] = f"0x{last_ram_address:08x}"
        for _ in range(10):
            assert memory(client, 0x08000000, 64) == vectors, "Unstable flash read"
            memory(client, 0x20000000, 64)
        result.update({"register_bytes": len(registers), "clock_hz": args.clock,
                       "vector_sha256": hashlib.sha256(vectors).hexdigest(),
                       "flash_tail_sha256": hashlib.sha256(flash_tail).hexdigest(),
                       "first_ram_sha256": hashlib.sha256(first_ram).hexdigest(),
                       "memory_map": regions, "memory_map_source": "backend-reported",
                       "ram_samples": ram_samples, "sram_boundary_checked": args.sram_kib is not None,
                       "exercise_core": args.exercise_core})
        print(json.dumps(result), flush=True)
        print("PASS attach, identity, registers and repeated flash/RAM reads", flush=True)
        if args.exercise_core:
            exercise_core(client)
        return result
    finally:
        try:
            if attached:
                assert client.command("D") == b"OK", "Target detach failed"
        finally:
            client.close()


def main():
    """Run a bounded number of sessions; a failed assertion makes the test fail."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--port", type=int, default=2022)
    parser.add_argument("--clock", type=int, default=400000, metavar="1000..8000000")
    parser.add_argument("--sessions", type=int, default=1)
    parser.add_argument("--exercise-core", action="store_true")
    parser.add_argument("--family", choices=("auto", "f1", "f4"), default="auto",
                        help="Detect F1/F4 from the backend driver, or require one family")
    parser.add_argument("--target-index", type=int, default=1, help="Target index from monitor swd_scan")
    parser.add_argument("--expect-device", type=lambda value: int(value, 0),
                        help="Optional expected DEV_ID in hex or decimal")
    parser.add_argument("--sram-kib", type=int,
                        help="Optional known contiguous SRAM size from 0x20000000, excluding CCM")
    parser.add_argument("--expect-flash", type=int,
                        help="Optional expected factory flash size in KiB")
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    if not 1000 <= args.clock <= 8000000:
        parser.error("--clock must be between 1000 and 8000000 Hz")
    if not 1 <= args.sessions <= 100:
        parser.error("--sessions must be between 1 and 100")
    if not 1 <= args.target_index <= 255:
        parser.error("--target-index must be between 1 and 255")
    if args.expect_device is not None and not 0 <= args.expect_device <= 0xFFF:
        parser.error("--expect-device must be a 12-bit DEV_ID")
    if args.expect_flash is not None and not 16 <= args.expect_flash <= 2048:
        parser.error("--expect-flash must be between 16 and 2048 KiB")
    if args.sram_kib is not None and not 1 <= args.sram_kib <= 1024:
        parser.error("--sram-kib must be between 1 and 1024 KiB")
    results = []
    for index in range(args.sessions):
        results.append(session(args))
        print(f"PASS target session {index + 1}/{args.sessions}", flush=True)
        time.sleep(0.2)
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps({"host": args.host, "port": args.port,
                                          "requested_family": args.family, "sessions": results}, indent=2) + "\n",
                               encoding="utf-8")


if __name__ == "__main__":
    main()
