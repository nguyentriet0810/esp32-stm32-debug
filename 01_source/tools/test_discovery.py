#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
"""Check live LAN Discovery v1 and its busy state without sending SWD commands."""
import argparse
import json
import socket
import sys
import time

REQUEST = b"MAGIC_DISCOVER_V1"


def discover(host, port, request=REQUEST, timeout=1.0):
    """Validate a reply, retrying positive UDP requests at most three times on timeout."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
        client.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        client.settimeout(timeout)
        attempts = 3 if request == REQUEST else 1
        for attempt in range(attempts):
            client.sendto(request, (host, port))
            try:
                data, source = client.recvfrom(1024)
                break
            except socket.timeout:
                if attempt + 1 == attempts:
                    raise
                print(f'Discovery response timeout; retry {attempt + 2}/{attempts}',
                      file=sys.stderr, flush=True)
    assert 0 < len(data) <= 512, "Discovery reply exceeds the protocol bound"
    reply = json.loads(data)
    assert reply["proto"] == 1
    assert isinstance(reply["busy"], bool)
    assert 1 <= reply["port"] <= 65535
    assert reply["mode"] in ("ap", "sta", "apsta")
    assert len(reply["id"]) == 18 and reply["id"].startswith("magic-")
    assert all(char in "0123456789abcdef" for char in reply["id"][6:])
    assert reply["name"] == "MAGIC Probe " + reply["id"][6:]
    if "rssi" in reply:
        assert -120 <= reply["rssi"] <= 0
    return source[0], reply


def main():
    """Check replies, rejected datagrams and idle/busy/idle across a TCP reservation."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    parser.add_argument("--port", type=int, default=2023)
    parser.add_argument("--expect-version", default="0.8.1")
    parser.add_argument("--expect-id")
    args = parser.parse_args()
    host, reply = discover(args.host, args.port)
    assert reply["fw"] == args.expect_version, reply
    if args.expect_id:
        assert reply["id"] == args.expect_id, reply
    print("PASS live discovery:", json.dumps(reply, sort_keys=True))
    for invalid in (b"", REQUEST + b"\x00", REQUEST + b"extra", b"MAGIC_DISCOVER_V2"):
        try:
            discover(host, args.port, invalid, timeout=0.15)
        except socket.timeout:
            continue
        raise AssertionError(f"Malformed request received a response: {invalid!r}")
    print("PASS malformed datagrams are ignored")
    if reply["busy"]:
        print("SKIP TCP ownership test: an existing client owns the probe")
        return
    with socket.create_connection((host, reply["port"]), timeout=3):
        _, busy = discover(host, args.port)
        assert busy["id"] == reply["id"] and busy["busy"], busy
    deadline = time.monotonic() + 5
    while True:
        _, idle = discover(host, args.port)
        assert idle["id"] == reply["id"]
        if not idle["busy"]:
            break
        assert time.monotonic() < deadline, "TCP close did not release the reservation"
        time.sleep(0.05)
    print("PASS discovery stays responsive during GDB ownership; busy returns to idle")


if __name__ == "__main__":
    main()
