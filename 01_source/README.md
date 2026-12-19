# MAGIC 0.9.0 · Firmware ESP32-S3

ESP32-S3 N16R8 nối máy tính với STM32 qua Wi-Fi và SWD. Firmware dùng
ESP-IDF v6.1, Black Magic Debug v2.1.0 và ICD v1.4. Trên máy tính, cài
[extension MAGIC 0.9.0](../04_extension_for_vscode/README.md).

[Việc tiếp theo](ROADMAP.md) · [Đọc mã nguồn](docs/DOC_MA_FIRMWARE.md) ·
[13 bài thực hành](step_by_step/README.md) · [Danh mục STM32](docs/STM32_SUPPORT.md)

## Phạm vi đã thử trên mạch

Tính đến 18/12/2026, probe đã chạy trên **9 dòng STM32 với 10 mẫu chip**.
Trong đó, **6 dòng** đã thử với firmware và extension 0.9.0. **3 dòng** còn lại
đã thử trên bản 0.8.x và cần chạy lại trên 0.9.0. Kết quả chỉ áp dụng cho
mẫu và cấu hình đã thử. Mỗi tên có dấu `/` trong bảng chỉ một mẫu mà probe
nhận diện được đến nhóm chip.

### Đã thử với firmware và extension 0.9.0

Các lượt thử dùng ARM GDB và các module từ VSIX qua LAN, không nối nRST.
Chọn tên dòng để xem biên bản, cấu hình và kết quả đối chiếu Flash.

| Dòng | Mẫu đại diện | SWD khi nạp | Kết quả trên mạch |
|---|---|---|---|
| [C5](docs/C5_0_9_0_ACCEPTANCE.md) | NUCLEO-C562RE | 400 kHz | Đạt 15/15 bài, khôi phục và đối chiếu từng byte của 512 KiB gốc. |
| [G0](docs/G0_0_9_0_ACCEPTANCE.md) | G03/4 (`0x466`) | 100 kHz | Nạp và đọc lại 32 KiB, thử breakpoint, chạy từng lệnh và Live Watch. Đã xóa về trạng thái trắng ban đầu. |
| [G4](docs/G4_0_9_0_DEBUG.md) | G47x | 1 MHz | Debug, Live Watch, nạp và xóa cả hai bank, khôi phục 512 KiB từ Flash trắng. |
| [U5](docs/U5_0_9_0_ACCEPTANCE.md) | U575/585 | 2 MHz | Debug, Live Watch, nạp, xóa và khôi phục đủ 2 MiB. Một lượt nạp ở 4 MHz gặp lỗi ghi. |
| [WB](docs/WB_0_9_0_ACCEPTANCE.md) | WB35/55 | 2 MHz | Debug, Live Watch, nạp, xóa theo vùng và khôi phục 824 KiB ứng dụng CPU1. Chưa thử CPU2. |
| [WBA](docs/WBA6_0_9_0_ACCEPTANCE.md) | WBA65 | 2 MHz | Debug, Live Watch, nạp, xóa và khôi phục 2 MiB trên hai bank. GDB báo 23 KB/s khi nạp và 26 KB/s khi khôi phục. |

**Lưu ý khi nạp và khôi phục**

- **WB35/55** · Tránh lệnh **Erase toàn chip** của VSIX 0.9.0. Mẫu đã thử có
  200 KiB được bảo vệ. Chỉ xóa trong vùng ứng dụng CPU1 theo `flash_usable_kib` của từng chip.
- **U5 và WBA65** · Với ảnh 2 MiB, đặt `magicProbe.operationTimeoutSeconds` bằng
  `600` để đủ thời gian nạp, so sánh và đọc lại. Mức mặc định 120 giây quá ngắn trên mạng thử.
- **G4 và WB** · Sau khi sửa lỗi `E01`, cả hai mẫu đều attach ngay lần đầu khi
  Flash ứng dụng trắng ở 100 kHz, 400 kHz, 1 MHz và 2 MHz.

### Cần thử lại trên 0.9.0

| Dòng | Mẫu đại diện | Firmware đã thử |
|---|---|---|
| F1 | F103, 64 KiB Flash | 0.8.5 |
| F4 | F401 và F411 | 0.8.4 trên F401, 0.8.5 trên F411 |
| H5 | NUCLEO-H503RB | 0.8.5 |

[Kế hoạch kiểm thử](ROADMAP.md) gồm chạy lại bốn board này và kiểm tra riêng
thao tác F5 trong VS Code với Cortex-Debug và bộ debug ST.

### Đã có driver, chưa thử trên mạch

[Danh mục firmware](docs/STM32_SUPPORT.md) liệt kê **26 nhóm MCU và biến thể**,
trong đó **17 nhóm** chưa có kết quả trên chip thật. Danh mục tính riêng L4+,
H7R/S và WB0. Lõi Cortex-M4 của MP15 nằm ngoài con số 26.

| Phân khúc | Nhóm cần kiểm chứng |
|---|---|
| Hiệu năng cao | F2, F7, H7, H7R/S |
| Phổ thông | C0, F0, F3 |
| Tiết kiệm điện | L0, L1, L4, L4+, L5, U0, U3 |
| Không dây | WB0, WL, WL3 |

## Kết nối

| Dịch vụ | Cổng | Vai trò |
|---|---|---|
| GDB | TCP 2022 | Debug và nạp qua SWD |
| Discovery | UDP 2023 | Tìm probe theo ID trên LAN |
| Live Watch | TCP 2024 | Đọc RAM khi ứng dụng đang chạy |

Dùng mạng LAN tin cậy. Trong monitor gõ `status` để xem IP và `diag` để xem
thống kê. Trong extension chọn **Scan LAN**, chọn đúng probe rồi kiểm tra target.
Lưu bản sao Flash trước khi chạy bài có ghi dữ liệu.

Để đổi router, bật STA setup trên OLED, kết nối điện thoại với AP của probe
và mở [trang Wi-Fi](http://192.168.4.1/). Chọn **Scan Wi-Fi** hoặc nhập SSID
2,4 GHz. Chạm biểu tượng mắt để kiểm tra mật khẩu vừa nhập. Trang tự ẩn
mật khẩu khi gửi hoặc chuyển sang ứng dụng khác. Khi router mất sóng,
probe tạm hoãn kết nối lại trong lúc quét. Xem [kiểm thử Wi-Fi](docs/REGRESSION.md#kiểm-thử-wi-fi).

- [Pin, OLED, encoder và Wi-Fi](../02_document/05_hardware_and_local_ui.md)
- [Giao thức LAN](../04_extension_for_vscode/docs/FIRMWARE_ICD.md)
- [Live Watch và giới hạn RAM](docs/LIVE_WATCH_MEMORY.md)
- [UID và geometry](docs/UID_PROFILE_PROTOCOL.md) · [Controller Flash](docs/CONTROLLERS.md)

## Bắt đầu trong VS Code

Từ thư mục `01_source`, mở workspace bằng:

```powershell
..\open-vscode.ps1
```

Script mở [esp32-probe.code-workspace](../esp32-probe.code-workspace) bằng profile riêng
**ESP32 Probe**, đồng thời chuẩn bị đường dẫn SDK cho extension. Các extension được
khuyến nghị là ESP-IDF, C/C++ và CMake syntax.

- `Ctrl+Shift+B`: build firmware Debug.
- `Terminal → Run Task → ESP32: Flash`: nạp qua USB, cổng mặc định COM9.
- `ESP32: Monitor`: mở console; `Ctrl+]` để thoát và nhả COM trước lần nạp tiếp theo.
- `F5`: build, nạp và debug **ESP32 probe** qua USB-JTAG. Debug ứng dụng **STM32** dùng
  ARM GDB/Cortex-Debug qua TCP 2022, xem [hướng dẫn STM32](../02_document/12_vscode_debug.md).

Các lệnh bên dưới đều chạy tại thư mục `01_source`:

```powershell
.\tools\dev.ps1 build
.\tools\dev.ps1 -p COM9 -b 460800 flash
.\tools\dev.ps1 -p COM9 monitor --no-reset
```

Để dùng trực tiếp `idf.py` trong PowerShell hiện tại:

```powershell
. .\tools\terminal.ps1
idf.py build
idf.py -p COM9 monitor --no-reset
```

Dấu chấm đầu dòng là thao tác dot-source. Script này nạp toolchain cục bộ và định nghĩa
`idf.py` gọi qua `dev.ps1`, nên vẫn dùng đúng cấu hình `build-vscode`. Khi có dấu nhắc
`PS ...>` là đang ở PowerShell; lệnh firmware như `status` chỉ gõ bên trong monitor.

## Muốn chỉnh gì thì mở file nào?

| Phần cần chỉnh | File chính | Vai trò |
|---|---|---|
| Thứ tự khởi động, chính sách lỗi | [main/main.c](main/main.c) | Gọi các dịch vụ từ `app_main()` |
| Thống kê phiên, lỗi và timing | [probe_diagnostics.c](components/probe_diagnostics/probe_diagnostics.c) | Counter từ boot và snapshot; lệnh `diag` nằm trong `probe_console.c` |
| Trang menu, tiêu đề, dòng chọn, Back, preset | [probe_ui_settings.c](components/probe_local_ui/probe_ui_settings.c), [header](components/probe_local_ui/probe_ui_settings.h) | Model thuần C; xử lý input và tạo tám dòng chữ |
| Nhận encoder, lịch vẽ, gọi dịch vụ từ UI | [probe_local_ui.c](components/probe_local_ui/probe_local_ui.c) | Task sở hữu màn hình; nối model với phần cứng/NVS/mạng |
| Lưu/đọc mức OLED | [probe_ui_preferences.c](components/probe_local_ui/probe_ui_preferences.c) | NVS namespace `probe_ui`, khóa u8 `oled_pct` |
| Driver màn hình, vị trí pixel, animation | [probe_oled.c](components/probe_oled/probe_oled.c) | SH1106, truyền page I2C, vẽ chữ/startup và contrast |
| Font | [font8x8_basic_tr.h](components/probe_oled/font8x8_basic_tr.h) | Bảng font 8×8, 128 glyph |
| Encoder/nút: GPIO, polling | [probe_encoder.c](components/probe_encoder/probe_encoder.c) | Đọc chân và đưa sự kiện vào queue |
| Encoder: giải mã xoay/debounce | [probe_encoder_decode.c](components/probe_encoder/probe_encoder_decode.c) | Logic độc lập SDK, có thể kiểm thử host |
| AP, STA, kết nối lại và profile router | [probe_network.c](components/probe_network/probe_network.c) | Driver Wi-Fi và namespace NVS `probe_wifi` |
| Nội dung trang cấu hình điện thoại | [wifi_portal.html](components/probe_wifi_setup/wifi_portal.html) | HTML/CSS/JavaScript nhúng, giao diện tiếng Anh |
| HTTP API, scan, lưu mạng, Ping | [probe_wifi_setup.c](components/probe_wifi_setup/probe_wifi_setup.c) | HTTP trên AP, worker cấu hình và trạng thái bất đồng bộ |
| Decode form/escape JSON | [probe_wifi_form.c](components/probe_wifi_setup/probe_wifi_form.c) | Logic có giới hạn kích thước, kiểm thử host |
| Thêm lệnh serial | [probe_console.c](components/probe_console/probe_console.c) | Parse lệnh và gọi API của component tương ứng |
| Dịch vụ GDB, session và queue | [probe_debug.c](components/probe_debug/probe_debug.c) | Listener TCP và task sở hữu phiên debug |
| Timing/GPIO giao dịch SWD | [probe_swd.c](components/probe_debug/port/probe_swd.c) | Port SWD trên ESP32, chỉ được owner gọi |
| Cầu nối backend BMD | [probe_platform.c](components/probe_debug/port/probe_platform.c), [probe_bmd](components/probe_bmd/) | Platform hooks và adapter build upstream |
| Trạng thái hiển thị/chẩn đoán | [probe_state.h](components/probe_state/include/probe_state.h), [probe_state.c](components/probe_state/probe_state.c) | API cập nhật/copy snapshot có đồng bộ |
| microSD | [probe_sd.c](components/probe_sd/probe_sd.c) | Mount/unmount, list/read/write có giới hạn |
| Pin mặc định, tính năng phần cứng | [Kconfig](components/probe_board/Kconfig), [sdkconfig.defaults](sdkconfig.defaults) | Kconfig cố định pin PCB; defaults chọn profile/tính năng |
| Dung lượng và địa chỉ flash | [partitions.csv](partitions.csv) | Phân vùng ESP32 và các vùng dữ liệu dành sẵn |

Ví dụ thêm một trang OLED: khai báo trạng thái/trang trong `probe_ui_settings.h`, xử lý
chọn/xoay/Back và render trong `probe_ui_settings.c`. Nếu trang cần dữ liệu thật, nối
snapshot/yêu cầu dịch vụ trong `probe_local_ui.c`. Driver `probe_oled.c` nhận các dòng
đã render, nên thay đổi nội dung menu thường nằm ở model.

## Cấu hình, build và file sinh ra

| File/thư mục | Cách dùng |
|---|---|
| `sdkconfig.defaults` | Cấu hình nền được commit: N16R8, flash/PSRAM, pin và ngoại vi |
| `sdkconfig.vscode.defaults` | Overlay cho Debug và console USB native |
| `sdkconfig.vscode` | Cấu hình đã sinh của VS Code, không commit |
| `sdkconfig` | Cấu hình đã sinh của build CLI, không commit |
| `build-vscode/` | App/ELF, partition binary, compile database của Debug |
| `build/` | Kết quả của `tools/idf.ps1`, độc lập với `build-vscode` |
| `tooling.lock.json` | Ghim SDK/BMD và công cụ; thay dependency theo quy trình setup |

Luồng VS Code dùng `tools/dev.ps1`. Luồng CLI riêng dùng `tools/idf.ps1`; hai build
có cấu hình và đầu ra riêng. IntelliSense của workspace đọc
`build-vscode/compile_commands.json`, nên build/reconfigure sau khi đổi source/CMake.

```powershell
# Sau khi thêm file .c hoặc đổi CMake/Kconfig
.\tools\dev.ps1 reconfigure build

# Điều chỉnh cấu hình build đang dùng
.\tools\dev.ps1 menuconfig

# In bảng phân vùng
.\tools\dev.ps1 partition-table
```

Thêm `.c` vào `SRCS` trong CMakeLists của component. API dùng bên ngoài component đặt
trong `include/`; khai báo dependency công khai bằng `REQUIRES`, dependency nội bộ bằng
`PRIV_REQUIRES`. Không sửa các file sinh ra trong `build*/`.

Giá trị đã có trong `sdkconfig.vscode` có thể ưu tiên hơn defaults: sau khi thay defaults,
đối chiếu cấu hình thực tế bằng `menuconfig`/file đã sinh. Hướng dẫn môi trường và máy mới
nằm trong [Build và bộ công cụ](../02_document/02_build_and_tooling.md).

## Kiểm thử

Chạy từ `01_source`. Bộ hồi quy dùng GCC trên máy, Node.js, Python của ESP-IDF
và gói VSIX 0.9.0 đã đối chiếu SHA-256 trong `04_extension_for_vscode/dist/`.
Khi chạy không có `--build`, bước kiểm kê vẫn cần ELF và source sinh trong
`build-vscode/`. Xem [quy trình hồi quy và kiểm thử C562](docs/REGRESSION.md).

```powershell
$python = '.\.tooling\python-env\Scripts\python.exe'
& $python .\tools\run_regression.py --build
```

Kiểm tra bổ sung cho UI, SD và cổng cấu hình Wi-Fi trên PC.

```powershell
& $python .\tools\test_oled_host.py
& $python .\tools\test_ui_preferences_host.py
& $python .\tools\test_sd_host.py
& $python .\tools\test_wifi_form_host.py
node .\tests\wifi_portal_test.cjs
```

## Dữ liệu cục bộ

- `build-vscode/` là đầu ra Debug đang dùng. Build CLI có thể tạo lại `build/`.
- `.cache/firmware-0.9.0/` giữ binary, ELF, kết quả và Flash gốc của lượt nghiệm thu.
  Các liên kết vào cache trong báo cáo chỉ mở được trên máy thử.
- `.cache/controllers/` và `.cache/uid-profiles/` chứa đầu vào đối chiếu từ ST.
  Giữ các thư mục này khi cần tái lập ngoại tuyến.
- Trước khi dọn cache, lưu riêng dữ liệu phục hồi cùng manifest, log và hash.
  Các bản trước có thể tra trong lịch sử Git tại commit `5ac13e4`.
