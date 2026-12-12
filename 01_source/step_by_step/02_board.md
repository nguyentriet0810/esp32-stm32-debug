# 02 · Viết một hàm kiểm tra board và tách thành hai file

[Trước](01_project.md) · [Danh mục](README.md) · [Tiếp](03_queue.md)

**Đích đến** là tự phát hiện SWDIO trùng SWCLK, sau đó gọi hàm kiểm tra toàn board.
Duy trì project bài 01. Khi có lỗi, phần kiểm tra trả mã lỗi, `app_main` quyết định dừng.

## Bước 1. Nghĩ trước khi viết

Đầu vào là hai số chân. Trên PCB này chỉ xét GPIO 0 đến 31 ở bước kiểm tra sơ bộ.
Hãy dự đoán kết quả cho các cặp `(4,5)`, `(4,4)`, `(-1,5)`, `(4,32)`.
Một hàm trả về kiểu `bool` là đủ cho câu hỏi hai số có thỏa điều kiện đó không.

Tạo `main/lab_pins.h`. Header mô tả lời hứa của hàm với nơi gọi.

```c
/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file lab_pins.h @brief Preliminary SWD pin validation. */
#ifndef LAB_PINS_H
#define LAB_PINS_H
#include <stdbool.h>

/**
 * @brief Check the two GPIO indices used by this lab.
 * @param[in] data SWDIO GPIO number.
 * @param[in] clock SWCLK GPIO number.
 * @return True for two different indices in the low GPIO bank.
 * @note The board component checks reservations separately.
 */
bool lab_pins_valid(int data, int clock);
#endif
```

`#ifndef` ngăn việc đọc lặp nội dung khi nhiều header cùng include file này. Dùng `int`
để kiểm tra cả giá trị âm trước khi đổi sang kiểu không dấu.

## Bước 2. Viết phần thực hiện

Tạo `main/lab_pins.c`. Thử tự viết biểu thức trước khi mở đáp án.

<details><summary>Xem một cách viết</summary>

```c
/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file lab_pins.c @brief Reject duplicate or out-of-bank pins. */
#include "lab_pins.h"

bool lab_pins_valid(int data, int clock)
{
    return (data >= 0) && (data < 32) && (clock >= 0) && (clock < 32) && (data != clock);
}
```

</details>

## Bước 3. Nối hàm vào ứng dụng

Thay toàn bộ `main/main.c` bằng khối sau.

```c
#include "esp_log.h"
#include "lab_pins.h"
#include "probe_board.h"
#include "sdkconfig.h"

void app_main(void)
{
    if (!lab_pins_valid(CONFIG_PROBE_SWDIO_GPIO, CONFIG_PROBE_SWCLK_GPIO))
    {
        ESP_LOGE("lab", "Invalid SWD pin pair");
        return;
    }
    ESP_ERROR_CHECK(probe_board_check());
    ESP_LOGI("lab", "Board ready");
}
```

Thay `main/CMakeLists.txt`. Nếu bỏ `lab_pins.c` khỏi `SRCS`, compiler vẫn thấy khai báo
trong header nhưng linker sẽ không tìm được phần thực hiện.

```cmake
idf_component_register(
    SRCS "main.c" "lab_pins.c"
    INCLUDE_DIRS "."
    PRIV_REQUIRES log probe_board
)
```

## Bước 4. Chạy kiểm thử mà không cần ESP32

Tạo `practice/pins_test.c` ở **ngoài** thư mục `main`. Máy tính sẽ chạy hàm `main` của
bài kiểm thử. ESP32 dùng `app_main`. Hai chương trình dùng chung `lab_pins.c`.

```c
#include <assert.h>
#include <stdio.h>
#include "lab_pins.h"

int main(void)
{
    assert(lab_pins_valid(4, 5));
    assert(!lab_pins_valid(4, 4));
    assert(!lab_pins_valid(-1, 5));
    assert(!lab_pins_valid(4, 32));
    puts("PASS pins");
    return 0;
}
```

Chạy tại `01_source` sau [khối khởi tạo terminal](01_project.md#bước-5-build-đúng-project).

```powershell
& $cc -std=c11 -Wall -Wextra -Werror "-I$lab\main" "$lab\pins_test.c" "$lab\main\lab_pins.c" -o "$labBuild\pins.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\pins.exe" }
Build-MagicLesson
```

**Dấu hiệu đạt** là `PASS pins` trên PC và build ESP thành công. Thử bỏ `data != clock`
rồi xem phép thử nào phát hiện lỗi. Khôi phục trước khi sang bài 03.

**Bài nâng cao**. GPIO3 và GPIO5 khác nhau, nhưng board của mình vẫn từ chối cặp này.
Mở [probe_board_check_pins](../components/probe_board/probe_board.c) và tìm `pin != 3`.
Tiếp theo hãy xem cách biến `used` lưu nhiều chân bằng một bit cho mỗi GPIO.
