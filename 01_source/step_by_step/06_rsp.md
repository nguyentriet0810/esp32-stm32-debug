# 06 · Tự ghép một gói GDB từ dòng byte TCP

[Trước](05_udp.md) · [Danh mục](README.md) · [Tiếp](07_swd.md)

**Đích đến** là viết một bộ nhận tối giản cho một lệnh GDB rồi tự làm nó thất bại.
Các bài 06–10 chạy trên PC. Giữ nguyên project ESP32 bài 05.
Nếu vừa mở terminal, quay lại [bước 5 bài 01](01_project.md#bước-5-build-đúng-project).

## Bước 1. Tính bằng tay

UDP bảo toàn ranh giới gói. TCP 2022 cung cấp một luồng byte. Hai lần gửi có thể đến
trong một lần nhận, và một lệnh có thể bị chia thành nhiều đoạn.

GDB dùng Remote Serial Protocol (RSP). Với lệnh hỏi lý do dừng, gói ASCII là `$?#3f`.

| Phần | Ý nghĩa |
| --- | --- |
| `$` | Bắt đầu gói |
| `?` | Nội dung lệnh, mã ASCII 0x3F |
| `#` | Kết thúc nội dung |
| `3f` | Tổng byte nội dung modulo 256, biểu diễn bằng hai chữ số hex |

Tự tính tổng cho `OK` trước khi gõ. Chỉ cộng byte giữa hai dấu phân cách.

## Bước 2. Viết chương trình trên PC

Tạo `practice/rsp_test.c`. Viết `checksum` trước. Sau đó dùng `feed` để nhận từng byte
và trả về `0` khi còn thiếu, `1` khi gói hợp lệ hoặc `-1` khi lỗi.

```c
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct
{
    char frame[64];
    size_t used;
} receiver_t;

static uint8_t checksum(const char *text, size_t length)
{
    uint8_t sum = 0U;
    for (size_t i = 0; i < length; ++i)
    {
        sum = (uint8_t)(sum + (unsigned char)text[i]);
    }
    return sum;
}

static int feed(receiver_t *rx, char byte)
{
    if (byte == '$')
    {
        rx->used = 0U;
    }
    else if (rx->used == 0U)
    {
        return 0;
    }
    if (rx->used == sizeof(rx->frame))
    {
        rx->used = 0U;
        return -1;
    }
    rx->frame[rx->used++] = byte;
    const size_t n = rx->used;
    if (n < 4U || rx->frame[n - 3U] != '#')
    {
        return 0;
    }
    char expected[3];
    const uint8_t sum = checksum(rx->frame + 1, n - 4U);
    snprintf(expected, sizeof(expected), "%02x", (unsigned int)sum);
    rx->used = 0U;
    return memcmp(expected, rx->frame + n - 2U, 2U) == 0 ? 1 : -1;
}

int main(void)
{
    receiver_t rx = {0};
    assert(checksum("OK", 2U) == 0x9aU);
    assert(feed(&rx, '$') == 0);
    assert(feed(&rx, '?') == 0);
    assert(feed(&rx, '#') == 0);
    assert(feed(&rx, '3') == 0);
    assert(feed(&rx, 'f') == 1);
    const char bad[] = "$?#00";
    int result = 0;
    for (size_t i = 0U; i < strlen(bad); ++i)
    {
        result = feed(&rx, bad[i]);
    }
    assert(result == -1);
    puts("PASS RSP");
    return 0;
}
```

```powershell
& $cc -std=c11 -Wall -Wextra -Werror "$lab\rsp_test.c" -o "$labBuild\rsp.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\rsp.exe" }
```

**Dấu hiệu đạt** là `PASS RSP`. `0x4F + 0x4B = 0x9A`. Hiểu `n - 4` bằng cách gạch
đi một byte mở, một byte đóng và hai byte checksum. Kiểm tra `n < 4` trước phép trừ
để tránh số không dấu quay vòng.

## Bước 3. Biết phần nào giao cho thư viện

Ví dụ chỉ xử lý khung ASCII đơn giản với checksum chữ thường. Thử `$?#3F` và giải thích
vì sao ví dụ từ chối. Tự thêm phép đổi hai chữ số hex về số trước khi so sánh.
Bản thực còn cần xử lý escape, dữ liệu nhị phân, ACK, ngắt và timeout.

Mở [probe_debug.c](../components/probe_debug/probe_debug.c) theo thứ tự
`debug_listener` → `debug_receive` → `gdb_if_getchar` → `debug_poll`.
Tại đây chương trình gọi `gdb_packet_receive()` của [BMD](../external/blackmagic/src/gdb_packet.c)
để nhận cả gói, sau đó gọi `gdb_main` để thực hiện lệnh. Bộ nhận thử nghiệm không thay thế BMD.

**Bài kiểm tra phiên thật trên PC**. Chạy lệnh sau để mô phỏng ngắt kết nối và tranh chấp
owner bằng các hàm lấy từ firmware.

```powershell
& $probePython .\tools\test_session_host.py --cc $cc --mutations
```

`--mutations` tạo biến thể cố tình sai trong thư mục kiểm thử. Một phép thử tốt phải phát
hiện được lỗi đó. Khi thấy `PASS regression rejects mutation`, hãy đọc tên lỗi vừa phát hiện.
