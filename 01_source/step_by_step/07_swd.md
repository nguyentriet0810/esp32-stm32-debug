# 07 · Từ một số nguyên đến các bit trên SWDIO

[Trước](06_rsp.md) · [Danh mục](README.md) · [Tiếp](08_identity.md)

**Đích đến** là tự viết ba thao tác mà bạn sẽ gặp trong driver SWD, gồm tách bit,
ghép lại và tính parity. Bài chạy trên PC, không phát xung ra chân thật.

## Bước 1. Thử trên giấy

Viết `0x4B` thành `01001011`. Ta thường viết bit cao ở bên trái. Trên đường truyền
LSB-first, bit số 0 đi trước. Đọc từ phải sang trái sẽ được `11010010`.
Có bốn bit 1 nên bit parity chẵn là 0. Nếu thay bằng `0x4A` thì sao?

## Bước 2. Viết và kiểm tra vòng lặp

Tạo `practice/swd_test.c`.

```c
#include <assert.h>
#include <stdint.h>
#include <stdio.h>

static uint32_t shift_out(uint32_t word, uint8_t bits[32])
{
    uint32_t parity = 0U;
    for (unsigned int i = 0U; i < 32U; ++i)
    {
        bits[i] = (uint8_t)(word & 1U);
        parity ^= bits[i];
        word >>= 1U;
    }
    return parity;
}

static uint32_t shift_in(const uint8_t bits[32])
{
    uint32_t word = 0U;
    for (unsigned int i = 0U; i < 32U; ++i)
    {
        word |= (uint32_t)bits[i] << i;
    }
    return word;
}

int main(void)
{
    uint8_t bits[32] = {0};
    assert(shift_out(0x4bU, bits) == 0U);
    for (unsigned int i = 0U; i < 8U; ++i)
    {
        putchar('0' + bits[i]);
    }
    putchar('\n');
    assert(shift_in(bits) == 0x4bU);
    assert(shift_out(0x4aU, bits) == 1U);
    assert(shift_out(UINT32_C(0x80000001), bits) == 0U);
    assert(shift_in(bits) == UINT32_C(0x80000001));
    puts("PASS SWD bits");
    return 0;
}
```

```powershell
& $cc -std=c11 -Wall -Wextra -Werror "$lab\swd_test.c" -o "$labBuild\swd.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\swd.exe" }
```

**Dấu hiệu đạt** là `11010010` và `PASS SWD bits`. Ba toán tử quan trọng là
`& 1U` lấy bit cuối, `^=` đảo parity mỗi lần gặp 1 và `>>= 1U` đưa bit kế xuống cuối.
Khi ghép, ta ép kiểu sang `uint32_t` trước khi dịch để có thể đặt bit số 31.

## Bước 3. Thay mảng bằng phần cứng trong suy nghĩ

Mở [probe_swd.c](../components/probe_debug/port/probe_swd.c) và tìm từng cặp sau.

| Bài trên PC | Firmware ESP32-S3 |
| --- | --- |
| `bits[i] = ...` | `swd_output` đặt dữ liệu khi SWCLK thấp, sau đó nâng xung. |
| Đọc `bits[i]` | `swd_input` lấy mẫu SWDIO qua dedicated GPIO rồi ghép bit. |
| `parity ^= ...` | `swd_read_parity` so sánh parity nhận được với `__builtin_parity`. |
| Không cần đổi hướng mảng | `swd_turnaround` nhả hoặc giành lại SWDIO khi đổi bên phát. |

Ở 240 MHz, để tạo 400 kHz cần ngân sách danh nghĩa `240000000 / (2 × 400000) = 300`
chu kỳ CPU cho mỗi nửa xung. `swd_wait` dùng bộ đếm chu kỳ. Một lần ngắt có thể làm xung
kéo dài. Tìm nhánh gán lại `edge = now` và giải thích tác dụng của nó.

**Tự làm**. Lật `bits[5]` bằng XOR với 1 sau khi gửi. Kiểm tra rằng dữ liệu ghép lại
thay đổi. Nếu lật hai bit, parity chẵn có phát hiện được mọi lỗi không?

<details><summary>Đáp án</summary>

Không. Hai lần lật giữ nguyên tính chẵn lẻ của tổng số bit 1. Parity chỉ là một lớp
kiểm tra. Mô phỏng trên PC cũng chưa kiểm chứng timing, ACK, nhiễu hay đổi hướng điện thực tế.

</details>
