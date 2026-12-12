# Build và bộ công cụ

Chạy các lệnh từ gốc repository. Với PCB **AI_PCB** và firmware **0.9.0**,
dùng `01_source/tools/dev.ps1` để build đúng cấu hình Debug của workspace ESP32.
COM9 là cổng đã thử trên máy phát triển. Kiểm tra cổng thực tế mỗi lần đổi board.

| Luồng | Script trong 01_source | Cấu hình | Đầu ra | Console theo defaults |
|---|---|---|---|---|
| Workspace ESP32 | `tools/dev.ps1` | `sdkconfig.vscode` | `build-vscode/` | USB Serial/JTAG tại J1 |
| CLI riêng | `tools/idf.ps1` | `sdkconfig` | `build/` | UART0 tại J2, log phụ qua USB |

`build/` cũ đã được lưu riêng. Script CLI sẽ tạo lại khi cần. Bộ kiểm kê STM32
đọc ELF và file dispatch sinh trong `build-vscode/`.

## Phát triển firmware ESP32 trong VS Code

Từ thư mục repository, chạy launcher để luôn chọn profile VS Code riêng của dự án:

```powershell
.\open-vscode.ps1
# Hoặc gọi trực tiếp:
code --new-window --profile "ESP32 Probe" .\esp32-probe.code-workspace
```

Profile **ESP32 Probe** được tạo từ profile trống, có thiết lập và danh sách extension
riêng. Workspace đã được gắn với profile này trên máy hiện tại. Chỉ có ba extension:

- `espressif.esp-idf-extension` **2.3.0**: build, nạp và debug ESP32.
- `ms-vscode.cpptools` **1.35.6**: IntelliSense và định dạng C/C++.
- `twxs.cmake` **0.0.17**: tô màu cú pháp CMake.

STM32Cube, PlatformIO, Cortex-Debug và CMake Tools không được cài trong profile này.
Các profile khác giữ nguyên danh sách extension và thiết lập. Trên máy mới, lệnh mở
ở trên tạo profile trống nếu chưa có; sau đó cài ba extension được workspace đề xuất
vào **ESP32 Probe**. Launcher không tự cài extension.

Workspace chỉ mở `01_source`. SDK, Python, compiler, GDB, OpenOCD và clang-format đều trỏ tới
bộ công cụ cục bộ đã ghim. Không cần chạy Installation Manager để tải một SDK khác.
`idf.extensionActivationMode = always` kích hoạt ESP-IDF cho workspace này dù bộ
nhận diện tự động không nhận CMakeLists có kiểm tra phiên bản SDK của dự án.
Launcher sinh `01_source/.vscode/settings.json` với đường dẫn môi trường thực tế từ
template `idf.customExtraVars` trong workspace; ESP-IDF 2.3 không thay biến
`${workspaceFolder}` bên trong object này. File cục bộ được Git bỏ qua; chạy lại
launcher sau khi chuyển repository sang đường dẫn khác.

Cấu hình build Debug dùng `sdkconfig.vscode.defaults` sau `sdkconfig.defaults`, sinh
`sdkconfig.vscode` và output trong `build-vscode`. Optimization Debug (`-Og`) giúp xem
biến và step code; GPIO/N16R8 giữ theo PCB. Console chính qua USB Serial/JTAG nên các
lệnh `status`, `pins`, `wifi`, `sd` dùng trực tiếp trên COM9. Build CLI `tools/idf.ps1`
và cấu hình `sdkconfig` hiện có vẫn độc lập với profile này.

| Thao tác | Cách dùng |
|---|---|
| Build Debug | `Ctrl+Shift+B` hoặc task `ESP32: Build` |
| Nạp firmware | Task `ESP32: Flash` hoặc `ESP32: Build + Flash` |
| Xem log và gửi lệnh USB | Task `ESP32: Monitor`; thoát bằng `Ctrl+]` |
| Build, nạp và mở console | Task `ESP32: Build + Flash + Monitor` |
| Debug ESP32-S3 qua USB-JTAG | `F5`, chọn `ESP32-S3: Build, Flash and Debug (USB-JTAG)` |
| Chỉnh cấu hình | Task `ESP32: Menuconfig` |
| Sinh lại build database | Task `ESP32: Reconfigure` |

`F5` build và nạp bản Debug trước, rồi kết nối OpenOCD và dừng ở `app_main`.
OpenOCD thực hiện `init; reset halt` trước khi GDB kết nối để đọc bản đồ flash từ
trạng thái dừng xác định; server chỉ lắng nghe trên localhost.
Đặt breakpoint bằng `F9`; step `F10`/`F11`, chạy tiếp `F5`, dừng debug `Shift+F5`.
Đây là debug **ESP32 của probe**, không phải kết nối tới STM32 qua TCP2022.
Đóng monitor trước khi Flash hoặc Debug để giải phóng cổng COM.
Nếu Windows đổi số COM, sửa `idf.port` trong file workspace cho đúng thiết bị.

Terminal mặc định **ESP32 Probe (ESP-IDF v6.1)** trong workspace có sẵn môi trường và
hàm `idf.py` của profile lập trình:

```powershell
idf.py build
idf.py -p COM9 flash
idf.py -p COM9 monitor --no-reset
idf.py menuconfig
```

Terminal tạo bằng **ESP-IDF: Open ESP-IDF Terminal** chạy `export.ps1` của extension,
đặt alias `idf.py` gọi SDK trực tiếp. Với terminal đó, chỉ rõ build folder để dùng
đúng ELF của bản Debug đã nạp:

```powershell
idf.py -B build-vscode -p COM9 monitor --no-reset
```

Hoặc thoát monitor bằng `Ctrl+]`, rồi từ `01_source` kích hoạt lại terminal dự án:

```powershell
. .\tools\terminal.ps1
idf.py -p COM9 monitor --no-reset
```

Script bỏ alias của extension trong process hiện tại trước khi đặt hàm wrapper.
Launcher chuẩn hóa đường dẫn môi trường sang dấu `\` trên Windows, vì SDK so sánh
đường dẫn Python dạng chuỗi. Các dòng monitor `GDB cannot open ... COMx` và
`Using \\.\COM9 instead` là thông báo chuyển tên cổng trên Windows, không phải lỗi mở COM.

Trong terminal bên ngoài VS Code có thể gọi tương đương:

```powershell
.\01_source\tools\dev.ps1 build
.\01_source\tools\dev.ps1 -p COM9 flash
```

IntelliSense đọc `build-vscode/compile_commands.json`; build/reconfigure lần đầu cần
hoàn tất trước khi editor có đủ thông tin header. Formatter dùng `.clang-format` của
repository. `.tooling` và `.cache` được ẩn trong Explorer để tập trung vào mã dự án.

Các file cấu hình workflow được giữ trong workspace, không ghi đè thiết lập VS Code
toàn cục hoặc các project STM32 khác. Tài liệu attach STM32 riêng nằm ở
[hướng dẫn MAGIC và hai debugger](12_vscode_debug.md).

Tham chiếu cấu hình: [Profile và extension riêng trong VS Code](https://code.visualstudio.com/docs/configure/profiles),
[SDK cục bộ trong extension Espressif](https://docs.espressif.com/projects/vscode-esp-idf-extension/en/latest/installation.html)
và [debug USB-JTAG với gdbtarget](https://docs.espressif.com/projects/vscode-esp-idf-extension/en/latest/debugproject.html).

## Bộ công cụ cục bộ

Mọi đường dẫn build được tính từ vị trí `01_source`, gồm:

- `.tooling/esp-idf-v6.1`: ESP-IDF và các submodule thành phần.
- `.tooling/idf-tools`: toolchain, công cụ hỗ trợ và bản tải về được cache.
- `.tooling/python`: Python runtime Windows x64.
- `.tooling/python-env`: môi trường Python cho ESP-IDF.

Dùng môi trường Python đi kèm project để build.
Script cập nhật đường dẫn nền của venv theo vị trí project khi chạy.
Git và Windows vẫn là các điều kiện của máy host.

`tooling.lock.json` ghim ESP-IDF v6.1 tại commit
`fff9895c82d744c7237be8847347bdd1b07c6643` và ghi phiên bản bộ công cụ tham chiếu.
Danh sách công cụ tải về và checksum nằm trong `tools/tools.json` của SDK đã ghim.
Dependency Python được lưu tại `01_source/tooling/python-requirements.lock.txt`.

## Build với bộ công cụ đã có

Từ thư mục gốc repository:

```powershell
.\01_source\tools\idf.ps1 --version
.\01_source\tools\idf.ps1 build
```

Có thể gọi script bằng đường dẫn tuyệt đối từ bất kỳ thư mục nào.
Tham số được chuyển trực tiếp cho `idf.py`, không ghép thành lệnh để đánh giá lại.
Output và cache nằm trong `01_source/build` và `01_source/.cache`.

Trên máy mới, chạy setup trước. Để kiểm tra firmware hiện hành và tạo ELF
cho bộ hồi quy, chạy `.\01_source\tools\dev.ps1 build`. Xem
[kết quả và lệnh hồi quy](09_integration_validation.md).

Mã tự viết dùng C17, adapter có header Xtensa/FreeRTOS dùng GNU17 (SDK-004),
đều có strict warnings và GCC analyzer qua `cmake/project_options.cmake`.
Do SDK truyền thêm `-std=gnu23`, dialect dự án được đặt ở source option cuối cùng để có hiệu lực.
SDK và BMD giữ mode upstream; xem [quy chuẩn mã](06_coding_standard.md).

## Clone và khôi phục trên máy mới

```powershell
git clone --recurse-submodules https://github.com/nguyentriet0810/esp32-stm32-debug.git
cd esp32-stm32-debug
.\01_source\tools\setup.ps1 -PythonHome 'C:\Path\To\Python311'
.\01_source\tools\dev.ps1 build
```

Repo public, có thể clone qua HTTPS mà không cần đăng nhập GitHub.
`-PythonHome` trỏ tới bộ cài Python 3.11 Windows x64 có `python.exe` và thư viện chuẩn;
script sao chép runtime vào `.tooling/python`. Bản tham chiếu hiện dùng Python 3.11.2.
Nếu đã khôi phục `.tooling/python`, có thể bỏ tham số này.

`setup.ps1` khôi phục SDK và Black Magic Debug đúng gitlink/lock, cài công cụ cho ESP32-S3 theo manifest của SDK,
tạo venv, cài dependency Python đã ghim và kiểm tra dependency của ESP-IDF.
Lần setup trên máy mới cần kết nối mạng. Binary toolchain không nằm trong lịch sử Git.

## Nạp và xem log

Đóng monitor trước khi nạp. Lệnh flash ghi firmware lên ESP32. Đối chiếu
bảng phân vùng và sao lưu dữ liệu trước khi thay bố cục Flash.

```powershell
.\01_source\tools\dev.ps1 -p COM9 -b 460800 flash
.\01_source\tools\dev.ps1 -p COM9 monitor --no-reset
```

Với cấu hình Debug, gõ `help`, `status` và `diag` trong monitor USB tại J1.
Cấu hình CLI mặc định nhận lệnh UART0 qua J2 (GPIO43 TX, GPIO44 RX).
Kiểm tra `CONFIG_ESP_CONSOLE_*` của đúng cấu hình nếu đọc được log nhưng không nhập được lệnh.

Log ứng dụng mong đợi:

```text
Flash: physical 16777216 bytes, configured 16777216 bytes
PSRAM: 8388608 bytes
Board bring-up passed: ESP32-S3 N16R8
```

## Cấu hình bộ nhớ

Flash Quad SPI và PSRAM Octal SPI là hai cấu hình riêng. Không chọn Quad PSRAM cho R8.
`partitions.csv` dùng bố cục N16 đã chốt ngày 26/11/2026:

| Vùng | Type / subtype | Offset | Dung lượng |
|---|---|---:|---:|
| `nvs` | data / nvs | `0x009000` | 64 KiB |
| `phy_init` | data / phy | `0x019000` | 8 KiB |
| `otadata` | data / ota | `0x01B000` | 8 KiB |
| `ota_1` | app / ota_0 | `0x020000` | 4 MiB |
| `ota_2` | app / ota_1 | `0x420000` | 4 MiB |
| `coredump` | data / coredump | `0x820000` | 256 KiB |
| `fw_1` | data / undefined | `0x860000` | 2 MiB |
| `fw_2` | data / undefined | `0xA60000` | 2 MiB |
| `storage` | data / fat | `0xC60000` | 3,625 MiB |

Bootloader dành `0x000000..0x007FFF` (32 KiB), bảng phân vùng ở `0x008000` (4 KiB).
Khoảng `0x01D000..0x01FFFF` là 12 KiB căn chỉnh trước app; vùng cuối kết thúc đúng
`0x1000000`, tương ứng 16 MiB. R8 là PSRAM 8 MiB riêng, không nằm trong CSV này.

`ota_1`/`ota_2` là nhãn do dự án đặt; subtype SDK phải liên tiếp từ ota_0/ota_1.
SDK có thể cảnh báo nhãn trùng tên subtype nhưng khác số: đó là chủ ý đánh số 1/2 của
dự án, không phải đổi thứ tự boot slot. `otadata` bắt buộc đúng `0x2000` (8 KiB);
64 KiB sẽ bị bộ kiểm tra CSV từ chối. Khi metadata OTA trống và không có factory,
bootloader chọn slot SDK ota_0, tức nhãn `ota_1` tại `0x20000`.

Hai vùng `fw_1`/`fw_2` dành cho ảnh `.bin` STM32, mỗi ảnh tối đa 2 MiB; metadata dự kiến
(tên, độ dài, địa chỉ STM32, SHA-256/trạng thái hợp lệ) lưu NVS. Chúng là data partition,
không dùng subtype app và không được ESP32 bootloader chọn để chạy.

Bảng phân vùng mới chuẩn bị dung lượng; chưa có đường tải OTA ESP32, ghi/chọn ảnh STM32,
format/mount FAT nội bộ hay bật crash capture. Hiện microSD vẫn mount riêng tại `/sdcard`.
`phy_init` cũng chưa được dùng để nạp PHY data vì SDK đang lấy init data từ app.

Kiểm tra bảng và build bằng SDK được ghim:

```powershell
.\01_source\tools\dev.ps1 partition-table build
```

### Chuyển từ bảng factory 4 MiB trước đây

NVS cũ ở `0x9000` dài 24 KiB, firmware cũ ở `0x10000`. NVS mới dài 64 KiB nên phủ lên
vùng PHY/app cũ; firmware mới bắt đầu `0x20000`. Nạp bảng phân vùng đơn lẻ trong lúc
app cũ còn nguyên không tạo thành một bản chuyển đổi hoàn chỉnh.

Trình tự chuyển đổi giữ cấu hình:

1. Sao lưu flash 16 MiB và lấy snapshot NVS cũ 24 KiB trước khi ghi.
2. Tạo ảnh NVS 64 KiB: giữ nguyên 24 KiB đầu, thêm 40 KiB `0xFF`; xóa trắng vùng PHY mới.
3. Trong một phiên ROM/esptool, ghi bootloader, bảng mới, NVS đã mở rộng, PHY trống,
   `ota_data_initial.bin` và firmware tại offset lấy từ `flasher_args.json`; chỉ reset sau khi ghi xong.
4. Xác minh hash ghi flash, đọc lại metadata và kiểm tra STA vẫn dùng cấu hình đã lưu.

Không dùng `erase-flash` để chuyển đổi. Các lần build/flash tiếp theo dùng `dev.ps1` như
thường lệ; flash args được SDK sinh từ CSV, gồm app ở `0x20000` và otadata ở `0x1B000`.
Full flash/ảnh NVS chứa cấu hình riêng, chỉ giữ trong cache đã bị Git bỏ qua.

Đã thực hiện trên PCB COM9 ngày 26/11/2026: sao lưu đủ 16.777.216 byte, kiểm tra
CSV/binary/flash args, build Debug và chuyển đổi thành công. App 1.067.232 byte nằm
trong slot 4 MiB, SDK báo còn 75% trống. Đọc lại vùng `0x8000..0x1CFFF` xác nhận
bảng trên mạch khớp CSV và NVS 64 KiB khớp byte với ảnh gồm 24 KiB cũ + 40 KiB trống.
STA tự nối lại cùng profile/IP trước đó; console báo OLED online, SD mounted, errors=0.
Log, bản sao lưu flash, NVS và ảnh chuyển đổi nằm tại
`_archive/5ac13e4/01_source/.cache/partitions-n16-20261126/`; COM9 đã đóng sau kiểm tra.

Tham chiếu: [ESP-IDF partition tables](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/partition-tables.html),
[OTA data và boot slot](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-reference/system/ota.html#ota-data-partition).

`sdkconfig` là trạng thái sinh ra cục bộ. Git lưu `sdkconfig.defaults`.
Khi thay defaults sau lần build đầu, cập nhật bằng `menuconfig`, hoặc sao lưu
`sdkconfig` trước khi tạo lại; giá trị đã có trong `sdkconfig` được ưu tiên hơn defaults.

## Cấu hình và kiểm tra firmware

`menuconfig` → `STM32 probe hardware` cho phép đổi clock SWD khởi tạo, cổng TCP,
bật/tắt OLED và encoder. Pin cố định theo PCB mới nhất, không còn profile pin DevKit.
Profile N16R8 từ chối chân trùng hoặc chân dành cho flash/PSRAM,
USB, UART0, boot strap; nhóm microSD GPIO38–42 thuộc riêng component `probe_sd`. Defaults giữ OLED/encoder bật
để phát hiện khi cắm vào; thiếu OLED là lỗi không nghiêm trọng.

Pin mặc định theo schematic revision C: SWDIO/SWCLK/SWO/nRST = 4/5/6/7,
OLED SDA/SCL = 8/9, encoder A/B/SW = 15/16/17. Các symbol GPIO trong Kconfig không
còn cho sửa bằng menuconfig; khi reconfigure, giá trị pin đã lưu được thay bằng pin PCB.
Sau cập nhật source/Kconfig, chạy:

```powershell
.\01_source\tools\dev.ps1 reconfigure build
```

microSD được bật mặc định (`CONFIG_PROBE_SD_ENABLE=y`), SPI tối đa 4000 kHz qua
`CONFIG_PROBE_SD_MAX_FREQ_KHZ`. Có thể tắt riêng driver trong menuconfig; GPIO vẫn cố định.
Thẻ FAT được mount tại `/sdcard`; thiếu/lỗi thẻ không dừng probe, không tự format.
Xem [lệnh console và quy trình kiểm tra SD](11_sd_storage.md).
### Đối chiếu GPIO với KiCad

Ngày 13/12/2026, phép kiểm dưới đây đạt với cả 14 GPIO. Xuất lại netlist
sau mỗi lần đổi schematic hoặc cấu hình chân.

```powershell
New-Item -ItemType Directory -Force .\01_source\.cache\schematic_audit > $null
& 'C:\Program Files\KiCad\10.0\bin\kicad-cli.exe' sch export netlist --format kicadxml -o .\01_source\.cache\schematic_audit\latest.xml .\03_pcb\AI_PCB\AI_PCB.kicad_sch
if ($LASTEXITCODE) { throw 'Xuất netlist thất bại' }
& .\01_source\.tooling\python-env\Scripts\python.exe .\01_source\tools\test_board_config.py --netlist .\01_source\.cache\schematic_audit\latest.xml --sdkconfig .\01_source\sdkconfig.vscode
```

Script kiểm tra 14 GPIO, kết nối J3/J4/J5 và pin trong cấu hình build.
Chú thích tự do trong schematic còn ghi nhóm SD GPIO14–18 là thông tin cũ; kết nối
netlist thực tế dùng CS/MOSI/SCK/MISO/DETECT = 38/39/40/41/42.

Console USB của workspace hoặc UART0 115200 của cấu hình CLI nhận các lệnh `help`, `diag`, `target`, `wifi <SSID>|<password>`, `status`, `pins`, `clock <Hz>`, `ap`.
`net` đọc trạng thái web/Ping/scan; `ping` gửi ba gói tới gateway router qua STA;
`scan` quét Wi-Fi và đọc số mạng/kết quả bằng `net` sau vài giây.
Điện thoại có thể nhập Wi-Fi tại `http://192.168.4.1` sau khi nối AP được hiển thị ở
OLED Settings → Link → WiFi và bật STA setup ON. Xem thông tin AP bằng lệnh `ap`.
`web on` / `web off` cũng điều khiển chế độ web qua console mà không ngắt STA.
[Hướng dẫn và kiểm thử](05_hardware_and_local_ui.md).
SSID 1–32 byte, mật khẩu WPA2 8–63 byte; dấu `|` phân cách nên không dùng trong SSID.
Không echo đầu vào credential, không đưa mật khẩu STA vào log. NVS hiện chưa mã hóa;
đây là cấu hình lưu cục bộ của nguyên mẫu. Lệnh `ap` chỉ in credential AP khi được gọi trực tiếp.
Đổi mạng bị từ chối khi có phiên GDB. Clock đặt qua console chỉ lưu trong RAM. Các lựa chọn SWD trên OLED hiện là model giao diện.

Thử transport trên probe đang chạy:

```powershell
. .\01_source\tools\environment.ps1
$probeIp = Read-Host 'IP của probe'
& $probePython .\01_source\tools\test_gdb_transport.py $probeIp --expect-no-target
```

Chỉ dùng `--expect-no-target` khi chưa nối STM32. Script thực hiện scan SWD nhưng không
erase/program flash. Test cần PC truy cập được IP của probe; script không tự đổi Wi-Fi PC.
