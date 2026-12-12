/* SPDX-License-Identifier: GPL-3.0-or-later */
/**
 * @file probe_live_protocol.c
 * @brief Strict, bounded JSON grammar for ping and unsigned-integer memory batches.
 *
 * Known keys may appear in either order. Escaped key/op aliases, unknown/duplicate keys,
 * non-integer numbers, trailing data and address wraparound are rejected explicitly.
 */
#include "probe_live_protocol.h"
#include <inttypes.h>
#include <stdio.h>
#include <string.h>

typedef struct
{
    const char *data;
    size_t length;
    size_t position;
} live_cursor_t;

/** @brief Skip JSON whitespace while respecting the received byte count. */
static void live_space(live_cursor_t *cursor)
{
    while (cursor->position < cursor->length)
    {
        const char value = cursor->data[cursor->position];
        if ((value != ' ') && (value != '\r') && (value != '\n') && (value != '\t'))
        {
            break;
        }
        ++cursor->position;
    }
}

/** @brief Consume one matching delimiter after optional whitespace. */
static bool live_char(live_cursor_t *cursor, char value)
{
    live_space(cursor);
    const bool matches =
        (cursor->position < cursor->length) && (cursor->data[cursor->position] == value);
    if (matches)
    {
        ++cursor->position;
    }
    return matches;
}

/** @brief Match an exact token without reading beyond the current frame. */
static bool live_word(live_cursor_t *cursor, const char *word)
{
    live_space(cursor);
    const size_t length = strlen(word);
    const bool matches = (length <= cursor->length - cursor->position) &&
                         (memcmp(&cursor->data[cursor->position], word, length) == 0);
    if (matches)
    {
        cursor->position += length;
    }
    return matches;
}

/** @brief Reject leading zeros and detect overflow before multiplying by ten. */
static bool live_number(live_cursor_t *cursor, uint32_t *number)
{
    live_space(cursor);
    const size_t begin = cursor->position;
    uint32_t value = 0U;
    while (cursor->position < cursor->length)
    {
        const char byte = cursor->data[cursor->position];
        if ((byte < '0') || (byte > '9'))
        {
            break;
        }
        const uint32_t digit = (uint32_t)(byte - '0');
        if ((value > (UINT32_MAX - digit) / 10U) ||
            ((cursor->position > begin) && (cursor->data[begin] == '0')))
        {
            return false;
        }
        value = value * 10U + digit;
        ++cursor->position;
    }
    *number = value;
    return cursor->position > begin;
}

/** @brief Parse one address and length pair in either order without duplicate keys. */
static bool live_item(live_cursor_t *cursor, probe_memory_item_t *item)
{
    unsigned int seen = 0U;
    if (!live_char(cursor, '{'))
    {
        return false;
    }
    for (size_t index = 0U; index < 2U; ++index)
    {
        const unsigned int key = live_word(cursor, "\"addr\"")  ? 1U
                                 : live_word(cursor, "\"len\"") ? 2U
                                                                : 0U;
        uint32_t value = 0U;
        if ((key == 0U) || ((seen & key) != 0U) || !live_char(cursor, ':') ||
            !live_number(cursor, &value))
        {
            return false;
        }
        seen |= key;
        if (key == 1U)
        {
            item->address = value;
        }
        else
        {
            if ((value == 0U) || (value > PROBE_MEMORY_MAX_ITEM_BYTES))
            {
                return false;
            }
            item->length = (uint16_t)value;
        }
        if (index == 0U && !live_char(cursor, ','))
        {
            return false;
        }
    }
    return (seen == 3U) && live_char(cursor, '}') &&
           ((uint64_t)item->address + item->length <= UINT64_C(0x100000000));
}

/** @brief Pack item offsets into the shared byte budget in request order. */
static bool live_items(live_cursor_t *cursor, probe_memory_batch_t *batch)
{
    if (!live_char(cursor, '['))
    {
        return false;
    }
    for (size_t index = 0U; index < PROBE_MEMORY_MAX_ITEMS; ++index)
    {
        probe_memory_item_t *item = &batch->items[index];
        if (!live_item(cursor, item) || (batch->total + item->length > PROBE_MEMORY_MAX_BYTES))
        {
            return false;
        }
        /* Only these local offsets advance. The requested target addresses may be disjoint. */
        item->offset = (uint16_t)batch->total;
        batch->total += item->length;
        ++batch->count;
        if (live_char(cursor, ']'))
        {
            return true;
        }
        if (!live_char(cursor, ','))
        {
            return false;
        }
    }
    return false;
}

/** @brief Accept one complete ping or read object with no trailing tokens. */
probe_live_op_t probe_live_parse(const char *line, size_t length, probe_memory_batch_t *batch)
{
    probe_live_op_t op = PROBE_LIVE_INVALID;
    if (batch != NULL)
    {
        (void)memset(batch, 0, sizeof(*batch));
    }
    if ((line != NULL) && (batch != NULL) && (length > 0U) && (length < PROBE_LIVE_MAX_LINE_BYTES))
    {
        live_cursor_t cursor = {.data = line, .length = length};
        unsigned int seen = 0U;
        if (!live_char(&cursor, '{'))
        {
            return PROBE_LIVE_INVALID;
        }
        for (size_t index = 0U; index < 2U; ++index)
        {
            const unsigned int key = live_word(&cursor, "\"op\"")      ? 1U
                                     : live_word(&cursor, "\"items\"") ? 2U
                                                                       : 0U;
            if ((key == 0U) || ((seen & key) != 0U) || !live_char(&cursor, ':'))
            {
                return PROBE_LIVE_INVALID;
            }
            seen |= key;
            if (key == 1U)
            {
                op = live_word(&cursor, "\"ping\"")   ? PROBE_LIVE_PING
                     : live_word(&cursor, "\"read\"") ? PROBE_LIVE_READ
                                                      : PROBE_LIVE_INVALID;
                if (op == PROBE_LIVE_INVALID)
                {
                    return op;
                }
            }
            else if (!live_items(&cursor, batch))
            {
                return PROBE_LIVE_INVALID;
            }
            if (live_char(&cursor, '}'))
            {
                live_space(&cursor);
                if ((cursor.position == cursor.length) &&
                    (((op == PROBE_LIVE_PING) && (seen == 1U)) ||
                     ((op == PROBE_LIVE_READ) && (seen == 3U))))
                {
                    return op;
                }
                return PROBE_LIVE_INVALID;
            }
            if (!live_char(&cursor, ','))
            {
                return PROBE_LIVE_INVALID;
            }
        }
    }
    return PROBE_LIVE_INVALID;
}

/** @brief Append a complete response fragment only when its terminator also fits. */
static bool live_append(char *output, size_t capacity, size_t *used, const char *text)
{
    const size_t length = strlen(text);
    const bool fits = (*used < capacity) && (length < capacity - *used);
    if (fits)
    {
        (void)memcpy(&output[*used], text, length + 1U);
        *used += length;
    }
    return fits;
}

/** @brief Encode valid ranges as hex and preserve failed positions with JSON null. */
size_t probe_live_encode(probe_live_op_t op, probe_memory_result_t result,
                         const probe_memory_batch_t *batch, uint32_t timestamp, char *output,
                         size_t capacity)
{
    if ((output == NULL) || (capacity == 0U))
    {
        return 0U;
    }
    output[0] = '\0';
    size_t used = 0U;
    bool valid = false;
    if (op == PROBE_LIVE_PING)
    {
        valid = live_append(output, capacity, &used,
                            "{\"ok\":true,\"proto\":1,\"maxItems\":32,\"maxBytes\":1024}\n");
    }
    else if ((op == PROBE_LIVE_READ) && (result == PROBE_MEMORY_OK) && (batch != NULL) &&
             (batch->count > 0U) && (batch->count <= PROBE_MEMORY_MAX_ITEMS))
    {
        char prefix[48] = {0};
        (void)snprintf(prefix, sizeof(prefix), "{\"ok\":true,\"ts\":%" PRIu32 ",\"data\":[",
                       timestamp);
        valid = live_append(output, capacity, &used, prefix);
        for (size_t index = 0U; (index < batch->count) && valid; ++index)
        {
            const probe_memory_item_t *item = &batch->items[index];
            if (index != 0U)
            {
                valid = live_append(output, capacity, &used, ",");
            }
            if (!valid)
            {
                break;
            }
            if (!item->valid)
            {
                valid = live_append(output, capacity, &used, "null");
            }
            else if ((item->length == 0U) || (item->length > PROBE_MEMORY_MAX_ITEM_BYTES) ||
                     ((size_t)item->offset + item->length > PROBE_MEMORY_MAX_BYTES))
            {
                valid = false;
            }
            else
            {
                valid = live_append(output, capacity, &used, "\"");
                static const char hex[] = "0123456789abcdef";
                for (size_t byte = 0U; (byte < item->length) && valid; ++byte)
                {
                    const uint8_t value = batch->data[(size_t)item->offset + byte];
                    valid = (used < capacity) && (capacity - used > 2U);
                    if (valid)
                    {
                        output[used++] = hex[value >> 4U];
                        output[used++] = hex[value & 0x0fU];
                        output[used] = '\0';
                    }
                }
                if (valid)
                {
                    valid = live_append(output, capacity, &used, "\"");
                }
            }
        }
        if (valid)
        {
            valid = live_append(output, capacity, &used, "]}\n");
        }
    }
    else
    {
        const char *code = "BAD_REQUEST";
        if (op != PROBE_LIVE_INVALID)
        {
            if (result == PROBE_MEMORY_BUSY)
            {
                code = "SWD_BUSY";
            }
            else if (result == PROBE_MEMORY_SLEEP)
            {
                code = "SWD_BUSY";
            }
            else if (result == PROBE_MEMORY_NO_TARGET)
            {
                code = "NO_TARGET";
            }
            else if (result == PROBE_MEMORY_FAULT)
            {
                code = "MEM_FAULT";
            }
        }
        /* Keep the retryable SWD_BUSY code on the wire. Diagnostics count sleep separately. */
        const char *detail = (result == PROBE_MEMORY_SLEEP)
                                 ? "Target sleeping; system memory bus unavailable"
                                 : code;
        const int count = snprintf(
            output, capacity, "{\"ok\":false,\"code\":\"%s\",\"error\":\"%s\"}\n", code, detail);
        valid = (count > 0) && ((size_t)count < capacity);
        if (valid)
        {
            used = (size_t)count;
        }
    }
    if (!valid || (used > PROBE_LIVE_MAX_LINE_BYTES))
    {
        output[0] = '\0';
        used = 0U;
    }
    return used;
}
