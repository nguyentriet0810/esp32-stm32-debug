# MAGIC Wi-Fi Probe — tích hợp debugger của project

Extension chạy trên PC, thêm probe ESP32 Wi-Fi/SWD vào **Cortex-Debug** hoặc
**STM32CubeIDE for Visual Studio Code** đang dùng trong project. Sau khi thiết lập,
chọn cấu hình MAGIC trong Run and Debug rồi bấm **F5**. Breakpoint, Variables,
Watch, Call Stack, Continue, Pause và Step vẫn do debugger tiêu chuẩn xử lý.
Firmware probe nằm trong `01_source`; thư mục này không được nạp vào ESP32.

## Trạng thái và công cụ tương thích

Cập nhật **12/12/2026** — MAGIC **v0.9.0**, dùng với firmware **0.9.0** qua **ICD v1.4**. Extension hỗ trợ
đồng thời **Cortex-Debug** (`cortex-debug`) và **STM32CubeIDE for VS Code** (`stgdbtarget` /
`stlinkgdbtarget` / `jlinkgdbtarget`), nhận diện động theo `<memory-map>` + `monitor magic_info identity-v1`
(`target.identity` schema 1, **UID64 & UID96**, 6 kiểu mã hóa Flash signature và manifest backup v2
lưu đủ geometry cho target ngoài registry, vẫn tương thích ngược backup v1 cũ và ảnh trống `0xFF`).

[Kết quả trên PC](docs/VALIDATION_0_9_0.md) · [Kế hoạch](docs/ROADMAP.md)

Firmware và VSIX 0.9.0 đã được thử cùng nhau trên NUCLEO-C562RE qua ARM GDB
và module trong VSIX. Xem [báo cáo C562](../01_source/docs/C5_0_9_0_ACCEPTANCE.md).
Cần nghiệm thu F5 riêng trên từng adapter với bản hiện tại.

Driver Black Magic trên ESP32 và metadata của target quyết định khả năng nạp.
Chọn **Inspect target** để xem dung lượng, UID, chế độ metadata và trạng thái flash.
Có thể dùng Attach với target chỉ hỗ trợ debug.

OpenOCD/ST-LINK GDB Server/J-Link GDB Server không chạy trong phiên MAGIC. MAGIC
giữ debugger và dữ liệu project, còn backend giao tiếp chip là Black Magic Debug
trên ESP32. STM32CubeIDE desktop, Keil, IAR và PlatformIO chưa có tích hợp/kiểm thử
trực tiếp trong extension này.

## Phạm vi kết nối: localhost và Wi-Fi nội bộ

Trước mắt phát triển theo luồng **GDB → gateway localhost → ESP32 qua Wi-Fi nội bộ**.
Có hai kết nối TCP riêng:

| Đoạn kết nối | Địa chỉ |
|---|---|
| ARM GDB → MAGIC gateway, cùng PC | `127.0.0.1:<cổng tự cấp>`; extension tự cấu hình |
| MAGIC gateway → ESP32 | `<IP-probe>:2022`; người dùng chọn qua Configure Probe |

`magicProbe.host` là IP/DNS của **ESP32**, ví dụ IP AP `192.168.4.1` hoặc IP STA
lấy từ console `status`. Nên chọn **Scan LAN → Select** để lưu ID.
Extension xác nhận ID qua UDP 2023 trước mỗi kết nối TCP mới.
Nếu IP cũ trả lời sai ID hoặc không trả lời, extension quét LAN và cập nhật
địa chỉ theo ID. Không tìm thấy đúng ID sẽ dừng thao tác. Trên mạng chặn UDP,
**Configure Probe** chuyển sang IP thủ công, không xác minh ID hoặc tự tìm IP.
ID discovery dùng để chọn probe trên LAN tin cậy, không có xác thực mật mã.

Localhost chỉ áp dụng cho gateway trên PC; dữ liệu tới ESP32 vẫn đi qua Wi-Fi.
Gateway không cung cấp cổng chia sẻ cho PC khác; mỗi PC dùng MAGIC chạy gateway
riêng. Luồng qua STA/hotspot đã kiểm thử trên mạch thật. Remote qua Internet/VPN,
cloud relay, tự vượt NAT và cơ chế đăng nhập/chọn probe từ xa được để sau.

```mermaid
flowchart LR
    V["VS Code / F5"] --> D["Cortex-Debug hoặc ST Generic DAP"]
    D --> G["ARM GDB của project"]
    G <-->|"RSP / loopback"| L["MAGIC gateway trên PC"]
    L <-->|"RSP / Wi-Fi TCP 2022"| E["ESP32 / Black Magic Debug"]
    E <-->|"SWD"| T["STM32"]
```

Gateway khởi tạo Black Magic, scan và attach trước khi chuyển nguyên luồng RSP
cho GDB. Cách này giải quyết khác biệt giữa `target remote` của ST Generic và
trình tự `extended-remote → swd_scan → attach` của Black Magic, không tạo một DAP
hoặc bộ máy debug mới. Gateway chỉ nghe trên `127.0.0.1`, dùng cổng tự cấp phát.

## Luồng hoạt động khi nhấn F5

1. **Tạo profile MAGIC:** chọn cấu hình có sẵn bằng Use MAGIC Wi-Fi Probe in Project.
   Extension lưu thêm profile và tên được quản lý; cấu hình có dây vẫn giữ nguyên.
2. **Chuẩn bị phiên:** resolver đọc cấu hình theo folder, tạo gateway localhost.
   Debugger tiêu chuẩn thực hiện bước build và giải ELF/GDB từ project.
3. **GDB kết nối gateway:** gateway giữ quyền sử dụng endpoint probe. Phiên launch
   có nạp sẽ chạy bước chuẩn bị/nạp bên dưới; attach hoặc launch không load bỏ qua.
4. **Nạp có quản lý:** các ARM GDB batch job riêng kết nối trực tiếp tới ESP32,
   kiểm tra chip/UID và ELF, dump toàn flash, kiểm tra và lưu manifest backup trước
   lệnh load đầu tiên, rồi nạp snapshot ELF, compare-sections và đọc lại so byte.
   GDB của phiên debug chờ tại gateway trong thời gian này.
5. **Khởi tạo BMD:** sau khi các batch job đã đóng, gateway thiết lập extended-remote,
   clock/connect-under-reset, scan SWD và attach target. Launch được reset-halt
   trước khi bàn giao cho debugger.
6. **Debug tiêu chuẩn:** gateway relay nguyên luồng RSP. Cortex-Debug/ST và ARM GDB
   xử lý source, breakpoint, Watch, call stack và điều khiển chạy/step; ESP32/BMD
   thực hiện truy cập STM32 qua SWD. Native adapter không nạp ảnh lần thứ hai.
7. **Kết thúc:** Stop/disconnect đóng gateway và giải phóng endpoint. Khi lỗi/mất
   kết nối, Output ghi nguyên nhân và đường dẫn backup nếu đã tạo; bắt đầu phiên
   mới sau khi kiểm tra lại kết nối, không tự tiếp tục nạp lại.

## Cài đặt và dùng với project có sẵn

1. Giữ bộ công cụ debug đang dùng trong project. MAGIC không bắt buộc cài
   Cortex-Debug khi dùng bộ ST. Với ST cần **STM32Cube Debug Generic GDB Server**
   (`stmicroelectronics.stm32cube-ide-debug-generic-gdbserver`).
2. Cài `dist/magic-debugger-tool-0.9.0.vsix` qua **Extensions: Install from VSIX…**.
3. Mở workspace STM32 đã tin cậy, đã có cấu hình debug chuẩn trong `launch.json`.
   Đảm bảo cấu hình có dây và bước build hoạt động trước khi tích hợp MAGIC.
4. Cấp nguồn STM32, nối GND/SWDIO/SWCLK với ESP32 chạy firmware probe. PC nối Wi-Fi
   AP của ESP32 hoặc cùng mạng router.
5. Sidebar **MAGIC Probe → Configure Probe**: AP mặc định `192.168.4.1:2022`;
   dùng router thì lấy IP STA thực từ lệnh console `status` của probe.
6. Chọn **Use MAGIC Wi-Fi Probe in Project**, rồi chọn cấu hình debug của project.
   Extension thêm bản `<tên cũ> (MAGIC Wi-Fi)`. Bản có dây, comment JSONC và các
   cấu hình/compound khác được giữ lại.
7. Trong **Run and Debug**, chọn bản MAGIC rồi bấm **F5**. Build/ELF/symbol/GDB,
   thư mục làm việc và source mapping được kế thừa từ project.
8. Dùng thanh debug và các view tiêu chuẩn. Chọn cấu hình cũ để quay lại probe có dây.

Cấu hình Cortex-Debug vẫn có `type: "cortex-debug"`, đổi server thành `external`.
Cấu hình ST chuyển từ backend ST-LINK/J-Link sang **ST Generic**, `type: "stgdbtarget"`,
vẫn sử dụng phần debug của ST. Các trường riêng cho server/probe cũ được bỏ khỏi
bản MAGIC. Tùy chọn thiết bị, SVD, `preBuild`, `preLaunchTask` và biểu thức
`${command:...}`, `${workspaceFolder}`, `${env:...}` được giữ để debugger/VS Code giải.

Danh sách tên cấu hình được tích hợp lưu trong setting resource-scoped
`magicProbe.configurations`. Các cấu hình khác không bị resolver của MAGIC can thiệp.
Sau khi đổi tên bản MAGIC trong launch.json, cập nhật tên tương ứng trong setting này.
Trong workspace nhiều folder, endpoint và danh sách cấu hình được lấy theo folder
của phiên debug, không lấy từ folder đang mở ngẫu nhiên trong editor.

Nếu cấu hình cũ có startup/programming hook riêng cho probe, extension yêu cầu xem
lại hook trước khi tạo profile, thay vì tự chép hoặc tự xóa lệnh đó. Khi preLaunchTask
của project chứa cả bước tự nạp flash, tách phần build trước khi dùng MAGIC launch.

## Launch, attach và nạp flash

- **Attach without flashing** trên sidebar hoặc Dashboard dùng tạm profile MAGIC
  đã chọn, giữ đường dẫn symbol, bỏ tác vụ build và nạp của Launch, không sửa
  launch.json. Cần có ELF đã build khớp chương trình trên board.
- **F5** giữ request và các tác vụ của profile đã chọn. Attach không tự ghi flash.
- **Launch**: sau khi bước build của project hoàn tất và GDB kết nối gateway, MAGIC
  kiểm tra một ELF ARM, nhận dạng chip, backup toàn bộ flash, nạp một
  snapshot ELF bất biến, compare-sections và đọc lại so byte. Sau đó reset-halt và
  bàn giao cho debugger tiêu chuẩn. Native adapter được cấu hình để không nạp lại
  ảnh lần thứ hai và không khởi chạy thêm server của probe cũ.
- **Restart/Reset**: dùng gói Black Magic `vRun` và làm mới cache thanh ghi; không cần
  xung nRST vật lý cho thao tác reset thông thường. Chính sách tiếp tục/dừng theo
  trình tự của debugger. Connect-under-reset vẫn cần dây nRST thật.
- Cortex `loadFiles: []` hoặc ST `imagesAndSymbols: []` cho phép launch không tự nạp.

Nạp một ELF liên kết tại Flash base hoặc Flash base + `magicProbe.flashOffset`.
Offset khác 0 phải là bội số 1 KiB và nằm đúng đầu sector theo `blocksize`
của vùng Flash đang dùng. Thiếu geometry sẽ chặn nạp có offset. Ví dụ F411 với
sector đầu 16 KiB cho phép `0x4000` và từ chối `0x400`. Readback chỉ đối chiếu các
section đã nạp. BIN/HEX và nhiều load image chưa được hỗ trợ.

Backup và GDB job log nằm trong global storage của extension; đường dẫn backup
được ghi trong **Output → MAGIC Probe**. Nếu mất Wi-Fi/hủy trong lúc nạp, ứng dụng
có thể chưa hoàn chỉnh. Không tự thử nạp lại hoặc reconnect vào phiên cũ. Kiểm tra
Output, kết nối lại rồi bắt đầu phiên mới. Không chạy build khác đồng thời trong lúc nạp.

F5 launch thực hiện nạp theo ý nghĩa cấu hình launch, không hỏi lại mỗi lần. Cần
chọn cấu hình attach khi chỉ muốn quan sát chương trình đang chạy. Lệnh
**Standalone STM32 Flash and Verify** trong Tools vẫn có bước xác nhận như v0.1.
`magicProbe.elfPath`/`gdbPath` phục vụ các công cụ độc lập này; F5 lấy từ project.

## Live Watch và Plotter

Thêm biến khi debugger đang dừng hoặc nhập địa chỉ RAM, rồi chọn **Start Live Watch**.
Kênh này dùng cổng Live Watch riêng (mặc định TCP 2024) và có thể chạy cùng GDB.
Khi mất kênh đang chạy, phiên đã gắn ID thử kết nối lại tối đa ba lần sau
0,5 / 1 / 2 giây. Stop hủy chờ. Phiên debug và thao tác ghi flash không tự chạy lại.
Plotter giữ tối đa 1.200 mẫu, tính min/avg/max trong cửa sổ 10/30/60 giây.
CSV xuất phần dữ liệu còn trong bộ đệm. Kiểm tra lại địa chỉ biến sau khi đổi ELF.

## Backup và Restore

Chọn **Create backup** để sao lưu toàn bộ vùng flash chính được xác nhận.
Giữ `backup.bin` và `backup.json` cùng nhau. Sidebar hiển thị 15 bản gần nhất.
**Browse backups → Verify backup offline** kiểm tra manifest, kích thước và
SHA-256 trên đĩa. Bước này không kiểm tra board.

Restore đối chiếu lại chip, UID nếu có, địa chỉ và dung lượng trước khi xác nhận.
Với target generic thiếu UID, driver/CPUID và geometry không phân biệt được
hai board giống nhau. Restore ghi toàn bộ vùng sao lưu, **bao gồm bootloader**,
kể cả ảnh trống hoặc không bootable. Extension lưu bản dự phòng trước khi ghi.
Khi có lỗi, kiểm tra đường dẫn **Recovery backup** trong Output.

## Sở hữu probe và tính năng chưa hỗ trợ

Mỗi cửa sổ chạy một phiên MAGIC; một endpoint chỉ có một chủ sở hữu. Khóa dùng tài nguyên do hệ điều hành sở
hữu, áp dụng giữa các cửa sổ MAGIC trên cùng máy và tự giải phóng nếu host chết.
Scan/flash độc lập bị chặn khi debugger đang dùng probe. Stop chỉ tác động phiên
MAGIC tương ứng. Khóa không quản lý ứng dụng khác hoặc PC khác; các tên DNS/IP
khác nhau trỏ đến cùng probe cũng cần được người dùng thống nhất.

Live Watch riêng của debugger dùng GDB phụ, SWO, RTT, RTOS proxy và chained/multi-core sessions chưa hỗ
trợ. Chúng bị tắt riêng trong profile MAGIC và được thông báo khi tạo profile;
Variables/Watch thông thường vẫn dùng được. Không tự bật lại các tính năng này
trong profile MAGIC. Khi tự sửa startup hook sang lệnh của probe khác, phiên F5
bị từ chối với thông báo cụ thể.

## Phát triển và kiểm thử

Node.js 22 trở lên cho tooling đóng gói. Runtime là JavaScript CommonJS; chỉ có
`jsonc-parser` làm npm dependency runtime để chỉnh launch.json giữ comment.

```powershell
cd D:\esp32_debug\04_extension_for_vscode
npm.cmd ci --ignore-scripts
npm.cmd run check
npm.cmd test
.\tools\open-dev.ps1 -InstallDependency -Backend both
npm.cmd run package
```

Launcher dùng profile **MAGIC Probe Extension Dev**, tách khỏi profile firmware.
`-Backend cortex`, `st`, `both` chọn dependency phục vụ phát triển; MAGIC không
cài thêm debugger vào project tự động. Trong workspace phát triển nhấn F5 để mở
Extension Development Host.

Kiểm tra mạch thật chỉ đọc:

Dùng địa chỉ của probe và ELF đúng với chương trình đang chạy trên target.

```powershell
$probeIp = Read-Host 'IP probe'
$elf = Read-Host 'Đường dẫn ELF'
npm.cmd run smoke -- $probeIp
node tools/gateway-smoke.js $probeIp $elf
.\tools\test-host.ps1 -Backend st -TrustedTestWorkspace -ProbeHost $probeIp -ElfPath $elf
```

Runner dùng VS Code đã cài, dependency đã cài và user-data/extensions tách riêng
cho `cortex`, `st`, `both`. `-TrustedTestWorkspace` chỉ áp dụng cho tiến trình test
với cache workspace cố định. Chạy từng backend để kiểm tra không phụ thuộc bộ kia.
Thêm `-Packaged` để cài VSIX cục bộ vào profile test và chạy trên extension đã đóng
gói, thay vì nạp source trong Extension Development Host.
Thêm `-FlashLaunch` chỉ khi muốn **ghi lại ELF mẫu lên F103** để kiểm thử F5 launch;
backup vẫn được tạo trước khi ghi. Đây không phải tùy chọn cần dùng để debug thường ngày.

Host suite kiểm tra cấu hình có dây được giữ, biến đường dẫn được giải, build chạy
một lần, breakpoint/source/Watch, step, native reset và giải phóng gateway. Với
launch test, file ELF cũ được thay bằng dữ liệu không hợp lệ trước build để xác
nhận luồng nạp thực sự dùng kết quả build mới. Unit tests bao gồm JSONC, hook không
tương thích, giới hạn ELF/flash, RSP bootstrap, hủy giữa startup và khóa liên tiến trình.

Tùy chọn `-RealProject` cần project mẫu `05_stm32/stm32f103_magic_cmake`
từ [checkpoint](https://github.com/nguyentriet0810/esp32-stm32-debug/tree/5ac13e4/05_stm32).
Giữ gói VSIX đã nghiệm thu trước khi đóng gói lại cùng phiên bản. Bộ hồi quy
firmware đối chiếu SHA-256 của gói gốc. `npm run clean` chỉ dọn hai thư mục
smoke và gateway-smoke, giữ nguyên dist và recovery.

## Mã nguồn

Xem thêm [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/FIRMWARE_ICD.md](docs/FIRMWARE_ICD.md), [docs/DISCOVERY_PROTOCOL.md](docs/DISCOVERY_PROTOCOL.md) và [CHANGELOG.md](CHANGELOG.md).

| File / Thư mục | Vai trò |
|---|---|
| `src/extension.js`, `src/controller.js` | Entry point VS Code, điều phối vòng đời, provider F5, theo dõi phiên |
| `src/ui/probe-controls.js`, `src/ui/live-watch-view.js`, `src/ui/live-plotter.js`, `src/ui/dashboard-view.js` | Sidebar `Probe & Target`, View `Live Watch`, Webview **Live Plotter** và **Dashboard** |
| `src/debug/project-debug.js`, `src/debug/launch-file.js` | Kế thừa cấu hình Cortex-Debug/ST và chèn JSONC vào `launch.json` |
| `src/probe/discovery.js`, `src/probe/transport.js`, `src/probe/memory-map.js`, `src/probe/target-info.js`, `src/probe/live-watch.js` | Quét UDP LAN (ICD v1.4), Transport + phục hồi DHCP, parse `<memory-map>` XML & `monitor magic_info` (đối chiếu signature + UID chuẩn), Live Watch client |
| `src/probe/gateway.js`, `src/probe/rsp.js` | Bootstrap BMD, chẩn đoán Check/Scan nhanh đo latency rồi relay RSP cho native GDB |
| `src/probe/probe-lock.js` | Khóa sở hữu theo `probeId`/endpoint giữa các process/cửa sổ MAGIC |
| `src/probe/probe-service.js`, `src/probe/workflows.js`, `src/probe/gdb.js` | Chạy ARM GDB batch, chẩn đoán và nạp đa dòng STM32 có backup/readback |
| `src/core/targets.js`, `src/core/backup.js`, `src/core/backup-store.js`, `src/core/config.js`, `src/core/elf.js`, `src/core/plotter-data.js`, `src/core/diagnostics.js` | Bảng chip STM32 (F103/F4/G0/G4), manifest UID/SHA-256, quản lý backup, validate ELF/bootloader offset, dữ liệu Plotter/CSV và báo cáo chẩn đoán |
| `test/`, `tools/` | Unit/Host tests, giả lập `mock-probe.js`, nghiệm thu `compliance-check.js`, đóng gói VSIX |

Tài liệu giao thức/tích hợp:
[Cortex-Debug attributes](https://github.com/Marus/cortex-debug/blob/v1.12.1/debug_attributes.md),
[ST Generic GDB Server](https://marketplace.visualstudio.com/items?itemName=stmicroelectronics.stm32cube-ide-debug-generic-gdbserver),
[VS Code Debugger API](https://code.visualstudio.com/api/extension-guides/debugger-extension).

Giấy phép GPL-3.0-or-later, xem `LICENSE`. `jsonc-parser` giữ giấy phép MIT kèm theo.
