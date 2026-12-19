<h1 align="center">MAGIC</h1>

<p align="center">
  <strong>Probe SWD không dây cho STM32 dùng ESP32-S3</strong><br>
  <a href="README.md">English</a> · <strong>Tiếng Việt</strong>
</p>

<p align="center">
  <a href="01_source/README.md"><img alt="Firmware 0.9.0" src="https://img.shields.io/badge/Firmware-0.9.0-087F73"></a>
  <a href="04_extension_for_vscode/README.md"><img alt="VS Code 0.9.0" src="https://img.shields.io/badge/VS_Code-0.9.0-1671B8"></a>
  <a href="04_extension_for_vscode/docs/FIRMWARE_ICD.md"><img alt="ICD v1.4" src="https://img.shields.io/badge/ICD-v1.4-555583"></a>
  <a href="LICENSE"><img alt="GPL-3.0-or-later" src="https://img.shields.io/badge/License-GPL--3.0--or--later-455566"></a>
</p>

Debug STM32 qua Wi-Fi ngay trong project đang dùng Cortex-Debug hoặc STM32CubeIDE trên VS Code. MAGIC chạy trên ESP32-S3 đặt cạnh board đích. Probe nối với STM32 qua SWD, còn máy tính kết nối với probe qua mạng LAN.

<p align="center">
  <a href="#bắt-đầu-nhanh">Bắt đầu nhanh</a> · <a href="#stm32-đã-thử">STM32 đã thử</a> · <a href="#build-từ-mã-nguồn">Build từ mã nguồn</a> · <a href="#tài-liệu">Tài liệu</a>
</p>

<p align="center">
  <a href="03_pcb/AI_PCB_OLED/README.md"><img src="03_pcb/AI_PCB_OLED/OLED-assembly.png" width="480" alt="Hình dựng KiCad của bản thử MAGIC REV 1.1 với OLED, encoder và đầu nối SWD"></a><br>
  <em>Bản thử OLED REV 1.1 · Hình dựng KiCad · Chưa thử lắp và chạy điện</em>
</p>

## Tính năng

- **Debug qua LAN.** Tìm probe theo ID, thêm cấu hình Wi-Fi bên cạnh cấu hình có dây và dùng breakpoint, Step, Variables, Call Stack trong debugger quen thuộc.
- **Theo dõi khi STM32 đang chạy.** Live Watch đọc RAM, Plotter vẽ đồ thị theo thời gian và xuất các mẫu trong bộ đệm ra CSV.
- **Nạp và phục hồi.** Sao lưu Flash ứng dụng, nạp ELF ARM rồi đọc lại các section đã ghi để đối chiếu. Giữ ảnh sao lưu cùng file mô tả của nó.
- **Cấu hình tại probe.** Dùng màn hình OLED SH1106 và encoder, thiết lập Wi-Fi từ điện thoại và truy cập thẻ microSD định dạng FAT qua console.

## Bắt đầu nhanh

Nếu ESP32-S3 chưa có firmware hoặc bạn cần gói VSIX, hãy [build từ mã nguồn](#build-từ-mã-nguồn) trước. Trong lần đầu kết nối, nên dùng STM32 có sẵn chương trình và file ELF tương ứng.

### 1. Đấu nối probe

Cấp nguồn riêng cho STM32, nối chung GND và dùng tín hiệu debug 3,3 V. Probe không đo điện áp target và không có mạch chuyển mức. Xem [sơ đồ chân](02_document/05_hardware_and_local_ui.md).

| Đầu nối probe | ESP32-S3 | STM32 |
|---|---|---|
| J4.1 | GND | GND |
| J4.2 | GPIO4 | SWDIO |
| J4.3 | GPIO5 | SWCLK |
| J4.5 | GPIO7 | nRST, cần khi dùng Connect under reset |

### 2. Kết nối Wi-Fi

Kết nối máy tính vào AP `MAGIC-PROBE` hoặc đưa cả hai thiết bị vào cùng mạng LAN tin cậy. Để kết nối router, bật **STA setup** trên OLED, nối điện thoại vào AP của probe rồi mở `http://192.168.4.1`. Chọn **Scan Wi-Fi**, chọn mạng 2,4 GHz rồi nhấn **Save and connect**. Gõ `status` trong monitor để xem IP được cấp.

### 3. Attach từ VS Code

1. Cài VSIX qua **Extensions → Install from VSIX…**. Mở workspace STM32 tin cậy có cấu hình Cortex-Debug hoặc ST đang hoạt động. Nếu dùng bộ ST, cài thêm **STM32Cube Debug Generic GDB Server**.
2. Trong Command Palette, chạy **MAGIC Probe: Discover LAN Probes**. Chọn ID probe rồi chạy **Check Connection**, **Scan SWD Targets** và **Inspect Target**.
3. Chọn **Use MAGIC Wi-Fi Probe in Project** và chọn cấu hình có dây. MAGIC thêm một cấu hình với hậu tố `(MAGIC Wi-Fi)`.
4. Chọn **Attach to Project without Flashing** để giữ nguyên chương trình trên board. Khi debugger đang dừng, thêm biến, chọn **Start Live Watch** rồi cho chương trình chạy tiếp.

> [!IMPORTANT]
> F5 với cấu hình Launch có thể ghi Flash ngay. Trước khi nạp, kiểm tra đúng target và giữ cả `backup.bin` lẫn `backup.json`. Đọc [giới hạn khi ghi Flash](#giới-hạn-khi-ghi-flash) trước khi thao tác.

## Nguyên lý hoạt động

```mermaid
flowchart LR
    A["VS Code · ARM GDB"] -->|Gateway cục bộ| B["Extension MAGIC"]
    B -->|Wi-Fi / LAN| C["Probe ESP32-S3"]
    C -->|SWD| D["STM32"]
```

| Dịch vụ | Cổng mặc định | Chức năng |
|---|---|---|
| Discovery | UDP 2023 | Tìm lại probe theo ID khi IP thay đổi |
| GDB | TCP 2022 | Debug và nạp qua Black Magic Debug |
| Live Watch | TCP 2024 | Đọc vùng RAM hợp lệ khi STM32 đang chạy |

Một task duy nhất trên ESP32 điều khiển SWD. Live Watch có thể chạy cùng GDB, nhưng một lượt đọc có thể trả về `SWD_BUSY` khi debugger đang dùng SWD. ID Discovery giúp chọn đúng probe trên LAN tin cậy và không có chức năng xác thực mật mã.

## STM32 đã thử

**10 mẫu thuộc 9 dòng STM32.** Sáu dòng đã được thử bằng firmware và VSIX 0.9.0 qua ARM GDB và module trong VSIX. F1, F4 và H5 cần chạy lại trên 0.9.0. Chọn tên mẫu để mở biên bản tương ứng.

| Dòng | Mẫu đã thử | Firmware | VSIX | Flash đã đối chiếu |
|---|---|---|---|---:|
| C5 | [NUCLEO-C562RE](01_source/docs/C5_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 512 KiB |
| F1 | [F103](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/F1_0_8_5_REGRESSION.md) | 0.8.5 | 0.8.3 | 64 KiB |
| F4 | [F401](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/FIRMWARE_0_8_4_ACCEPTANCE.md) / [F411](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/F4_0_8_5_REGRESSION.md) | 0.8.4 / 0.8.5 | 0.8.3 | 384 / 512 KiB |
| G0 | [G03/4 (0x466)](01_source/docs/G0_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 32 KiB |
| G4 | [G47x](01_source/docs/G4_0_9_0_DEBUG.md) | 0.9.0 | 0.9.0 | 512 KiB |
| H5 | [NUCLEO-H503RB](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/H503_0_8_5_ACCEPTANCE.md) | 0.8.5 | 0.8.3 | 128 KiB |
| U5 | [U575/585](01_source/docs/U5_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 2 MiB |
| WB | [WB35/55](01_source/docs/WB_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 824 KiB (CPU1) |
| WBA | [WBA65](01_source/docs/WBA6_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 2 MiB |

Các giá trị trên hàng F4 theo thứ tự F401 rồi F411. G03/4, U575/585 và WB35/55 mỗi tên chỉ một mẫu được nhận diện đến nhóm chip. [Danh mục driver](01_source/docs/STM32_SUPPORT.md) bao gồm 26 nhóm MCU và biến thể. Kết quả trên mạch chỉ áp dụng cho các mẫu trong bảng.

### Giới hạn khi ghi Flash

> [!WARNING]
> **Không dùng Erase toàn chip trên WB35/55 với VSIX 0.9.0.** Thao tác này gọi `monitor erase_mass`. Mẫu đã thử có 200 KiB được bảo vệ. Chỉ xóa trong vùng ứng dụng CPU1 theo giá trị `flash_usable_kib` của chip đang dùng. [Ranh giới Flash WB](01_source/docs/WB_0_9_0_ACCEPTANCE.md)

- **U575/585 và WBA65** — Đặt `magicProbe.operationTimeoutSeconds` bằng `600` cho ảnh 2 MiB. Thời gian nạp và xác minh trên mạng thử vượt mức mặc định 120 giây.
- **U575/585** — Một lượt ghi ở 4 MHz gặp lỗi. Chu trình nạp, xóa và phục hồi toàn ảnh đạt ở 2 MHz.
- **Nghiệm thu IDE** — Cần thử F5 trên mạch với từng adapter ở bản 0.9.0. Chưa thử CPU2 của WB.

<details>
<summary>Kết quả chi tiết và tốc độ SWD của 10 mẫu</summary>

| Mẫu | Kết quả quan sát |
|---|---|
| C562 | Đạt 15/15 bài ở 400 kHz, khôi phục đủ 512 KiB. |
| F103 | Đạt 17 bài ở 400 kHz, gồm debug, Live Watch và phục hồi. |
| F401 | Thử nạp có offset và khôi phục ảnh trắng ban đầu khớp từng byte. |
| F411 | Đạt 17 bài ở 400 kHz. Đang theo dõi một lần timeout TCP 2024. |
| G03/4 | Nạp và đọc lại 32 KiB ở 100 kHz, đưa Flash về trạng thái trắng ban đầu. |
| G47x | Thử cả hai bank ở 1 MHz và khôi phục 512 KiB từ Flash trắng. |
| H503 | Thử hai bank, đọc qua ranh giới SRAM và reset qua SWD không nối nRST. |
| U575/585 | Đối chiếu đủ 2.097.152 byte gốc sau phục hồi ở 2 MHz. |
| WB35/55 | Đối chiếu đủ 843.776 byte ứng dụng CPU1 ở 2 MHz. |
| WBA65 | Ở 2 MHz, GDB báo 23 KB/s khi nạp và 26 KB/s khi phục hồi trên hai bank. |

Sau khi sửa lỗi `E01`, G47x và WB35/55 đều attach ngay lần đầu khi Flash ứng dụng trắng ở 100 kHz, 400 kHz, 1 MHz và 2 MHz.

</details>

## Build từ mã nguồn

Môi trường đã thử dùng Windows x64, PowerShell, Git, Python 3.11 x64 và Node.js 22 trở lên. Git không lưu firmware đã biên dịch hoặc gói VSIX.

### Firmware ESP32-S3

Clone kèm submodule để lấy ESP-IDF v6.1 và Black Magic Debug v2.1.0. Thay đường dẫn Python bằng thư mục cài đặt thực tế.

```powershell
git clone --recurse-submodules https://github.com/nguyentriet0810/esp32-stm32-debug.git
Set-Location esp32-stm32-debug
.\01_source\tools\setup.ps1 -PythonHome 'C:\Python311'
.\01_source\tools\dev.ps1 build
```

Bản Debug nằm trong `01_source/build-vscode/`. Đóng monitor và thay `COM9` bằng cổng USB Serial/JTAG của probe. Các lệnh sau nạp **ESP32-S3** và mở monitor.

```powershell
.\01_source\tools\dev.ps1 -p COM9 -b 460800 flash
.\01_source\tools\dev.ps1 -p COM9 monitor --no-reset
```

Gõ `help`, `status` và `diag`. Nhấn `Ctrl+]` để thoát. Chạy `.\open-vscode.ps1` để mở [workspace probe](esp32-probe.code-workspace). F5 tại đây debug ESP32-S3. Để debug STM32, mở workspace ứng dụng.

### Extension VS Code

Chạy từ gốc repo. Lưu riêng VSIX đã nghiệm thu trước khi đóng gói lại cùng phiên bản. [Bộ hồi quy firmware](01_source/docs/REGRESSION.md) kiểm tra SHA-256 của gói gốc.

```powershell
Set-Location 04_extension_for_vscode
npm.cmd ci --ignore-scripts
npm.cmd run verify
npm.cmd run package
```

Cài `04_extension_for_vscode/dist/magic-debugger-tool-0.9.0.vsix` qua **Extensions → Install from VSIX…**.

## Phần cứng

- [AI_PCB · REV 1.0](03_pcb/AI_PCB/AI_PCB.kicad_pro) — ESP32-S3 N16R8, schematic revision C, đầu nối SWD, encoder và microSD.
- [AI_PCB_OLED · REV 1.1](03_pcb/AI_PCB_OLED/README.md) — Bản thử có OLED SH1106 1,3 inch và bốn trụ đỡ. In [dưỡng 1:1](03_pcb/AI_PCB_OLED/output/pdf/OLED-fit-1to1.pdf) ở 100% để kiểm tra màn thật trước khi đặt bo. Giữ hai thư mục KiCad cạnh nhau để dùng chung footprint và model.

## Tài liệu

Các hướng dẫn chi tiết và biên bản thử nghiệm chủ yếu viết bằng tiếng Việt.

| Thư mục | Hướng dẫn |
|---|---|
| [01_source](01_source/README.md) | [Đọc mã firmware](01_source/docs/DOC_MA_FIRMWARE.md) · [Bài thực hành](01_source/step_by_step/README.md) · [Live Watch](01_source/docs/LIVE_WATCH_MEMORY.md) |
| [02_document](02_document/01_project_overview.md) | [Build](02_document/02_build_and_tooling.md) · [Kiến trúc](02_document/10_project_logic.md) · [microSD](02_document/11_sd_storage.md) · [VS Code](02_document/12_vscode_debug.md) |
| [03_pcb](03_pcb/) | [Sơ đồ nguyên lý](03_pcb/AI_PCB/AI_PCB.kicad_sch) · [Lắp ráp OLED](03_pcb/AI_PCB_OLED/README.md) |
| [04_extension_for_vscode](04_extension_for_vscode/README.md) | [ICD v1.4](04_extension_for_vscode/docs/FIRMWARE_ICD.md) · [Discovery](04_extension_for_vscode/docs/DISCOVERY_PROTOCOL.md) · [Kết quả kiểm thử](04_extension_for_vscode/docs/VALIDATION_0_9_0.md) |

## Kế hoạch và đóng góp

Xem [roadmap firmware](01_source/ROADMAP.md) và [roadmap extension](04_extension_for_vscode/docs/ROADMAP.md) để theo dõi giới hạn Flash, kết nối lại và kiểm thử IDE.

Khi [báo lỗi](https://github.com/nguyentriet0810/esp32-stm32-debug/issues), ghi rõ board, phiên bản firmware và VSIX, tốc độ SWD, debugger và cách tái hiện. Loại bỏ thông tin đăng nhập, ID thiết bị và ảnh Flash trước khi đăng công khai. Khi sửa mã, xem [quy chuẩn](02_document/06_coding_standard.md) và ghi rõ bài nào chạy trên PC hoặc trên mạch.

## Giấy phép và nguồn tham khảo

Mã gốc MAGIC dùng [GPL-3.0-or-later](LICENSE). Dự án sử dụng ESP-IDF và Black Magic Debug. Một phần mã SWD và lớp giao tiếp nền tảng được điều chỉnh từ MCUViewer-probe. Xem [thông báo nguồn và giấy phép](02_document/08_third_party_notices.md).
