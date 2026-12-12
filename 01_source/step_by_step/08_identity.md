# 08 · Viết phép kiểm tra UID và giới hạn Flash

[Trước](07_swd.md) · [Danh mục](README.md) · [Tiếp](09_live.md)

**Đích đến** là biến các byte giả lập thành UID và tự kiểm tra trường hợp driver
khai báo Flash lớn hơn hoặc nhỏ hơn dung lượng thực. Ta dùng hai hàm thuần C đang chạy
trong firmware làm mốc đối chiếu.

## Bước 1. Tách ba khái niệm

| Dữ liệu | Câu hỏi được trả lời |
| --- | --- |
| ID probe từ MAC ESP32 | Mình đang nói chuyện với mạch nạp nào? |
| DEV_ID và tên driver | Nên dùng bố trí thanh ghi của nhóm MCU nào? |
| UID nhà máy | MCU đang cắm có phải con đã được kiểm tra trước đó? |

Giả sử bốn byte đầu theo thứ tự địa chỉ là `78 56 34 12`. Ghép thành một word
little-endian sẽ được `0x12345678`. Khi in UID ta giữ thứ tự các word. Thử viết hàm
nhận 4 byte và trả về một `uint32_t` trước khi xem lời giải.

## Bước 2. Tạo dữ liệu giả để thử chip C5

Tạo `practice/identity_test.c`. Đây là dữ liệu minh họa, không dùng UID thật của bạn.

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "probe_magic_info.h"

static uint32_t read_word(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8U) |
           ((uint32_t)p[2] << 16U) | ((uint32_t)p[3] << 24U);
}

int main(void)
{
    const uint8_t raw[12] = {0x78, 0x56, 0x34, 0x12, 1, 0, 0, 0, 2, 0, 0, 0};
    assert(read_word(raw) == UINT32_C(0x12345678));
    char uid[25];
    assert(probe_magic_uid(raw, 3U, uid));
    assert(strcmp(uid, "123456780000000100000002") == 0);
    puts(uid);
    assert(probe_magic_uid(raw, 2U, uid));
    assert(strcmp(uid, "1234567800000001") == 0);

    probe_magic_info_t info = {0};
    assert(probe_magic_profile("STM32C5", 0x44eU, &info.profile));
    info.family = info.profile.family;
    info.attached = true;
    info.uid_status = PROBE_UID_OK;
    memcpy(info.uid, raw, sizeof(raw));
    info.signature_valid = probe_magic_signature(info.profile.encoding, 512U,
                                                  &info.flash_signature_kib);
    probe_magic_region_t flash = {
        .start = 0x08000000U, .length = 1024U * 1024U, .blocksize = 8192U,
        .flash = true, .writable = true
    };
    probe_magic_map(&info, &flash, 1U);
    assert(info.can_flash && info.flash_usable_kib == 512U);
    flash.length = 256U * 1024U;
    probe_magic_map(&info, &flash, 1U);
    assert(!info.can_flash && !info.map_valid);
    puts(info.error);
    return 0;
}
```

## Bước 3. Cùng biên dịch mã của bạn và mã thực

```powershell
$port = '.\components\probe_debug\port'
& $cc -std=c11 -Wall -Wextra -Werror "-I$port" -I.\components\probe_debug\include -I.\components\probe_bmd\port "$lab\identity_test.c" "$port\probe_magic_info.c" "$port\probe_target_model.c" -o "$labBuild\identity.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\identity.exe" }
```

**Kết quả mong đợi**

```text
123456780000000100000002
invalid_map_or_signature
```

Dòng cuối là lỗi **được tạo có chủ đích**. Driver khai báo 1.024 KiB, chip báo 512 KiB
thì phần được phép dùng bị giới hạn ở 512 KiB. Khi driver chỉ bao phủ 256 KiB,
thiếu thông tin để thao tác hết 512 KiB nên kiểm tra thất bại. Mỗi lần thử độc lập
hãy khởi tạo lại `info` vì hàm giữ lỗi có trước.

## Bước 4. Tự mở rộng bài

1. Thay mảng UID bằng toàn `0xff`. Viết lại phép thử để mong đợi `probe_magic_uid` trả false.
2. Đặt `.writable = false` cho bản đồ đủ lớn. Dự đoán `map_valid` và `can_flash` riêng rẽ.
3. Thay một vùng 1 MiB bằng hai vùng liền nhau, đảo thứ tự trong mảng và gọi với `count = 2`.
   Để khoảng trống một trang 8 KiB sau vùng đầu 256 KiB và xem kết quả thay đổi.

<details><summary>Đối chiếu</summary>

UID toàn FF không hợp lệ. Bản đồ đủ nhưng thiếu callback ghi vẫn có thể hợp lệ về hình học,
trong khi `can_flash` là false. Thứ tự khai báo hai vùng liền nhau không ảnh hưởng độ dài.
Khi có khoảng trống, phần liên tục từ địa chỉ gốc kết thúc ở khoảng trống đầu tiên.

</details>

Đọc [probe_magic_map](../components/probe_debug/port/probe_magic_info.c) để tìm biến
`cursor`. Tiếp theo đọc [monitor_snapshot](../components/probe_debug/port/probe_monitor.c)
để xem giá trị giả lập trong bài được lấy từ chip thật thế nào. Cờ `can_flash` là thông tin
cho quy trình nạp của extension, không phải cơ chế khóa mọi lệnh GDB ở tầng phần cứng.
