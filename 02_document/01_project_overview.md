# MAGIC · Tổng quan dự án

**Firmware 0.9.0 · Extension 0.9.0 · ICD v1.4**

Cập nhật ngày 13/12/2026. ESP32-S3 N16R8 làm cầu nối giữa máy tính trên
LAN và cổng SWD của STM32. VS Code giữ debugger của project. MAGIC quản lý
kết nối với probe, nhận diện chip, sao lưu, nạp và kiểm tra ảnh.

## Bắt đầu theo mục đích

| Muốn làm gì | Đọc ở đâu |
|---|---|
| Build, nạp hoặc mở monitor của ESP32 | [02 · Build và bộ công cụ](02_build_and_tooling.md) |
| Clone, đổi nhánh, tìm dữ liệu trước khi dọn | [03 · Git và lưu trữ](03_git_workflow.md) |
| Chọn việc tiếp theo | [04 · Kế hoạch phát triển](04_development_plan.md) |
| Đấu nối, đọc OLED, dùng encoder và cấu hình Wi-Fi | [05 · Phần cứng và giao diện](05_hardware_and_local_ui.md) |
| Sửa mã C và đánh giá ngoại lệ | [06 · Quy chuẩn](06_coding_standard.md) · [07 · MISRA](07_misra_deviations.md) |
| Kiểm tra nguồn gốc mã và thư viện | [08 · Dependency và giấy phép](08_third_party_notices.md) |
| Kiểm tra board nào đã được thử, bằng phiên bản nào | [09 · Kiểm chứng tích hợp](09_integration_validation.md) |
| Theo dõi một phiên từ VS Code tới SWD | [10 · Logic hoạt động](10_project_logic.md) |
| Mount, đọc và ghi thẻ | [11 · microSD](11_sd_storage.md) |
| Attach hoặc chạy F5 cho STM32 | [12 · VS Code và MAGIC](12_vscode_debug.md) |

## Chọn đúng môi trường

- **Phát triển probe** — mở [esp32-probe.code-workspace](../esp32-probe.code-workspace).
  F5 ở đây nạp và debug **ESP32-S3** qua USB-JTAG.
- **Dùng probe** — mở project **STM32** trong VS Code. Chọn probe trong MAGIC
  và dùng Attach nếu muốn giữ nguyên Flash. F5 với Launch có thể ghi Flash.
- **Phát triển extension** — mở [workspace extension](../04_extension_for_vscode/magic-probe-extension.code-workspace).
  F5 khởi chạy Extension Development Host.

## Cấu trúc hiện tại

| Thư mục | Nội dung |
|---|---|
| [01_source](../01_source/README.md) | Firmware ESP-IDF v6.1, Black Magic Debug v2.1.0, 14 component, test, tài liệu và bài thực hành |
| [02_document](.) | Hướng dẫn dùng chung và ví dụ attach trực tiếp |
| [03_pcb/AI_PCB](../03_pcb/AI_PCB/AI_PCB.kicad_pro) | Project KiCad hiện hành, schematic revision C, PCB REV 1.0, footprint và model 3D |
| [04_extension_for_vscode](../04_extension_for_vscode/README.md) | Extension, bộ giả lập, công cụ đóng gói và kiểm thử |

Hai thư mục mẫu STM32 cũ không còn trong cây làm việc. Có thể tra lại
[05_stm32](https://github.com/nguyentriet0810/esp32-stm32-debug/tree/5ac13e4/05_stm32)
và [06_test](https://github.com/nguyentriet0810/esp32-stm32-debug/tree/5ac13e4/06_test)
ở checkpoint trước khi dọn. Các gói cài và bản sao Flash cục bộ được quản lý riêng.

## Phạm vi hiện tại

- **GDB TCP 2022** phục vụ debug và nạp. **Discovery UDP 2023** tìm probe theo ID.
  **Live Watch TCP 2024** đọc RAM trong vùng được phép.
- Cặp 0.9.0 đã qua bài thử trên NUCLEO-C562RE với ARM GDB và module lấy từ VSIX.
  F5 trên Cortex-Debug và adapter ST cần thử riêng. Xem [kết quả và giới hạn](09_integration_validation.md).
- [Danh mục STM32](../01_source/docs/STM32_SUPPORT.md) phân biệt driver có trong ELF,
  profile nhận diện và bằng chứng trên mạch. SWO, USB/CMSIS-DAP, MCUViewer,
  OTA và nạp độc lập từ thẻ vẫn thuộc kế hoạch mở rộng.

## Nguồn tham khảo và giấy phép

Mã gốc dự án dùng GPL-3.0-or-later theo quyết định đã xác nhận, giữ hướng tích hợp Black Magic Debug.
Port SWD/platform/GDB transport được điều chỉnh từ MCUViewer-probe; giữ thông tin tác giả.
Black Magic Debug giữ nguyên mã upstream trong submodule.
ESP-IDF giữ nguyên giấy phép upstream trong submodule.
Xem [thông báo dependency](08_third_party_notices.md).
