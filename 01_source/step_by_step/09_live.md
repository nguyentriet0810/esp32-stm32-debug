# 09 · Tự làm một lượt Live Watch với RAM giả

[Trước](08_identity.md) · [Danh mục](README.md) · [Tiếp](10_ui.md)

**Bài toán**. PC yêu cầu hai biến. Biến thứ nhất đọc được, biến thứ hai nằm ngoài RAM
giả lập. Ta phải giữ nguyên thứ tự hai phần tử để giao diện không hiển thị nhầm biến.

## Bước 1. Thiết kế vùng RAM 4 byte

Cho RAM bắt đầu ở `0x20000000`, chứa `78 56 34 12`. Biến đầu dài 4 byte,
biến sau bắt đầu ở `0x20000004`. Hãy viết điều kiện để cả vùng nằm trong RAM.
Phép cộng hai số 32 bit có thể tràn. Hãy tăng độ rộng **trước** khi cộng.

Tạo `practice/live_test.c`. Bộ phân tích và mã hóa là của firmware. Phần bạn tự viết
là `read_fake_ram` thay cho giao dịch SWD.

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "probe_live_protocol.h"

static void read_fake_ram(probe_memory_batch_t *batch)
{
    const uint32_t base = UINT32_C(0x20000000);
    const uint8_t ram[] = {0x78, 0x56, 0x34, 0x12};
    for (size_t i = 0U; i < batch->count; ++i)
    {
        probe_memory_item_t *item = &batch->items[i];
        const uint64_t end = (uint64_t)item->address + item->length;
        item->valid = item->address >= base && end <= (uint64_t)base + sizeof(ram);
        if (item->valid)
        {
            memcpy(batch->data + item->offset, ram + (item->address - base), item->length);
        }
    }
}

int main(void)
{
    const char line[] = "{\"op\":\"read\",\"items\":["
                        "{\"addr\":536870912,\"len\":4},"
                        "{\"addr\":536870916,\"len\":4}]}";
    probe_memory_batch_t job = {0};
    const probe_live_op_t op = probe_live_parse(line, strlen(line), &job);
    assert(op == PROBE_LIVE_READ && job.count == 2U);
    assert(job.items[1].offset == 4U && job.total == 8U);
    read_fake_ram(&job);
    char reply[PROBE_LIVE_MAX_LINE_BYTES + 1U];
    const size_t n = probe_live_encode(op, PROBE_MEMORY_OK, &job, 123U, reply, sizeof(reply));
    assert(n != 0U);
    assert(strcmp(reply, "{\"ok\":true,\"ts\":123,\"data\":[\"78563412\",null]}\n") == 0);
    fputs(reply, stdout);
    return 0;
}
```

```powershell
$live = '.\components\probe_live_watch'
& $cc -std=c11 -Wall -Wextra -Werror "-I$live" -I.\components\probe_debug\include "$lab\live_test.c" "$live\probe_live_protocol.c" -o "$labBuild\live.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\live.exe" }
```

**Kết quả mong đợi**

```json
{"ok":true,"ts":123,"data":["78563412",null]}
```

`address` nằm trên STM32. `offset` nằm trong buffer của ESP32. `probe_live_parse`
đã kiểm tra giới hạn buffer trước khi ta gọi hàm giả lập. Dữ liệu trả về giữ thứ tự byte
trong RAM. Ở bài 08, ta in một word dạng số nên thấy thứ tự chữ số khác.

## Bước 2. Gắn từng bước với firmware

- [live_client](../components/probe_live_watch/probe_live_watch.c) ghép byte TCP đến dấu
  xuống dòng. `live_line` gửi yêu cầu đã phân tích vào `probe_debug_live_read`.
- [debug_live_submit](../components/probe_debug/probe_debug.c) sao chép công việc vào bộ đệm
  dùng chung. Nếu vẫn chờ nhận sau khoảng 10 ms, có thể hủy. Nếu owner đã nhận,
  phải đợi nó làm xong trước khi tái sử dụng vùng nhớ.
- [probe_mem_ap_read](../components/probe_debug/port/probe_mem_ap.c) lấy cổng truy cập
  bộ nhớ của chip. Nó kiểm tra vùng, trạng thái ngủ và danh tính khi dùng lại bản đồ đã lưu
  cho lượt đọc độc lập trên bus hệ thống. Một yêu cầu có thể gồm tối đa 32 vùng và 1.024 byte.
- [probe_live_encode](../components/probe_live_watch/probe_live_protocol.c) chỉ dùng
  các byte có `valid=true`. Cờ thành công của cả lượt và của từng vùng khác nhau.

## Bước 3. Thay dữ liệu và dự đoán

Đổi vùng thứ hai sang địa chỉ `536870914` và độ dài 2. Sửa tổng từ 8 thành 6,
đổi `null` thành chuỗi `"3412"` trong phép so sánh rồi chạy lại. Nếu đổi độ dài thành 3,
vùng vượt RAM một byte và phải trở lại `null`.

```powershell
& $probePython .\tools\test_live_watch_host.py --cc $cc
& $probePython .\tools\test_mem_ap_host.py --cc $cc --mutations
```

**Câu hỏi cuối**. Vì sao không trả `"00000000"` khi đọc lỗi? Vì số 0 hoàn toàn có thể
là giá trị thật. `null` giữ được sự khác biệt giữa giá trị bằng 0 và không có mẫu hợp lệ.
