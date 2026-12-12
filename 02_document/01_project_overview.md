# Tổng quan dự án

Cập nhật trạng thái: **27/11/2026**, gồm kiểm chứng ngày 26–27/11.

## Mục tiêu

Xây dựng probe debug đa dụng cho STM32, có thể debug qua Wi-Fi và mở rộng sang USB.
Kiến trúc tham khảo: [MCUViewer-probe](https://github.com/klonyyy/MCUViewer-probe),
sử dụng Black Magic Debug v2.1.0 làm lõi xử lý target, đã ghim bằng submodule.

## Nền tảng đã thống nhất

| Thành phần | Lựa chọn |
|---|---|
| Probe MCU | ESP32-S3 N16R8 |
| Flash | 16 MB Quad SPI, 80 MHz |
| PSRAM | 8 MB Octal SPI, 80 MHz |
| CPU | 240 MHz, hai lõi |
| Framework | ESP-IDF v6.1, commit được ghim bằng submodule |
| Giao tiếp target dự kiến | SWD; SWO và nRST bổ sung theo nhu cầu |
| Màn hình cục bộ | OLED I2C SH1106 128×64 |
| Điều khiển cục bộ | Encoder cơ khí rời A/B/common và nút nhấn, theo ảnh người dùng chọn; hình dáng EC11, chưa xác nhận mã linh kiện |
| Host phát triển hiện tại | Windows x64 |

Các bài nền dùng DevKit ESP32-S3 N16R8 / COM13; bộ thử hiện tại là PCB revision C /
REV 1.0 / COM9, đã kết nối STM32F103C8T6 qua SWD. F103C8 signature 64 KiB đã đạt
debug/nạp firmware PC13 mẫu. F411, H503 và C562 vẫn chờ nghiệm thu theo mã chip cụ thể;
ưu tiên F411 tiếp theo sau khi củng cố độ ổn định và phục hồi lỗi trên F103.
Giữ các chân debug của dự án mẫu và bổ sung OLED/encoder theo
[thiết kế phần cứng và UI](05_hardware_and_local_ui.md).

## Phân chia thư mục

- `01_source`: firmware ESP32, cấu hình build, script và bộ công cụ ESP-IDF cục bộ.
- `02_document`: yêu cầu, quyết định kỹ thuật, hướng dẫn và quy trình làm việc.
- `03_pcb`: schematic và layout PCB.
- `04_extension_for_vscode`: MAGIC extension, profile probe Wi-Fi, gateway và kiểm thử PC.
- `05_stm32`: firmware/project STM32 dùng nghiệm thu probe và extension.
- `README.md`: điểm bắt đầu của dự án.

`main` giữ entry point và chính sách khởi động. Các component riêng đảm nhiệm board,
backend BMD, SWD/GDB, network, snapshot trạng thái, console, OLED, encoder và menu.
Xem cây thư mục trong README và [quy chuẩn mã nguồn](06_coding_standard.md).

Luồng khởi động, phối hợp task/component, debug và nạp flash theo từng khối được mô tả trong
[Logic hoạt động dự án](10_project_logic.md).

## Các mốc phát triển

Kế hoạch chi tiết và điều kiện nghiệm thu nằm trong
[Kế hoạch phát triển](04_development_plan.md), cập nhật theo kết quả thực hiện.

- MVP v0.1: debug/nạp flash qua GDB và Wi-Fi, OLED/encoder để xem trạng thái và cấu hình probe,
  kiểm chứng trên các model STM32 đã chọn.
- Mốc firmware/acquisition v0.2: đọc RAM liên tục và giao thức MCUViewer, chưa triển khai.
- MAGIC extension v0.3.0: đã có, là vòng phiên bản riêng của phần mềm PC; giữ debugger
  Cortex-Debug hoặc bộ ST của project, không đồng nghĩa mốc MCUViewer đã hoàn thành.
- Các mốc sau: SWO, USB/CMSIS-DAP và phần cứng mở rộng theo nhu cầu.

Firmware `0.1.0-dev1` đang có bằng chứng chạy trên PCB COM9 với Wi-Fi, OLED ONLINE,
microSD MOUNTED và SWD tới F103C8. MAGIC v0.2.0 đã đạt 23 unit tests, F5 attach/launch,
backup/readback, source/Watch/call stack, breakpoint/step/reset và kiểm tra bản VSIX đã cài.
Kết quả này thuộc firmware blink mẫu, chưa đại diện cho mọi project STM32 thực tế.
v0.3.0 bổ sung backup UID/SHA-256, restore toàn bank C8 64 KiB đã kiểm tra trên mạch,
30 unit tests và F5 Debug/Release project Empty CMake ST tạo bằng Cortex-only/ST-only,
đúng ELF/GDB/source/Watch và một lần build native. Chưa đại diện mọi project CubeMX/HAL/RTOS.
Encoder/kính OLED, SD I/O và ảnh hưởng khi debug còn cần nghiệm thu đầy đủ;
MCUViewer acquisition, SWO và USB/CMSIS-DAP chưa triển khai.
[Báo cáo kiểm tra](09_integration_validation.md) phân biệt hiện trạng và lịch sử thử nghiệm.

Ưu tiên hiện hành: mở rộng ma trận project STM32 → phục hồi sau gián đoạn thật → độ ổn định
và timing SWD → F411 → khả năng sử dụng/phát hành → acquisition. Điều kiện hoàn thành
và công việc UI/SD song song nằm trong [roadmap](04_development_plan.md#6-công-việc-kế-tiếp).

## Nguồn tham khảo và giấy phép

Mã gốc dự án dùng GPL-3.0-or-later theo quyết định đã xác nhận, giữ hướng tích hợp Black Magic Debug.
Port SWD/platform/GDB transport được điều chỉnh từ MCUViewer-probe; giữ thông tin tác giả.
Black Magic Debug giữ nguyên mã upstream trong submodule.
ESP-IDF giữ nguyên giấy phép upstream trong submodule.
Xem [thông báo dependency](08_third_party_notices.md).
