# MAGIC · Debug STM32 qua Wi-Fi với ESP32-S3

**Firmware 0.9.0 · Extension VS Code 0.9.0 · ICD v1.4**

MAGIC dùng ESP32-S3 N16R8 làm probe nối máy tính với STM32 qua Wi-Fi và SWD.
Bạn có thể giữ Cortex-Debug hoặc bộ debug ST của project, tìm probe trên mạng LAN,
đặt breakpoint, theo dõi RAM bằng Live Watch và sao lưu Flash trước khi nạp.

```text
VS Code + ARM GDB  ── Wi-Fi / LAN ──►  ESP32-S3  ── SWD ──►  STM32
```

[Hướng dẫn sử dụng](02_document/12_vscode_debug.md) · [Đấu nối và Wi-Fi](02_document/05_hardware_and_local_ui.md) · [Phạm vi STM32](01_source/docs/STM32_SUPPORT.md) · [Kế hoạch tiếp theo](02_document/04_development_plan.md)

## Cấu trúc dự án

| Thư mục | Nội dung |
|---|---|
| [01_source](01_source/README.md) | Firmware ESP32-S3, ESP-IDF v6.1, Black Magic Debug v2.1.0, công cụ build và kiểm thử |
| [02_document](02_document/01_project_overview.md) | Mục lục tài liệu, kiến trúc, cấu hình, nghiệm thu và hướng dẫn sử dụng |
| [03_pcb](03_pcb/AI_PCB/) | Project KiCad AI_PCB, schematic revision C, PCB REV 1.0, footprint và model 3D |
| [03_pcb/AI_PCB_OLED](03_pcb/AI_PCB_OLED/README.md) | Bản thử REV 1.1 với OLED SH1106 1,3 inch, bốn trụ đỡ và dưỡng in 1:1 |
| [04_extension_for_vscode](04_extension_for_vscode/README.md) | Extension MAGIC, gateway GDB, Live Watch, Plotter, backup và restore |

## Dùng probe với project STM32

1. Cấp nguồn cho STM32, nối GND, SWDIO và SWCLK theo [sơ đồ chân](02_document/05_hardware_and_local_ui.md).
   Chỉ bật **Connect under reset** khi đã nối nRST.
2. Kết nối PC và probe vào cùng mạng LAN tin cậy hoặc dùng AP của probe.
   Gõ `status` trong monitor ESP32 để xem IP.
3. Cài gói MAGIC bằng **Extensions → Install from VSIX…**. Nếu vừa clone repo,
   xem [cách tạo VSIX](#đóng-gói-extension) bên dưới.
4. Mở project STM32 có cấu hình debug đang hoạt động. Trong MAGIC, chọn **Scan LAN**,
   chọn đúng ID probe rồi chạy **Check Connection**, **Scan SWD** và **Inspect Target**.
5. Chọn **Use MAGIC Wi-Fi Probe in Project** để thêm cấu hình MAGIC bên cạnh cấu hình có dây.

**Muốn giữ nguyên Flash**, chọn **Attach without flashing** và dùng ELF khớp với
chương trình trên board. **F5 với cấu hình Launch có thể ghi Flash ngay.** Kiểm tra
đúng chip và giữ cả `backup.bin` lẫn `backup.json` để có thể phục hồi.

| Dịch vụ | Cổng mặc định | Công dụng |
|---|---|---|
| GDB | TCP 2022 | Debug và nạp qua SWD |
| Discovery | UDP 2023 | Tìm probe và xác nhận ID khi IP thay đổi |
| Live Watch | TCP 2024 | Đọc RAM khi STM32 đang chạy |

Xem [luồng kết nối, nạp và phục hồi](02_document/10_project_logic.md) hoặc
[hướng dẫn debug trực tiếp bằng Cortex-Debug](02_document/12_vscode_debug.md).

## Build firmware ESP32-S3

Trên Windows x64, chuẩn bị Git và Python 3.11 x64. Chạy trong PowerShell,
thay `C:\Python311` bằng thư mục cài Python thực tế. Máy đã có môi trường
cục bộ có thể bắt đầu từ lệnh `dev.ps1 build` tại gốc repo.

```powershell
git clone --recurse-submodules https://github.com/nguyentriet0810/esp32-stm32-debug.git
Set-Location esp32-stm32-debug
.\01_source\tools\setup.ps1 -PythonHome 'C:\Python311'
.\01_source\tools\dev.ps1 build
```

Bản Debug nằm trong `01_source/build-vscode/`. Để nạp **ESP32-S3**, thay COM9
bằng cổng USB Serial/JTAG của probe và đóng monitor đang mở.

```powershell
.\01_source\tools\dev.ps1 -p COM9 -b 460800 flash
.\01_source\tools\dev.ps1 -p COM9 monitor --no-reset
```

Trong monitor, dùng `help`, `status` và `diag`. Nhấn `Ctrl+]` để thoát.
Chạy `.\open-vscode.ps1` để mở [workspace ESP32](esp32-probe.code-workspace).
F5 trong workspace này nạp và debug **ESP32-S3**. Để debug **STM32**, mở project ứng dụng.

[Build và cấu hình bộ nhớ](02_document/02_build_and_tooling.md) · [microSD](02_document/11_sd_storage.md) · [Bài thực hành firmware](01_source/step_by_step/README.md)

## Đóng gói extension

Dùng Node.js 22 trở lên. Từ gốc repo, chạy các lệnh sau trong PowerShell.

```powershell
Set-Location 04_extension_for_vscode
npm.cmd ci --ignore-scripts
npm.cmd run verify
npm.cmd run package
```

Gói cài đặt được tạo tại `04_extension_for_vscode/dist/magic-debugger-tool-0.9.0.vsix`.
Git bỏ qua thư mục `dist/`. Nếu đã có gói nghiệm thu, lưu riêng trước khi đóng gói
lại cùng phiên bản. [Bộ hồi quy firmware](01_source/docs/REGRESSION.md) kiểm tra
SHA-256 của VSIX gốc.

## Phạm vi đã kiểm chứng

Ngày 12/12/2026, firmware và VSIX 0.9.0 đạt **15/15 bài trên NUCLEO-C562RE**
ở SWD 400 kHz, không nối nRST. Lượt thử dùng ARM GDB và module từ VSIX,
đã khôi phục và đối chiếu đủ 512 KiB Flash gốc.

| Kiểm tra trên PC | Kết quả gần nhất |
|---|---|
| Hồi quy firmware với ELF sẵn có | 14/14 nhóm đạt |
| Unit test extension | 89/89 bài đạt |
| Netlist AI_PCB và cấu hình Debug | 14 GPIO cùng các đầu nối OLED, debug và SD khớp |

F5 trên Cortex-Debug và adapter ST vẫn cần thử riêng với cặp 0.9.0.
F1, F401, F411 và H503 có kết quả ở các phiên bản trước.

[Báo cáo C562](01_source/docs/C5_0_9_0_ACCEPTANCE.md) · [Bảng nghiệm thu](02_document/09_integration_validation.md) · [Roadmap firmware](01_source/ROADMAP.md) · [Roadmap extension](04_extension_for_vscode/docs/ROADMAP.md)

## Phát triển và giấy phép

Mã gốc của dự án dùng [GPL-3.0-or-later](LICENSE). Xem [thông báo thư viện và nguồn tham khảo](02_document/08_third_party_notices.md),
[quy chuẩn mã](02_document/06_coding_standard.md), [hồ sơ MISRA](02_document/07_misra_deviations.md)
và [quy trình Git](02_document/03_git_workflow.md).
