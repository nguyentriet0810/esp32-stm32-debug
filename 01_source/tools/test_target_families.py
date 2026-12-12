#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Exercise generic F1/F4 inspection and variable backend maps with fake RSP targets."""
from contextlib import redirect_stdout
import io
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import test_stm32_debug as debug


class Target:
    def __init__(self, family="f4", driver="STM32F411 M4", flash=512, device=0x431,
                 ram=None, flash_regions=None):
        self.family = family
        self.driver = driver
        self.flash = flash
        self.device = device
        self.cpuid = 0x410FC241 if family == "f4" else 0x411FC231
        self.signature = 0x1FFF7A22 if family == "f4" else 0x1FFFF7E0
        self.uid = 0x1FFF7A10 if family == "f4" else 0x1FFFF7E8
        self.ram = ram or [(0x20000000, 128 * 1024 if family == "f4" else 20 * 1024)]
        self.flash_regions = flash_regions or [(0x08000000, flash * 1024, 1024)]
        self.console = []
        self.commands = []
        self.reads = []
        self.closed = False
        self.attached = False
        self.fail_address = None
        self.raw_map = None
        self.physical_ram_end = None
        self.connection = SimpleNamespace(settimeout=lambda *args: None,
                                          setsockopt=lambda *args: None)

    def xml(self):
        if self.raw_map is not None:
            return self.raw_map
        parts = [f'<memory type="ram" start="0x{start:x}" length="0x{length:x}"/>'
                 for start, length in self.ram]
        parts += [f'<memory type="flash" start="0x{start:x}" length="0x{length:x}">'
                  f'<property name="blocksize">0x{block:x}</property></memory>'
                  for start, length, block in self.flash_regions]
        return ("<memory-map>" + "".join(parts) + "</memory-map>").encode()

    def command(self, command, fragmented=False):
        self.commands.append(command)
        if command == "qSupported":
            return b"PacketSize=400;qXfer:memory-map:read+"
        if command.startswith("qRcmd,"):
            text = bytes.fromhex(command.split(",", 1)[1]).decode()
            assert text in ("connect_rst disable", "frequency 400000", "swd_scan"), text
            if text == "swd_scan":
                self.console.append(f"Available Targets:\nNo. Att Driver\n 1      {self.driver}\n")
            return b"OK"
        if command == "vAttach;1":
            self.attached = True
            return b"T05"
        if command == "D":
            self.attached = False
            return b"OK"
        if command == "g":
            return b"00" * 80
        if command.startswith("qXfer:memory-map:read::"):
            offset = int(command.split("::")[1].split(",")[0], 16)
            data = self.xml()
            chunk = data[offset:offset + 31]
            return (b"l" if offset + len(chunk) == len(data) else b"m") + chunk
        assert command.startswith("m"), f"Unexpected target write/control command: {command}"
        address, length = (int(value, 16) for value in command[1:].split(","))
        self.reads.append((address, length))
        if address == self.fail_address:
            return b"E01"
        values = {0xE000ED00: self.cpuid.to_bytes(4, "little"),
                  0xE0042000: self.device.to_bytes(4, "little"),
                  self.signature: self.flash.to_bytes(2, "little"), self.uid: bytes(range(12))}
        if address in values:
            result = values[address]
        elif 0x08000000 <= address < 0x08000000 + self.flash * 1024:
            assert address + length <= 0x08000000 + self.flash * 1024
            result = bytes(range(length))
        else:
            assert any(start <= address and address + length <= start + size
                       for start, size in self.ram), hex(address)
            if self.physical_ram_end is not None and address + length > self.physical_ram_end:
                return b"E01"
            result = bytes(length)
        assert len(result) == length
        return result.hex().encode()

    def close(self):
        self.closed = True


class Families(unittest.TestCase):
    def identify(self, target, family="auto", flash=None, device=None):
        return debug.identity(target, target.driver, family, flash, device)

    def run_session(self, target, family="auto", sram=None):
        args = SimpleNamespace(host="fake", port=2022, family=family, target_index=1,
                               expect_flash=None, expect_device=None, sram_kib=sram,
                               clock=400000, exercise_core=False)
        with patch.object(debug, "Remote", return_value=target), redirect_stdout(io.StringIO()):
            return debug.session(args)

    def test_auto_f1_densities_without_target_selection(self):
        for device, flash, driver in ((0x412, 16, "STM32F1 L/M density M3"),
                                     (0x410, 64, "STM32F1 L/M density M3"),
                                     (0x414, 512, "STM32F1 VL density M3"),
                                     (0x430, 1024, "STM32F1 XL density M3")):
            with self.subTest(device=device):
                target = Target("f1", driver, flash, device)
                result = self.identify(target)
                self.assertEqual(result["family"], "f1")
                self.assertIn((0x1FFFF7E0, 2), target.reads)
                self.assertIn((0x1FFFF7E8, 12), target.reads)

    def test_auto_f4_variants_without_target_selection(self):
        for driver, device, flash in (("STM32F401C M4", 0x423, 128),
                                      ("STM32F40x M4", 0x411, 1024),
                                      ("STM32F411 M4", 0x431, 512),
                                      ("STM32F413 M4", 0x463, 1536),
                                      ("STM32F47x M4", 0x434, 2048)):
            with self.subTest(device=device):
                target = Target(driver=driver, device=device, flash=flash)
                self.assertEqual(self.identify(target)["family"], "f4")
                self.assertIn((0x1FFF7A22, 2), target.reads)
                self.assertIn((0x1FFF7A10, 12), target.reads)

    def test_backend_authority_has_no_local_device_whitelist(self):
        # Synthetic ID ensures a future backend-supported variant needs no local SKU entry.
        result = self.identify(Target(driver="STM32F4 backend test M4", device=0x4AB, flash=768))
        self.assertEqual(result["device_id"], "0x000004ab")

    def test_clone_label_is_preserved_in_report(self):
        target = Target("f1", "Clone STM32F1 medium density M3", 128, 0x410)
        result = self.identify(target)
        self.assertEqual(result["family"], "f1")
        self.assertTrue(result["backend_driver"].startswith("Clone"))

    def test_family_filter_rejects_before_signature_access(self):
        target = Target()
        with self.assertRaisesRegex(AssertionError, "Expected f1"):
            self.identify(target, "f1")
        self.assertEqual(target.reads, [])

    def test_other_families_and_generic_core_are_rejected(self):
        for driver in ("STM32F2 M3", "STM32F74x M7", "STM32G4 M4", "ARM Cortex-M M4"):
            target = Target(driver=driver)
            with self.subTest(driver=driver), self.assertRaisesRegex(AssertionError, "not identified"):
                self.identify(target)
            self.assertEqual(target.reads, [])

    def test_core_must_agree_with_backend_family(self):
        target = Target()
        target.cpuid = 0x411FC231
        with self.assertRaisesRegex(AssertionError, "core"):
            self.identify(target)
        self.assertEqual(target.reads, [(0xE000ED00, 4)])

    def test_optional_exact_device_and_flash_checks(self):
        with self.assertRaisesRegex(AssertionError, "device ID"):
            self.identify(Target(device=0x433), device=0x431)
        with self.assertRaisesRegex(AssertionError, "Expected 512"):
            self.identify(Target(flash=256), flash=512)
        self.assertEqual(self.identify(Target(), device=0x431, flash=512)["flash_kib"], 512)

    def test_invalid_flash_signatures(self):
        for flash in (0, 17, 4096, 65535):
            with self.subTest(flash=flash), self.assertRaisesRegex(AssertionError, "flash signature"):
                self.identify(Target(flash=flash))

    def test_driver_index_and_attached_marker(self):
        self.assertEqual(debug.scan_driver(" 1      STM32F1 M3\n 2   *  STM32F411 M4\n", 2), "STM32F411 M4")
        with self.assertRaisesRegex(AssertionError, "unambiguous"):
            debug.scan_driver("No usable targets found", 1)

    def test_split_map_and_read_only_session(self):
        target = Target()
        result = self.run_session(target)
        self.assertFalse(result["sram_boundary_checked"])
        self.assertNotIn("last_ram_read_address", result)
        self.assertGreater(sum(command.startswith("qXfer") for command in target.commands), 1)
        self.assertTrue(target.closed)
        self.assertFalse(target.attached)
        self.assertEqual(target.commands[-1], "D")
        self.assertFalse(any(command.startswith(("M", "X", "vFlash", "R", "vRun"))
                             for command in target.commands))

    def test_multibank_flash_and_separate_ccm(self):
        target = Target(driver="STM32F42x M4", device=0x419, flash=2048,
                        ram=[(0x10000000, 65536), (0x20000000, 196608)],
                        flash_regions=[(0x08000000, 1048576, 131072),
                                       (0x08100000, 1048576, 131072)])
        result = self.run_session(target)
        self.assertEqual(len(result["ram_samples"]), 2)
        self.assertIn((0x10000000, 64), target.reads)

    def test_backend_ram_upper_bound_is_not_assumed_physical(self):
        target = Target("f1", "STM32F1 L/M density M3", 32, 0x412,
                        flash_regions=[(0x08000000, 131072, 1024)])
        target.physical_ram_end = 0x20001800
        result = self.run_session(target)
        self.assertFalse(result["sram_boundary_checked"])
        self.assertNotIn((0x20004FC0, 64), target.reads)

    def test_explicit_contiguous_sram_boundary(self):
        target = Target()
        result = self.run_session(target, sram=128)
        self.assertEqual(result["last_ram_read_address"], "0x2001ffc0")
        self.assertIn((0x2001FFC0, 64), target.reads)

    def test_unknown_or_wrong_family_still_closes_session(self):
        target = Target()
        with self.assertRaisesRegex(AssertionError, "Expected f1"):
            self.run_session(target, "f1")
        self.assertTrue(target.closed)
        self.assertEqual(target.commands[-1], "D")

    def test_factory_flash_must_fit_backend_map(self):
        target = Target(flash_regions=[(0x08000000, 262144, 1024)])
        with self.assertRaisesRegex(AssertionError, "exceeds backend"):
            self.run_session(target)
        self.assertTrue(target.closed)

    def test_invalid_maps_are_rejected_and_detached(self):
        documents = [b"<wrong/>", b"<memory-map/>", b"<!DOCTYPE x><memory-map/>",
                     b'<memory-map><memory type="ram" start="0xffffffff" length="2"/></memory-map>',
                     b'<memory-map><memory type="ram" start="0x20000000" length="64"/>'
                     b'<memory type="ram" start="0x20000020" length="64"/></memory-map>']
        for document in documents:
            target = Target()
            target.raw_map = document
            with self.subTest(document=document), self.assertRaises(AssertionError):
                self.run_session(target)
            self.assertTrue(target.closed)
            self.assertEqual(target.commands[-1], "D")

    def test_xfer_size_and_progress_are_bounded(self):
        for reply in (b"m", b"m" + b"x" * 1024, b"E01"):
            client = SimpleNamespace(command=lambda command: reply)
            with self.subTest(reply=reply[:4]), self.assertRaises(AssertionError):
                debug.memory_map(client)

    def test_memory_fault_still_detaches_and_closes(self):
        target = Target()
        target.fail_address = 0x2001FFC0
        with self.assertRaisesRegex(AssertionError, "Read.*failed"):
            self.run_session(target, sram=128)
        self.assertTrue(target.closed)
        self.assertEqual(target.commands[-1], "D")


if __name__ == "__main__":
    unittest.main()
