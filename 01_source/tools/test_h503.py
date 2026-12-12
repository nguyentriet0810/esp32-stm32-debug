#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""H503/C562 silicon test on a temporary fixture; caller MUST restore its full backup.

No physical nRST connection is needed. Never changes option bytes or protection.
"""
import argparse
import hashlib
import json
from pathlib import Path
import socket
import time

from test_diagnostics import Console, coherent, idle
from test_gdb_transport import Remote
from test_live_watch import DHCSR, Live, number
from test_stm32_debug import exercise_core, memory, memory_map, monitor, send, stopped


def metadata(client):
    result, output = monitor(client, 'magic_info identity-v1')
    assert result == b'OK', (result, output)
    rows = [line[len('MAGIC_INFO_V1 '):] for line in output.splitlines()
            if line.startswith('MAGIC_INFO_V1 ')]
    assert len(rows) == 1, output
    return json.loads(rows[0])['target']


def binary_command(client, payload):
    escaped = bytearray()
    for value in payload:
        if value in b'$#}*':
            escaped.extend((ord('}'), value ^ 0x20))
        else:
            escaped.append(value)
    client.connection.sendall(b'$' + escaped + f'#{sum(escaped) % 256:02x}'.encode())
    return client.reply()


def write(client, address, data):
    assert client.command(f'M{address:x},{len(data):x}:' + data.hex()) == b'OK'


def continue_core(client):
    send(client, 'c')
    assert client.byte() == b'+'


def interrupt(client):
    client.connection.sendall(b'\x03')
    stopped(client.reply())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('host')
    parser.add_argument('--backup-manifest', required=True, type=Path)
    parser.add_argument('--serial', default='COM9')
    parser.add_argument('--report', required=True, type=Path)
    parser.add_argument('--family', choices=('h5', 'c5'), default='h5')
    args = parser.parse_args()
    manifest = json.loads(args.backup_manifest.read_text(encoding='utf-8'))
    original = args.backup_manifest.with_name('backup.bin').read_bytes()
    assert hashlib.sha256(original).hexdigest() == manifest['sha256']
    flash_bytes = 524288 if args.family == 'c5' else 131072
    ram_bytes = 131072 if args.family == 'c5' else 32768
    fixture_magic = 0xc562cafe if args.family == 'c5' else 0x5030cafe
    expected_driver = 'STM32C5' if args.family == 'c5' else 'STM32H5'
    expected_device = 0x44e if args.family == 'c5' else 0x474
    flash_base = 0x08000000
    bank_bytes = flash_bytes // 2
    sectors = (flash_base + bank_bytes - 8192, flash_base + bank_bytes,
               flash_base + flash_bytes - 8192)
    boundary = ram_bytes // 2
    assert len(original) == flash_bytes
    report = {'nrst_connected': False, 'passed': False, 'bank_operations': []}
    console = Console(args.serial)
    client = Remote(args.host, 2022)
    live = Live(args.host, 2024)
    attached = running = in_flash = False
    try:
        before = console.snapshot()
        client.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        assert client.command('!') == b'OK'
        assert monitor(client, 'connect_rst disable')[0] == b'OK'
        assert monitor(client, 'frequency 400000')[0] == b'OK'
        assert monitor(client, 'swd_scan')[0] == b'OK'
        stopped(client.command('vAttach;1'))
        attached = True
        target = metadata(client)
        assert target['driver'] == expected_driver and target['can_flash'] and target['map_valid']
        assert int(target['device_id'], 0) & 0xfff == expected_device
        assert target['uid'] == manifest['target']['uid']
        assert int.from_bytes(memory(client, 0xe000ed00, 4), 'little') == int(target['cpuid'], 0)
        assert int.from_bytes(memory(client, 0x44024000, 4), 'little') == int(target['device_id'], 0)
        assert int.from_bytes(memory(client, 0x08fff80c, 2), 'little') == flash_bytes // 1024
        uid = ''.join(f'{int.from_bytes(memory(client, 0x08fff800 + index * 4, 4), "little"):08x}'
                      for index in range(3))
        assert uid == target['uid']
        regions = memory_map(client)
        assert sum(region['length'] for region in regions if region['type'] == 'flash') == flash_bytes
        report['target'] = target
        report['memory_map'] = regions
        print('PASS M33 identity/UID/signature agree with raw reads and backup', flush=True)

        for address, value in ((sectors[0], 0xa5), (sectors[1], 0x5a),
                               (flash_base + flash_bytes - 256, 0x3c)):
            assert memory(client, address, 256) == bytes([value]) * 256
        assert int.from_bytes(memory(client, 0x20000000, 4), 'little') == fixture_magic
        report['initial_both_bank_markers'] = True

        # MEM-AP writes across 1 KiB TAR and both physical SRAM1/SRAM2 boundaries.
        report['ram_write_alias_cases'] = []
        for offset in (0x3f0, boundary - 16, ram_bytes - 32):
            address = 0x20000000 + offset
            saved = memory(client, address, 32)
            pattern = bytes((offset + index * 37) & 255 for index in range(32))
            try:
                write(client, address, pattern)
                assert memory(client, address, 32) == pattern
                assert memory(client, 0x0a000000 + offset, 32) == pattern
                reply = live.read([(address, 32), (0x0a000000 + offset, 32)])
                assert all(isinstance(value, str) and bytes.fromhex(value) == pattern
                           for value in reply['data']), reply
            finally:
                write(client, address, saved)
            report['ram_write_alias_cases'].append(hex(address))
        print('PASS SRAM writes/readback/physical alias across TAR and SRAM bank boundaries', flush=True)

        exercise_core(client)
        report['single_step_hardware_breakpoint_continue_interrupt'] = True
        stopped(client.command('vRun;'))
        continue_core(client)
        running = True
        time.sleep(0.1)
        assert number(live.read([(0x20000000, 4)])["data"][0]) == fixture_magic
        interrupt(client)
        running = False
        report['software_reset_without_nrst'] = True
        print('PASS core debug and software reset with no physical nRST', flush=True)

        # Erase/program the last sector of bank 1, first and last sectors of bank 2.
        # Exercise escaped binary RSP and require neighboring-bank samples unchanged.
        for sector in sectors:
            other = sectors[1] if sector < sectors[1] else sectors[0]
            untouched = memory(client, other, 256)
            baseline = console.snapshot()
            in_flash = True
            assert client.command(f'vFlashErase:{sector:x},2000') == b'OK'
            for _ in range(5):
                assert live.call({'op': 'read', 'items': [{'addr': DHCSR, 'len': 4}]})['code'] == 'SWD_BUSY'
            busy = console.snapshot()
            assert busy['DIAG_TIME']['owner_calls'] == baseline['DIAG_TIME']['owner_calls']
            pattern = bytes(range(256))
            assert binary_command(client, f'vFlashWrite:{sector:x}:'.encode() + pattern) == b'OK'
            assert client.command('vFlashDone') == b'OK'
            in_flash = False
            assert memory(client, sector, 256) == pattern
            assert memory(client, sector + 0x2000 - 64, 64) == bytes([255]) * 64
            assert memory(client, other, 256) == untouched
            assert metadata(client)['uid'] == target['uid']
            assert live.read([(DHCSR, 4)])['data'][0] is not None
            report['bank_operations'].append({'sector': hex(sector), 'erased_bytes': 8192,
                'written_bytes': 256, 'busy_replies': 5, 'neighbor_sample_preserved': hex(other)})
            print(f'PASS erase/write/verify/ownership sector {sector:#010x}', flush=True)

        stopped(client.command('vRun;'))
        continue_core(client)
        running = True
        time.sleep(0.1)
        first = number(live.read([(0x20000018, 4)])['data'][0])
        time.sleep(0.2)
        assert number(live.read([(0x20000018, 4)])['data'][0]) != first
        interrupt(client)
        running = False
        report['wfi_wfe'] = []
        for mode in (1, 2):
            write(client, 0x20000008, mode.to_bytes(4, 'little'))
            continue_core(client)
            running = True
            time.sleep(0.15)
            states = []
            valid_sram = skipped_sram = 0
            for _ in range(12):
                reply = live.read([(DHCSR, 4)])
                state = number(reply['data'][0])
                assert not state & (1 << 17), hex(state)
                states.append(hex(state))
                sample = live.call({'op': 'read', 'items': [{'addr': 0x20000000, 'len': 4}]})
                if sample.get('ok'):
                    assert number(sample['data'][0]) == fixture_magic, sample
                    valid_sram += 1
                else:
                    assert sample.get('code') == 'SWD_BUSY', sample
                    skipped_sram += 1
            interrupt(client)
            running = False
            assert any(int(state, 0) & (1 << 18) for state in states), states
            write(client, 0x20000008, bytes(4))
            report['wfi_wfe'].append({'mode': mode, 'dhcsr': states,
                'valid_sram': valid_sram, 'safely_skipped_sram': skipped_sram})
        print('PASS WFI/WFE reads do not halt or wake the M33 core', flush=True)
        report['body_passed'] = True
    finally:
        try:
            if in_flash:
                assert client.command('vFlashDone') == b'OK'
            if running:
                interrupt(client)
            if attached:
                write(client, 0x20000008, bytes(4))
                detached_expected = [(address, memory(client, address, 32))
                    for address in (0x200003f0, 0x20000000 + boundary - 16,
                                    0x0a000000 + boundary - 16)]
                assert client.command('D') == b'OK'
                attached = False
                # A connected GDB owner without an attached target deliberately
                # blocks private MEM-AP. Finish its socket lifecycle first.
                client.close()
                idle(args.host, console)
                if report.get('body_passed'):
                    reply = live.read([(address, len(expected)) for address, expected in detached_expected])
                    assert [bytes.fromhex(value) for value in reply['data']] == [
                        expected for _, expected in detached_expected], reply
                    report['detached_boundary_alias_reads'] = True
        finally:
            client.close()
            live.close()
            try:
                idle(args.host, console)
                after = console.snapshot()
                coherent(after)
                report['final_diag'] = after
                assert after['DIAG_GDB']['recoveries'] == before['DIAG_GDB']['recoveries']
                assert after['DIAG_GDB']['io_errors'] == before['DIAG_GDB']['io_errors']
                report['passed'] = report.get('body_passed', False)
            finally:
                console.close()
                args.report.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
