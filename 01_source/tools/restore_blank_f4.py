#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Restore an originally blank F4 using its verified full backup and live identity.

Only accepts a complete, all-FF managed backup. Erase bounds come from the live
memory map and factory size; UID, CPUID and DEV_ID must match before any erase.
"""
import argparse
import hashlib
import json
from pathlib import Path
import socket

from test_gdb_transport import Remote
from test_stm32_debug import identity, memory, memory_map, monitor, scan_driver, stopped


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--backup-manifest", required=True, type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    manifest = json.loads(args.backup_manifest.read_text(encoding="utf-8"))
    original = args.backup_manifest.with_name("backup.bin").read_bytes()
    expected = manifest["target"]
    size = expected["flashKiB"] * 1024
    assert manifest["format"] == "magic-stm32-flash-backup" and manifest["version"] == 1
    assert manifest["address"] == 0x08000000 and manifest["length"] == size == len(original)
    assert 64 * 1024 <= size <= 2048 * 1024
    assert original == b"\xff" * size, "Only an originally blank target can use erase-only restore"
    assert hashlib.sha256(original).hexdigest() == manifest["sha256"]
    gdb = Remote(args.host, 2022)
    attached = in_flash = False
    try:
        gdb.connection.settimeout(60)
        gdb.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        assert gdb.command("!") == b"OK"
        assert monitor(gdb, "connect_rst disable")[0] == b"OK"
        result, scan = monitor(gdb, "swd_scan")
        assert result == b"OK"
        stopped(gdb.command("vAttach;1")); attached = True
        actual = identity(gdb, scan_driver(scan, 1), "f4", expected["flashKiB"])
        assert actual["uid"] == expected["uid"]
        assert int(actual["cpuid"], 16) == expected["cpuid"]
        assert int(actual["device_id"], 16) == expected["deviceId"]
        regions = sorted((r for r in memory_map(gdb) if r["type"] == "flash"),
                         key=lambda r: r["start"])
        cursor = 0x08000000
        for region in regions:
            assert region["start"] == cursor and region["length"] % region["blocksize"] == 0
            cursor += region["length"]
        assert cursor == 0x08000000 + size, "Map must exactly match verified factory capacity"
        # Mark the attempted transaction before sending so finally always closes flash mode.
        in_flash = True
        assert gdb.command(f"vFlashErase:8000000,{size:x}") == b"OK"
        assert gdb.command("vFlashDone") == b"OK"; in_flash = False
        print(f"Erased {size} bytes; verifying the complete original blank image", flush=True)
        digest = hashlib.sha256()
        for offset in range(0, size, 256):
            block = memory(gdb, 0x08000000 + offset, min(256, size - offset))
            assert block == b"\xff" * len(block), f"Not blank at {offset:#x}"
            digest.update(block)
            if (offset + len(block)) % 65536 == 0:
                print(f"Verified {offset + len(block)}/{size} bytes", flush=True)
        assert digest.hexdigest() == manifest["sha256"]
        report = {"uid": actual["uid"], "bytes": size, "sha256": digest.hexdigest(),
                  "erase_start": "0x08000000", "erase_end": f"0x{cursor:08x}",
                  "entire_flash_verified_blank": True}
        if args.report:
            args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"PASS restored and verified all {size} original blank bytes")
    finally:
        try:
            if in_flash:
                assert gdb.command("vFlashDone") == b"OK"
            if attached:
                assert gdb.command("D") == b"OK"
        finally:
            gdb.close()


if __name__ == "__main__":
    main()
