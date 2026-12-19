# MAGIC · Debug STM32 qua Wi-Fi với ESP32-S3

**Firmware 0.9.0 · Extension VS Code 0.9.0 · ICD v1.4**

MAGIC dùng ESP32-S3 N16R8 làm probe nối máy tính với STM32 qua Wi-Fi và SWD.
Bạn có thể giữ Cortex-Debug hoặc bộ debug ST của project, tìm probe trên mạng LAN,
đặt breakpoint, theo dõi RAM bằng Live Watch và sao lưu Flash trước khi nạp.

```text
VS Code + ARM GDB  ── Wi-Fi / LAN ──►  ESP32-S3  ── SWD ──►  STM32
```

[Dùng probe](#dùng-probe-với-project-stm32) · [Build firmware](#build-firmware-esp32-s3) · [Đóng gói VSIX](#đóng-gói-extension) · [Danh mục STM32](01_source/docs/STM32_SUPPORT.md)

## Kết quả trên STM32

Đã thử **10 mẫu thuộc 9 dòng STM32** qua các phiên bản. Bảng dưới đây ghi sáu dòng
đã thử với firmware và extension **0.9.0** qua ARM GDB và các module từ VSIX.
Mỗi liên kết dẫn đến biên bản của một mẫu cụ thể. Tốc độ SWD là mức đã dùng khi nạp.

| Dòng | Mẫu thử | SWD | Kết quả |
|---|---|---:|---|
| [C5](01_source/docs/C5_0_9_0_ACCEPTANCE.md) | NUCLEO-C562RE | 400 kHz | Đạt 15/15 bài, khôi phục và đối chiếu đủ 512 KiB |
| [G0](01_source/docs/G0_0_9_0_ACCEPTANCE.md) | G03/4 (`0x466`) | 100 kHz | Nạp và đọc lại 32 KiB, thử debug và Live Watch, đưa Flash về trạng thái trắng ban đầu |
| [G4](01_source/docs/G4_0_9_0_DEBUG.md) | G47x | 1 MHz | Nạp và xóa cả hai bank, khôi phục 512 KiB từ Flash trắng |
| [U5](01_source/docs/U5_0_9_0_ACCEPTANCE.md) | U575/585 | 2 MHz | Khôi phục đủ 2 MiB ở 2 MHz. Một lượt ghi ở 4 MHz gặp lỗi |
| [WB](01_source/docs/WB_0_9_0_ACCEPTANCE.md) | WB35/55 | 2 MHz | Khôi phục và đối chiếu 824 KiB ứng dụng CPU1. Chưa thử CPU2 |
| [WBA](01_source/docs/WBA6_0_9_0_ACCEPTANCE.md) | WBA65 | 2 MHz | Khôi phục 2 MiB trên hai bank. GDB báo 23 KB/s khi nạp và 26 KB/s khi phục hồi |

Sau khi sửa lỗi `E01`, G47x và WB35/55 đều attach ngay lần đầu khi Flash ứng dụng
trắng ở 100 kHz, 400 kHz, 1 MHz và 2 MHz.

F103, F401, F411 và H503 đã được thử trên 0.8.x và cần chạy lại trên 0.9.0.
Thao tác F5 trong VS Code vẫn cần nghiệm thu riêng với Cortex-Debug và bộ ST.
[Danh mục firmware](01_source/docs/STM32_SUPPORT.md) phân biệt 26 nhóm MCU và biến thể
có driver với những mẫu đã thử trên mạch.

### Trước khi ghi hoặc xóa Flash

> [!WARNING]
> **WB35/55 — tránh Erase toàn chip trong VSIX 0.9.0.** Lệnh này vẫn gọi
> `monitor erase_mass`. Mẫu thử có 200 KiB được bảo vệ. Chỉ xóa theo vùng trong
> giới hạn CPU1 do `flash_usable_kib` báo cho từng chip. Xem [ranh giới Flash WB](01_source/docs/WB_0_9_0_ACCEPTANCE.md).

Với ảnh **2 MiB trên U575/585 và WBA65**, đặt `magicProbe.operationTimeoutSeconds`
thành `600` trong VS Code. Thời gian nạp kèm xác minh trên mạng thử vượt mức mặc định 120 giây.

## Cấu trúc dự án

| Thư mục | Nội dung |
|---|---|
| [01_source](01_source/README.md) | Firmware ESP32-S3, ESP-IDF v6.1, Black Magic Debug v2.1.0, công cụ build và kiểm thử |
| [02_document](02_document/01_project_overview.md) | Mục lục tài liệu, kiến trúc, cấu hình, nghiệm thu và hướng dẫn sử dụng |
| [03_pcb](03_pcb/) | [AI_PCB REV 1.0](03_pcb/AI_PCB/AI_PCB.kicad_pro) với schematic revision C và [bản thử OLED REV 1.1](03_pcb/AI_PCB_OLED/README.md) |
| [04_extension_for_vscode](04_extension_for_vscode/README.md) | Extension MAGIC, gateway GDB, Live Watch, Plotter, backup và restore |

Bản thử REV 1.1 dùng OLED SH1106 1,3 inch và bốn trụ đỡ. Giữ hai thư mục
KiCad cạnh nhau để dùng chung footprint và model 3D. Kiểm tra [ảnh lắp ráp](03_pcb/AI_PCB_OLED/OLED-assembly.png)
và in [dưỡng 1:1](03_pcb/AI_PCB_OLED/output/pdf/OLED-fit-1to1.pdf) ở 100% để đối chiếu với màn thật trước khi đặt bo.

## Dùng probe với project STM32

1. Cấp nguồn cho STM32, nối GND, SWDIO và SWCLK theo [sơ đồ chân](02_document/05_hardware_and_local_ui.md).
   Chỉ bật **Connect under reset** khi đã nối nRST.
2. Kết nối PC và probe vào cùng mạng LAN tin cậy hoặc dùng AP của probe.
   Để chọn router, bật **STA setup** trên OLED, nối điện thoại vào AP **MAGIC-PROBE**
   rồi mở `http://192.168.4.1`. Chọn **Scan Wi-Fi** hoặc nhập SSID 2,4 GHz.
   Sau khi lưu, gõ `status` trong monitor ESP32 để xem IP.
3. Cài gói MAGIC bằng **Extensions → Install from VSIX…**. Nếu vừa clone repo,
   xem [cách tạo VSIX](#đóng-gói-extension) bên dưới.
4. Mở project STM32 có cấu hình debug đang hoạt động. Trong Command Palette,
   chạy **MAGIC Probe: Discover LAN Probes** và chọn đúng ID probe.
   Tiếp theo, chạy **Check Connection**, **Scan SWD Targets** và **Inspect Target**.
5. Chọn **Use MAGIC Wi-Fi Probe in Project** để thêm cấu hình MAGIC bên cạnh cấu hình có dây.

**Muốn giữ nguyên Flash**, chọn **Attach to Project without Flashing** và dùng ELF khớp với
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

## Kiểm thử và kế hoạch

- [Hồi quy firmware](01_source/docs/REGRESSION.md) gồm kiểm tra attach khi Flash trắng,
  controller Flash, MEM-AP, nhận diện chip và đối chiếu driver trong ELF.
- [Kiểm thử extension](04_extension_for_vscode/docs/VALIDATION_0_9_0.md) ghi kết quả
  trên PC, gồm 89/89 unit test và các lượt thử Extension Host.
- [Roadmap firmware](01_source/ROADMAP.md) và [roadmap extension](04_extension_for_vscode/docs/ROADMAP.md)
  theo dõi các bài còn mở, gồm bảo vệ Flash WB, thời gian chờ ảnh lớn và F5 trên mạch thật.

## Phát triển và giấy phép

Mã gốc của dự án dùng [GPL-3.0-or-later](LICENSE). Xem [thông báo thư viện và nguồn tham khảo](02_document/08_third_party_notices.md),
[quy chuẩn mã](02_document/06_coding_standard.md), [hồ sơ MISRA](02_document/07_misra_deviations.md)
và [quy trình Git](02_document/03_git_workflow.md).
