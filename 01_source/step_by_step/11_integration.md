# 11 · Ghép ứng dụng của bạn với các dịch vụ MAGIC thật

[Trước](10_ui.md) · [Danh mục](README.md) · [Tiếp](12_final.md)

**Đích đến** là tự viết lớp khởi động cho một bản học tập liên kết các component
thật của firmware 0.9.0. Các ví dụ rút gọn từ bài 03–07 đã giúp giải thích cơ chế.
Bước này thay chúng bằng thư viện dự án, bao gồm Black Magic Debug (BMD).

## Bước 1. Chọn dịch vụ nào có quyền làm dừng khởi động

Tự phân loại trước khi xem đáp án. Board sai profile, không mở được NVS, không tạo được
owner SWD, mất UDP discovery, thiếu thẻ SD. Nếu không tìm thấy probe bằng UDP nhưng biết IP,
liệu GDB có còn chạy được không?

Ta sẽ yêu cầu board, NVS, mạng và debug hoạt động. Các dịch vụ còn lại trong **bản học**
sẽ ghi cảnh báo để thấy chính xác dịch vụ nào lỗi. Firmware chính có chính sách riêng
cho console, UI và xử lý NVS. Không thử xóa NVS trong bài này.

## Bước 2. Chọn thư viện bằng CMake

Lưu lại mã bài 05 của bạn ở ngoài `main` nếu muốn xem lại. Thay `main/CMakeLists.txt`.

```cmake
idf_component_register(
    SRCS "main.c"
    INCLUDE_DIRS "."
    PRIV_REQUIRES log nvs_flash probe_board probe_network probe_debug
                  probe_discovery probe_live_watch probe_wifi_setup
                  probe_local_ui probe_sd probe_console
)
```

Vẫn dùng `CMakeLists.txt` cấp project của bài 01. CMake tìm thư viện qua
`EXTRA_COMPONENT_DIRS`. Đọc [probe_debug/CMakeLists.txt](../components/probe_debug/CMakeLists.txt)
rồi tìm `probe_bmd` trong `PRIV_REQUIRES`. Đây là lý do ta gọi được GDB mà không phải
thêm từng file upstream vào `main`.

## Bước 3. Viết lớp điều phối

Thay **toàn bộ** `main/main.c`. Không giữ task UDP của bài 05 vì nó cũng dùng cổng 2023.

```c
/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file main.c @brief Assemble the lab application from the real probe services. */
#include "esp_log.h"
#include "nvs_flash.h"
#include "probe_board.h"
#include "probe_console.h"
#include "probe_debug.h"
#include "probe_discovery.h"
#include "probe_live_watch.h"
#include "probe_local_ui.h"
#include "probe_network.h"
#include "probe_sd.h"
#include "probe_wifi_setup.h"

/** @brief Report optional service errors without shutting down the debug path. */
static void report_service(const char *name, esp_err_t result)
{
    if (result != ESP_OK)
    {
        ESP_LOGW("lab", "%s: %s", name, esp_err_to_name(result));
    }
}

void app_main(void)
{
    ESP_ERROR_CHECK(probe_board_check());
    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(probe_network_start());
    ESP_ERROR_CHECK(probe_debug_start());

    report_service("Live Watch", probe_live_watch_start());
    report_service("Discovery", probe_discovery_start());
    report_service("Wi-Fi setup", probe_wifi_setup_start());
    report_service("Local UI", probe_local_ui_start());
    report_service("SD", probe_sd_start());
    report_service("Console", probe_console_start());
    ESP_LOGI("lab", "Startup sequence complete");
}
```

```powershell
Build-MagicLesson
Get-Item "$labBuild\probe_lab.bin", "$labBuild\probe_lab.elf"
```

**Dấu hiệu đạt** là có cả BIN và ELF của `probe_lab`. ELF chứa thông tin phục vụ gỡ lỗi
và tra tên hàm. BIN là ảnh ứng dụng. Không dùng BIN học tập thay bản release đang chạy.

## Bước 4. Chứng minh bạn hiểu thứ tự gọi

1. Vì sao mở NVS trước Wi-Fi? Vì `network_load_station` phải đọc cấu hình đã lưu.
2. Vì sao gọi Live Watch trước discovery? Discovery hỏi `probe_live_watch_ready`
   để quyết định có công bố cổng 2024 trong phản hồi hay không.
3. Vì sao không tạo `lab_owner` nữa? `probe_debug_start` đã tạo owner thật và hàng đợi.
4. Nếu log startup xuất hiện, đã chắc STM32 trả lời SWD chưa? Chưa. Cần một phiên
   thực sự giao dịch với target mới kết luận được.

So sánh với [app_main của bản 0.9.0](../main/main.c). Gạch dưới ba khác biệt về
xử lý NVS, các trường hợp không có thẻ SD và chính sách lỗi UI/console.
Tìm tiếp `probe_apply_c_options` trong [cấu hình compiler](../cmake/project_options.cmake).
Bản chính còn áp dụng cảnh báo chặt và GCC analyzer cho mã tự viết.
