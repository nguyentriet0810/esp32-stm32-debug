# 01 · Tự tạo project ESP32-S3 và viết app_main

[Danh mục](README.md) · [Bài tiếp theo](02_board.md)

**Đích đến** là tự viết ba file, build ra `probe_lab.bin` và biết chương trình bắt đầu ở đâu.
Bạn chưa cần cắm ESP32 hoặc STM32. Ta dùng lại cấu hình phần cứng của N16R8 để tập trung vào C.

## Bước 1. Tạo chỗ thực hành

Mở PowerShell tại `D:\esp32_debug\01_source`. Chạy khối này **một lần**. Nếu đã có
`practice`, hãy mở lại bài đang làm để giữ cấu hình của bạn.

```powershell
$lab = Join-Path $PWD 'step_by_step\practice'
New-Item -ItemType Directory -Path "$lab\main" -Force
Copy-Item -LiteralPath .\partitions.csv -Destination $lab
Get-Content .\sdkconfig.defaults, .\sdkconfig.vscode.defaults |
    Set-Content -Encoding ascii "$lab\sdkconfig.defaults"
```

`partitions.csv` mô tả cách chia Flash của ESP32. `sdkconfig.defaults` chọn phần cứng
và cổng console USB. Từ đây đường dẫn như `main/main.c` trong bài là bên trong `practice`.

## Bước 2. Viết file cấp project

Tạo `practice/CMakeLists.txt`.

```cmake
cmake_minimum_required(VERSION 3.22)
set(IDF_TARGET "esp32s3" CACHE STRING "Lab target")
set(PROJECT_VER "0.9.0-lab")
set(EXTRA_COMPONENT_DIRS "${CMAKE_CURRENT_LIST_DIR}/../../components")
include("$ENV{IDF_PATH}/tools/cmake/project.cmake")
idf_build_set_property(MINIMAL_BUILD ON)
project(probe_lab)
```

`IDF_TARGET` chọn chip **chạy firmware**. Dù debug F411 hay C562 thì ở đây
vẫn là ESP32-S3. `EXTRA_COMPONENT_DIRS` cho phép tìm thư viện của probe thật.
`MINIMAL_BUILD` để ESP-IDF lấy các thành phần cần thiết theo quan hệ phụ thuộc.
`project` đặt tên cho file ELF và BIN.

## Bước 3. Khai báo phần ứng dụng

Tạo `practice/main/CMakeLists.txt`.

```cmake
idf_component_register(
    SRCS "main.c"
    INCLUDE_DIRS "."
    PRIV_REQUIRES log probe_board
)
```

`SRCS` liệt kê file C cần biên dịch. `INCLUDE_DIRS` chỉ nơi tìm header.
`PRIV_REQUIRES` liệt kê thư viện phần triển khai dùng. Ta đăng ký `probe_board` từ đầu
để có các tùy chọn chân PCB trong [Kconfig](../components/probe_board/Kconfig).

## Bước 4. Viết điểm vào

Tạo `practice/main/main.c`.

```c
/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file main.c @brief First application running in the ESP-IDF main task. */
#include "esp_log.h"

/** @brief Announce that the application task has started. */
void app_main(void)
{
    ESP_LOGI("lab", "Hello from MAGIC");
}
```

`void` đầu cho biết hàm không trả kết quả. `void` trong ngoặc nghĩa là không nhận đối số.
ESP-IDF tạo task chính rồi gọi `app_main`. `ESP_LOGI` ghi log mức thông tin với nhãn `lab`.
Hàm có thể kết thúc, các task đã tạo riêng vẫn tiếp tục chạy.

## Bước 5. Build đúng project

Tại `01_source`, chạy khối này **mỗi khi mở terminal mới**. Dấu chấm và dấu cách
ở dòng đầu nạp môi trường vào PowerShell hiện tại.

```powershell
. .\tools\terminal.ps1
$lab = Join-Path $PWD 'step_by_step\practice'
$labBuild = Join-Path $PWD '.cache\practice-build'
$cc = 'C:\MinGW\bin\gcc.exe'
function Build-MagicLesson {
    Push-Location -LiteralPath $env:IDF_PATH
    try {
        & $probePython "$env:IDF_PATH\tools\idf.py" -C $lab -B $labBuild build
        if ($LASTEXITCODE -ne 0) { throw 'Lab build failed' }
    } finally {
        Pop-Location
    }
}
```

Sau mỗi lần sửa bài ESP32, chạy hai dòng sau.

```powershell
Build-MagicLesson
Get-Item "$labBuild\probe_lab.bin"
```

**Dấu hiệu đạt** là build thành công và có `probe_lab.bin`. Dòng `Hello from MAGIC` chỉ
xuất hiện khi chạy trên chip. Nếu thấy `stm32_wifi_probe.bin`, bạn đang build firmware chính.
Trong workspace này lệnh tắt `idf.py` được [terminal.ps1](../tools/terminal.ps1)
chuyển đến firmware chính. Hàm trên gọi trực tiếp công cụ SDK và chọn bài bằng `-C`.

## Thử làm sai có chủ đích

Đổi `"main.c"` trong `SRCS` thành `"missing.c"`, thử build rồi đọc lỗi đầu tiên nhắc
tên file. Sửa lại và build lần nữa. CMake tìm file trước khi trình biên dịch đọc mã C.

**Tự trả lời**. Muốn đổi tên file BIN thì thay dòng nào? Muốn thêm một file C thì sửa file nào?

<details><summary>Đối chiếu sau khi tự làm</summary>

Đổi tên trong `project(probe_lab)` ở cấp project. Thêm file vào `SRCS` trong
`main/CMakeLists.txt`. So sánh [project thật](../CMakeLists.txt) và [component main](../main/CMakeLists.txt).

</details>
