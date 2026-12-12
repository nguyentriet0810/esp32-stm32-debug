/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file diagnostics_test.c @brief Counter semantics, overflow and concurrent coherent snapshots.
 */
#include "probe_diagnostics.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <windows.h>
#include "freertos/portmacro.h"

int main(void);
static volatile LONG host_lock;
static portMUX_TYPE *expected_lock;

void diagnostics_test_enter(portMUX_TYPE *lock)
{
    assert(lock != NULL);
    while (InterlockedCompareExchange(&host_lock, 1L, 0L) != 0L)
    {
        (void)SwitchToThread();
    }
    if (expected_lock == NULL)
    {
        expected_lock = lock;
    }
    assert(lock == expected_lock);
}

void diagnostics_test_exit(portMUX_TYPE *lock)
{
    assert(lock == expected_lock);
    assert(InterlockedExchange(&host_lock, 0L) == 1L);
}

static DWORD WINAPI writer(LPVOID context)
{
    (void)context;
    for (unsigned int index = 0U; index < 10000U; ++index)
    {
        probe_diagnostics_live_owner(1U, 2U);
        probe_diagnostics_gdb_transfer(1U, true);
    }
    return 0U;
}

static void concurrent_snapshots(void)
{
    probe_diagnostics_t before = {0};
    probe_diagnostics_get(&before);
    HANDLE writers[2] = {NULL, NULL};
    for (size_t index = 0U; index < 2U; ++index)
    {
        writers[index] = CreateThread(NULL, 0U, writer, NULL, 0U, NULL);
        assert(writers[index] != NULL);
    }
    probe_diagnostics_t snapshot = {0};
    do
    {
        probe_diagnostics_get(&snapshot);
        const uint64_t count = snapshot.owner.count - before.owner.count;
        assert(snapshot.owner.count == snapshot.wait.count);
        assert(snapshot.owner.total_us - before.owner.total_us == count * 2U);
        assert(snapshot.wait.total_us - before.wait.total_us == count);
    } while (WaitForMultipleObjects(2U, writers, TRUE, 0U) == WAIT_TIMEOUT);
    assert(WaitForMultipleObjects(2U, writers, TRUE, 5000U) == WAIT_OBJECT_0);
    for (size_t index = 0U; index < 2U; ++index)
    {
        assert(CloseHandle(writers[index]));
    }
    probe_diagnostics_get(&snapshot);
    assert(snapshot.owner.count - before.owner.count == 20000U);
    assert(snapshot.gdb_tx_bytes - before.gdb_tx_bytes == 20000U);
}

int main(void)
{
    probe_diagnostics_get(NULL);
    probe_diagnostics_t stats = {0};
    probe_diagnostics_t zero = {0};
    probe_diagnostics_get(&stats);
    assert(memcmp(&stats, &zero, sizeof(stats)) == 0);
    probe_diagnostics_connection((probe_diagnostics_channel_t)-1, PROBE_DIAGNOSTICS_OPEN);
    probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, (probe_diagnostics_connection_event_t)999);
    probe_diagnostics_live_result((probe_diagnostics_live_result_t)-1, true, 1U, 1U, 1U, 5U);
    probe_diagnostics_live_result((probe_diagnostics_live_result_t)999, true, 1U, 1U, 1U, 5U);
    probe_diagnostics_get(&stats);
    assert(memcmp(&stats, &zero, sizeof(stats)) == 0);

    const probe_diagnostics_channel_t channels[] = {PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_LIVE};
    for (size_t index = 0U; index < 2U; ++index)
    {
        probe_diagnostics_connection(channels[index], PROBE_DIAGNOSTICS_OPEN);
        probe_diagnostics_connection(channels[index], PROBE_DIAGNOSTICS_REJECT);
        probe_diagnostics_connection(channels[index], PROBE_DIAGNOSTICS_HANDOFF_ERROR);
        probe_diagnostics_connection(channels[index], PROBE_DIAGNOSTICS_IO_ERROR);
        probe_diagnostics_connection(channels[index], PROBE_DIAGNOSTICS_IDLE_TIMEOUT);
        probe_diagnostics_connection(channels[index], PROBE_DIAGNOSTICS_PROTOCOL_TIMEOUT);
    }
    probe_diagnostics_get(&stats);
    assert(stats.gdb.active && stats.live.active);
    assert(stats.gdb.opened == 1U && stats.live.rejected == 1U);
    assert(stats.live.handoff_errors == 1U && stats.gdb.io_errors == 1U);
    assert(stats.live.idle_timeouts == 1U);
    assert(stats.gdb.protocol_timeouts == 1U && stats.live.protocol_timeouts == 1U);
    probe_diagnostics_connection(PROBE_DIAGNOSTICS_GDB, PROBE_DIAGNOSTICS_CLOSE);
    probe_diagnostics_connection(PROBE_DIAGNOSTICS_LIVE, PROBE_DIAGNOSTICS_CLOSE);
    probe_diagnostics_gdb_packet();
    probe_diagnostics_gdb_recovery();
    probe_diagnostics_gdb_scan_release();
    probe_diagnostics_gdb_transfer(512U, false);
    probe_diagnostics_gdb_transfer(128U, true);

    probe_diagnostics_live_result(PROBE_DIAGNOSTICS_PING, true, 99U, 99U, 99U, 100U);
    probe_diagnostics_live_result(PROBE_DIAGNOSTICS_INVALID, true, 99U, 99U, 99U, 100U);
    probe_diagnostics_live_result(PROBE_DIAGNOSTICS_INVALID, false, 99U, 99U, 99U, 100U);
    probe_diagnostics_live_result(PROBE_DIAGNOSTICS_READ_OK, false, 2U, 1U, 8U, 500U);
    const probe_diagnostics_live_result_t outcomes[] = {
        PROBE_DIAGNOSTICS_READ_BUSY, PROBE_DIAGNOSTICS_READ_SLEEP, PROBE_DIAGNOSTICS_READ_NO_TARGET,
        PROBE_DIAGNOSTICS_READ_FAULT, PROBE_DIAGNOSTICS_READ_BAD_REQUEST};
    for (size_t index = 0U; index < 5U; ++index)
    {
        probe_diagnostics_live_result(outcomes[index], true, 99U, 99U, 99U, 20U);
    }
    probe_diagnostics_get(&stats);
    assert(!stats.gdb.active && !stats.live.active);
    assert(stats.gdb.opened == stats.gdb.closed && stats.live.opened == stats.live.closed);
    assert(stats.gdb_packets == 1U && stats.gdb_recoveries == 1U);
    assert(stats.gdb_scan_releases == 1U);
    assert(stats.gdb_rx_bytes == 512U && stats.gdb_tx_bytes == 128U);
    assert(stats.live_frames == 9U && stats.live_pings == 1U);
    assert(stats.live_invalid == 2U && stats.live_oversized == 1U);
    assert(stats.read.count == 6U && stats.read.total_us == 600U);
    assert(stats.read.last_us == 20U && stats.read.max_us == 500U);
    assert(stats.read_ok == 1U && stats.read_busy == 1U && stats.read_sleep == 1U);
    assert(stats.read_no_target == 1U && stats.read_fault == 1U && stats.read_bad_request == 1U);
    assert(stats.valid_items == 2U && stats.null_items == 1U && stats.sample_bytes == 8U);
    stats.live_frames = UINT64_MAX;
    probe_diagnostics_get(&stats);
    assert(stats.live_frames == 9U);
    concurrent_snapshots();
    probe_diagnostics_live_owner(UINT64_MAX - 1U, UINT64_MAX - 2U);
    probe_diagnostics_live_owner(10U, 20U);
    probe_diagnostics_get(&stats);
    assert(stats.wait.total_us == UINT64_MAX && stats.owner.total_us == UINT64_MAX);
    assert(stats.owner.last_us == 20U && stats.owner.max_us == UINT64_MAX - 2U);
    assert(host_lock == 0L);
    (void)puts("PASS diagnostic outcomes, saturation and concurrent coherent snapshots");
    return 0;
}
