# MAGIC · Debug STM32 qua Wi-Fi với ESP32-S3

**Firmware 0.9.0 · Extension VS Code 0.9.0 · ICD v1.4**

MAGIC biến ESP32-S3 N16R8 thành probe SWD cho STM32. Từ VS Code, bạn có thể
dùng Cortex-Debug hoặc bộ debug ST để đặt breakpoint, chạy từng lệnh và nạp firmware.
Live Watch đọc RAM khi STM32 đang chạy. Plotter hiển thị các mẫu theo thời gian và hỗ trợ xuất CSV.

```text
VS Code + ARM GDB  ── Wi-Fi / LAN ──►  ESP32-S3  ── SWD ──►  STM32
```

[STM32 đã thử](#kết-quả-trên-stm32) · [Dùng probe](#dùng-probe-với-project-stm32) · [Build firmware](#build-firmware-esp32-s3) · [Đóng gói VSIX](#đóng-gói-extension) · [Tài liệu](02_document/01_project_overview.md)

## Kết quả trên STM32

**10 mẫu thuộc 9 dòng STM32 đã được thử trên mạch thật.**

Mỗi hàng ghi phiên bản firmware **ESP32** và gói **VSIX** dùng trong lần thử.
Chọn tên mẫu để xem biên bản. Hai mẫu F4 có kết quả riêng vì dùng hai bản firmware khác nhau.

| Dòng | Mẫu đã thử | Firmware | VSIX | Kết quả trên mạch |
|---|---|---|---|---|
| C5 | [NUCLEO-C562RE](01_source/docs/C5_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | Đạt 15/15 bài ở 400 kHz, khôi phục và đối chiếu 512 KiB |
| F1 | [F103](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/F1_0_8_5_REGRESSION.md) | 0.8.5 | 0.8.3 | Đạt 17 bài ở 400 kHz, gồm debug, Live Watch và khôi phục 64 KiB |
| F4 | [F401](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/FIRMWARE_0_8_4_ACCEPTANCE.md) | 0.8.4 | 0.8.3 | Thử GDB, Live Watch và nạp có offset. Đọc lại 384 KiB khớp bản gốc |
| F4 | [F411](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/F4_0_8_5_REGRESSION.md) | 0.8.5 | 0.8.3 | Đạt 17 bài ở 400 kHz, khôi phục 512 KiB. Tiếp tục theo dõi một lần timeout TCP 2024 |
| G0 | [G03/4 · DEV_ID 0x466](01_source/docs/G0_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | Nạp và đọc lại 32 KiB ở 100 kHz, thử debug và Live Watch, đưa Flash về trạng thái trắng ban đầu |
| G4 | [G47x](01_source/docs/G4_0_9_0_DEBUG.md) | 0.9.0 | 0.9.0 | Nạp và xóa hai bank ở 1 MHz, khôi phục 512 KiB từ Flash trắng |
| H5 | [NUCLEO-H503RB](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/H503_0_8_5_ACCEPTANCE.md) | 0.8.5 | 0.8.3 | Thử hai bank, đọc RAM qua ranh giới SRAM1/2, reset qua SWD và khôi phục 128 KiB |
| U5 | [U575/585](01_source/docs/U5_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | Nạp, xóa và khôi phục đủ 2 MiB ở 2 MHz. Một lượt ghi ở 4 MHz gặp lỗi |
| WB | [WB35/55](01_source/docs/WB_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | Khôi phục và đối chiếu 824 KiB ứng dụng CPU1 ở 2 MHz. Chưa thử CPU2 |
| WBA | [WBA65](01_source/docs/WBA6_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | Nạp và khôi phục 2 MiB trên hai bank ở 2 MHz. GDB báo 23 KB/s khi nạp và 26 KB/s khi phục hồi |

Các tên có dấu `/` chỉ một mẫu được nhận diện đến nhóm chip. Tốc độ SWD trong bảng
là mức đã dùng khi thử. Xem [danh mục 26 nhóm MCU và biến thể](01_source/docs/STM32_SUPPORT.md)
để tra driver, khả năng nhận diện và giới hạn của từng dòng.

- **Attach khi Flash trắng** — Sau khi sửa lỗi `E01`, G47x và WB35/55 đều attach
  ngay lần đầu ở 100 kHz, 400 kHz, 1 MHz và 2 MHz.
- **F5 trong VS Code** — Các lượt 0.9.0 dùng ARM GDB và module từ VSIX.
  Cần kiểm tra F5 riêng trên Cortex-Debug và bộ ST với phiên bản này.

## Trước khi ghi hoặc xóa Flash

> [!WARNING]
> **WB35/55 — tránh Erase toàn chip trong VSIX 0.9.0.** Lệnh này vẫn gọi
> `monitor erase_mass`. Mẫu thử có 200 KiB được bảo vệ. Chỉ xóa theo vùng trong
> giới hạn CPU1 do `flash_usable_kib` báo cho từng chip. Xem [ranh giới Flash WB](01_source/docs/WB_0_9_0_ACCEPTANCE.md).

Với ảnh **2 MiB trên U575/585 và WBA65**, đặt `magicProbe.operationTimeoutSeconds`
thành `600` trong VS Code. Thời gian nạp kèm xác minh trên mạng thử vượt mức mặc định 120 giây.

## Dùng probe với project STM32

Nếu đã có probe chạy MAGIC, mở project STM32 có sẵn cấu hình debug. Với ESP32-S3 mới, hãy [build và nạp firmware probe](#build-firmware-esp32-s3) trước.

1. Cấp nguồn cho STM32, nối GND, SWDIO và SWCLK theo [sơ đồ chân](02_document/05_hardware_and_local_ui.md).
   Chỉ bật **Connect under reset** khi đã nối nRST.
2. Kết nối PC và probe vào cùng mạng LAN tin cậy hoặc dùng AP của probe.
   Để chọn router, bật **STA setup** trên OLED, nối điện thoại vào AP **MAGIC-PROBE**
   rồi mở `http://192.168.4.1`. Chọn **Scan Wi-Fi** hoặc nhập SSID 2,4 GHz.
   Sau khi lưu, gõ `status` trong monitor ESP32 để xem IP.
3. Cài gói MAGIC bằng **Extensions → Install from VSIX…**. Nếu vừa clone repo,
   xem [cách tạo VSIX](#đóng-gói-extension) bên dưới.
4. Trong Command Palette của VS Code,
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

Dùng Node.js 22 trở lên. Nếu đã có gói VSIX nghiệm thu, lưu riêng trước khi đóng gói lại cùng phiên bản. [Bộ hồi quy firmware](01_source/docs/REGRESSION.md) kiểm tra SHA-256 của VSIX gốc.

Từ gốc repo, chạy các lệnh sau trong PowerShell.

```powershell
Set-Location 04_extension_for_vscode
npm.cmd ci --ignore-scripts
npm.cmd run verify
npm.cmd run package
```

Gói cài đặt được tạo tại `04_extension_for_vscode/dist/magic-debugger-tool-0.9.0.vsix`.
Git bỏ qua thư mục `dist/`. Dùng **Extensions → Install from VSIX…** để cài gói vừa tạo.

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

## Phát triển và giấy phép

Mã gốc của dự án dùng [GPL-3.0-or-later](LICENSE). Xem [thông báo thư viện và nguồn tham khảo](02_document/08_third_party_notices.md),
[quy chuẩn mã](02_document/06_coding_standard.md), [hồ sơ MISRA](02_document/07_misra_deviations.md)
và [quy trình Git](02_document/03_git_workflow.md).
