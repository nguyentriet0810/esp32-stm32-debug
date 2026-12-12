/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file discovery_test.c @brief Bounds and extension-contract tests for the production codec. */
#include "probe_discovery_protocol.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void);

int main(void)
{
    static const char request[] = "MAGIC_DISCOVER_V1";
    assert(probe_discovery_is_request(request, sizeof(request) - 1U));
    assert(!probe_discovery_is_request(NULL, sizeof(request) - 1U));
    assert(!probe_discovery_is_request(request, 0U));
    assert(!probe_discovery_is_request(request, sizeof(request) - 2U));
    assert(!probe_discovery_is_request(request, sizeof(request)));
    assert(!probe_discovery_is_request("MAGIC_DISCOVER_V2", sizeof(request) - 1U));
    assert(!probe_discovery_is_request("MAGIC_DISCOVER_V1\n", sizeof(request)));
    assert(!probe_discovery_is_request("MAGIC_DISCOVER_V1extra", sizeof(request) + 4U));

    probe_discovery_info_t info = {.mac = {0x00U, 0x11U, 0x22U, 0xaaU, 0xbbU, 0xffU},
                                   .firmware = "0.5.0",
                                   .mode = "apsta",
                                   .port = 2022U,
                                   .rssi_valid = true,
                                   .rssi = -54};
    char reply[PROBE_DISCOVERY_MAX_REPLY_BYTES + 1U] = {0};
    size_t length = probe_discovery_encode(&info, reply, sizeof(reply));
    assert(length == strlen(reply));
    assert(length <= PROBE_DISCOVERY_MAX_REPLY_BYTES);
    assert(strcmp(reply, "{\"proto\":1,\"id\":\"magic-001122aabbff\","
                         "\"name\":\"MAGIC Probe 001122aabbff\",\"port\":2022,"
                         "\"fw\":\"0.5.0\",\"mode\":\"apsta\",\"busy\":false,\"rssi\":-54,"
                         "\"caps\":[\"swd\",\"connect-rst\",\"memory-map\",\"magic-info\"]}") == 0);
    (void)puts(reply);

    /* Every input byte must contribute to the immutable ID, including the first half. */
    info.mac[0] = 0x01U;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) > 0U);
    assert(strstr(reply, "magic-011122aabbff") != NULL);
    info.mac[0] = 0x00U;

    info.busy = true;
    info.live_watch_port = 2024U;
    info.mode = "sta";
    info.rssi = -120;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) > 0U);
    assert(strstr(reply, "\"busy\":true") != NULL);
    (void)puts(reply);
    info.rssi = 0;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) > 0U);

    info.mode = "ap";
    info.rssi_valid = false;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) > 0U);
    assert(strstr(reply, "rssi") == NULL);
    (void)puts(reply);

    /* A failed/truncated encoding must never be mistaken for a sendable JSON response. */
    length = strlen(reply);
    assert(probe_discovery_encode(&info, reply, length + 1U) == length);
    assert(probe_discovery_encode(&info, reply, length) == 0U);
    assert(reply[0] == '\0');
    struct
    {
        char before;
        char bytes[4];
        char after;
    } guarded = {.before = 'a', .after = 'z'};
    assert(probe_discovery_encode(&info, guarded.bytes, sizeof(guarded.bytes)) == 0U);
    assert(guarded.before == 'a');
    assert(guarded.after == 'z');
    assert(guarded.bytes[0] == '\0');
    assert(probe_discovery_encode(&info, NULL, sizeof(reply)) == 0U);
    assert(probe_discovery_encode(&info, reply, 0U) == 0U);
    assert(probe_discovery_encode(NULL, reply, sizeof(reply)) == 0U);
    assert(reply[0] == '\0');

    const char *const invalid_versions[] = {
        NULL, "", "bad\"version", "bad\\version", "bad\n", "012345678901234567890123456789012"};
    for (size_t index = 0U; index < sizeof(invalid_versions) / sizeof(invalid_versions[0]); ++index)
    {
        info.firmware = invalid_versions[index];
        assert(probe_discovery_encode(&info, reply, sizeof(reply)) == 0U);
    }
    info.firmware = "01234567890123456789012345678901";
    info.port = UINT16_MAX;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) > 0U);
    (void)puts(reply);
    info.port = 0U;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) == 0U);
    info.port = 2022U;
    info.mode = NULL;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) == 0U);
    info.mode = "invalid";
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) == 0U);
    info.mode = "sta";
    info.rssi_valid = true;
    info.rssi = -121;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) == 0U);
    info.rssi = 1;
    assert(probe_discovery_encode(&info, reply, sizeof(reply)) == 0U);
    return 0;
}
