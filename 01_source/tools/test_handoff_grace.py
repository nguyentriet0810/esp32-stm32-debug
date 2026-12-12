#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Real delayed ACK/FIN handoff: no scan, halt, reset or target-memory write.

Hold a control-only RSP owner, connect a successor, then release after 79-125 ms.
Also retain the original owner to verify the grace period never steals its session.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import socket
import time
from test_diagnostics import Console, coherent, idle
from test_discovery import discover
from test_gdb_transport import Remote
from test_live_watch import held_console_packet
from test_stm32_debug import send


def held_owner(host):
    client = Remote(host, 2022)
    try:
        client.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        assert client.command('!') == b'OK'
        send(client, 'qRcmd,' + b'version'.hex())
        held_console_packet(client)
        return client
    except BaseException:
        client.close()
        raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('host')
    parser.add_argument('--expect-version', default='0.8.4')
    parser.add_argument('--report', type=Path, required=True)
    args = parser.parse_args()
    _, probe = discover(args.host, 2023)
    assert probe['fw'] == args.expect_version and not probe['busy'], probe
    console = Console('COM9')
    report = {'probe': probe, 'release_cases': []}
    try:
        before = console.snapshot()
        for delay_ms in (79, 100, 125):
            idle(args.host, console)
            first = held_owner(args.host)
            second = None
            try:
                second = Remote(args.host, 2022)
                second.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
                with ThreadPoolExecutor(max_workers=1) as worker:
                    started = time.monotonic()
                    pending = worker.submit(second.command, '!')
                    time.sleep(delay_ms / 1000)
                    first.close()  # Deliberately abandon the held ACK; normal FIN releases owner.
                    assert pending.result(timeout=3) == b'OK'
                    elapsed = (time.monotonic() - started) * 1000
                assert delay_ms <= elapsed < 1000, elapsed
                report['release_cases'].append({'release_ms': delay_ms, 'reply_ms': round(elapsed, 3)})
                print(f'PASS successor after held owner releases at {delay_ms} ms', flush=True)
            finally:
                first.close()
                if second is not None:
                    second.close()
        idle(args.host, console)
        first = held_owner(args.host)
        second = None
        try:
            second = Remote(args.host, 2022)
            started = time.monotonic()
            rejected = False
            try:
                second.command('!')
            except (ConnectionError, ConnectionResetError):
                rejected = True
            elapsed = (time.monotonic() - started) * 1000
            assert rejected and 150 <= elapsed < 1000, (rejected, elapsed)
            first.connection.sendall(b'+')
            assert first.reply() == b'OK', 'Retained original owner was disrupted'
            report['retained_owner'] = {'rejected_successor_ms': round(elapsed, 3), 'original_preserved': True}
        finally:
            first.close()
            if second is not None:
                second.close()
        idle(args.host, console)
        final = console.snapshot()
        coherent(final)
        assert final['DIAG_GDB']['recoveries'] == before['DIAG_GDB']['recoveries']
        assert final['DIAG_GDB']['rejected'] == before['DIAG_GDB']['rejected'] + 1
        assert final['DIAG_GDB']['active'] == 'NO'
        report.update(before=before, final=final, passed=True)
        args.report.write_text(json.dumps(report, indent=2) + '\n')
        print('PASS bounded 200 ms handoff; retained owner remains exclusive', flush=True)
    finally:
        console.close()


if __name__ == '__main__':
    main()
