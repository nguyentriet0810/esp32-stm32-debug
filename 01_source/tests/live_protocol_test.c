/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file live_protocol_test.c @brief Adversarial bounds and serialization tests for ICD v1.1. */
#include "probe_live_protocol.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void);
static probe_memory_batch_t batch;
static char output[PROBE_LIVE_MAX_LINE_BYTES + 1U];

static probe_live_op_t parse(const char *text)
{
    return probe_live_parse(text, strlen(text), &batch);
}

int main(void)
{
    assert(parse("{\"op\":\"ping\"}") == PROBE_LIVE_PING);
    assert(parse(" \r\n{ \"op\" : \"ping\" }\t") == PROBE_LIVE_PING);
    assert(probe_live_parse(NULL, 1U, &batch) == PROBE_LIVE_INVALID);
    assert(probe_live_parse("{}", 2U, NULL) == PROBE_LIVE_INVALID);
    static const char *const invalid[] = {
        "",
        "{}",
        "[]",
        "null",
        "{\"op\":\"ping\"}{}",
        "{\"op\":\"read\"}",
        "{\"op\":\"ping\",\"items\":[]}",
        "{\"op\":\"ping\",\"op\":\"read\"}",
        "{\"op\":\"ping\",}",
        "{\"unknown\":true,\"op\":\"ping\"}",
        "{\"op\":\"read\",\"items\":[]}",
        "{\"op\":\"read\",\"items\":[{}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":0,\"len\":0}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":0,\"len\":257}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":0,\"addr\":1}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":-1,\"len\":4}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":1.5,\"len\":4}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":1e2,\"len\":4}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":00,\"len\":4}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":4294967296,\"len\":4}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":4294967295,\"len\":2}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":0,\"len\":4,\"x\":1}]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":0,\"len\":4},]}",
        "{\"op\":\"read\",\"items\":[{\"addr\":0,\"len\":4}],\"op\":\"read\"}",
        "{\"op\":\"write\"}",
        "{\"op\":\"p\\u0069ng\"}"};
    for (size_t index = 0U; index < sizeof(invalid) / sizeof(invalid[0]); ++index)
    {
        assert(parse(invalid[index]) == PROBE_LIVE_INVALID);
    }

    assert(parse("{\"items\":[{\"len\":4,\"addr\":536870912},{\"addr\":4294967295,\"len\":1}],"
                 "\"op\":\"read\"}") == PROBE_LIVE_READ);
    assert(batch.count == 2U && batch.total == 5U);
    assert(batch.items[0].address == UINT32_C(0x20000000));
    assert(batch.items[1].offset == 4U && !batch.items[0].valid);
    batch.items[0].valid = true;
    batch.data[0] = 1U;
    size_t count =
        probe_live_encode(PROBE_LIVE_READ, PROBE_MEMORY_OK, &batch, 123U, output, sizeof(output));
    assert(count == strlen(output));
    assert(strcmp(output, "{\"ok\":true,\"ts\":123,\"data\":[\"01000000\",null]}\n") == 0);
    (void)puts(output);
    assert(probe_live_encode(PROBE_LIVE_READ, PROBE_MEMORY_OK, &batch, 123U, output, count + 1U) ==
           count);
    assert(probe_live_encode(PROBE_LIVE_READ, PROBE_MEMORY_OK, &batch, 123U, output, count) == 0U);
    assert(output[0] == '\0');

    assert(probe_live_encode(PROBE_LIVE_PING, PROBE_MEMORY_OK, NULL, 0U, output, sizeof(output)) >
           0U);
    (void)puts(output);
    const probe_memory_result_t errors[] = {PROBE_MEMORY_BUSY, PROBE_MEMORY_SLEEP,
                                            PROBE_MEMORY_NO_TARGET, PROBE_MEMORY_FAULT,
                                            PROBE_MEMORY_BAD_REQUEST};
    const char *const codes[] = {"SWD_BUSY", "SWD_BUSY", "NO_TARGET", "MEM_FAULT", "BAD_REQUEST"};
    for (size_t index = 0U; index < sizeof(errors) / sizeof(errors[0]); ++index)
    {
        assert(probe_live_encode(PROBE_LIVE_READ, errors[index], NULL, 0U, output, sizeof(output)) >
               0U);
        assert(strstr(output, codes[index]) != NULL);
    }
    struct
    {
        char before;
        char bytes[4];
        char after;
    } guard = {.before = 'a', .after = 'z'};
    assert(probe_live_encode(PROBE_LIVE_PING, PROBE_MEMORY_OK, NULL, 0U, guard.bytes,
                             sizeof(guard.bytes)) == 0U);
    assert(guard.before == 'a' && guard.after == 'z' && guard.bytes[0] == '\0');

    char request[4096] = "{\"op\":\"read\",\"items\":[";
    size_t used = strlen(request);
    for (size_t index = 0U; index < 33U; ++index)
    {
        const int written = snprintf(&request[used], sizeof(request) - used,
                                     "%s{\"addr\":536870912,\"len\":32}", index ? "," : "");
        assert(written > 0 && (size_t)written < sizeof(request) - used);
        used += (size_t)written;
        (void)memcpy(&request[used], "]}", 3U);
        const probe_live_op_t op = parse(request);
        if (index < 32U)
        {
            assert(op == PROBE_LIVE_READ);
        }
        else
        {
            assert(op == PROBE_LIVE_INVALID);
        }
        if (index == 31U)
        {
            assert(batch.total == 1024U);
            for (size_t item = 0U; item < batch.count; ++item)
            {
                batch.items[item].valid = true;
            }
            assert(probe_live_encode(PROBE_LIVE_READ, PROBE_MEMORY_OK, &batch, UINT32_MAX, output,
                                     sizeof(output)) > 2048U);
            assert(strlen(output) < PROBE_LIVE_MAX_LINE_BYTES);
        }
    }
    assert(parse("{\"op\":\"read\",\"items\":[{\"addr\":0,\"len\":256},{\"addr\":0,\"len\":256},{"
                 "\"addr\":0,\"len\":256},{\"addr\":0,\"len\":256},{\"addr\":0,\"len\":1}]}") ==
           PROBE_LIVE_INVALID);
    (void)memset(request, ' ', sizeof(request));
    assert(probe_live_parse(request, sizeof(request), &batch) == PROBE_LIVE_INVALID);

    /* Length-delimited mutation coverage includes embedded NUL and all byte values. */
    static const char seed[] = "{\"op\":\"read\",\"items\":[{\"addr\":536870912,\"len\":4}]}";
    for (size_t offset = 0U; offset < sizeof(seed) - 1U; ++offset)
    {
        for (unsigned int value = 0U; value <= 255U; ++value)
        {
            (void)memcpy(request, seed, sizeof(seed));
            request[offset] = (char)(unsigned char)value;
            (void)probe_live_parse(request, sizeof(seed) - 1U, &batch);
            assert(batch.count <= PROBE_MEMORY_MAX_ITEMS && batch.total <= PROBE_MEMORY_MAX_BYTES);
        }
    }
    (void)puts("PASS bounded NDJSON parser, limits, error codes, hex output and mutation coverage");
    return 0;
}
