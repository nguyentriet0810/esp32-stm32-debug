# BB-02 · Nghiệm thu tương thích LAN và trả kết quả cho nhóm extension

**Ngày lập 12/12/2026 · VSIX 0.9.0 · Firmware đối chứng 0.8.5 · ICD v1.4**

[Bàn giao kỹ thuật BB-01](PROBE_HANDOFF_0_9_0.md) · [Hợp đồng giao tiếp](FIRMWARE_ICD.md) · [Bằng chứng đã có](VALIDATION_0_9_0.md)

**Trạng thái hiện tại** — Offline đạt 14/14 nhóm. Tất cả các ca trên mạch với VSIX 0.9.0 đang **CHỜ**. Sao chép phiếu cho từng tổ hợp firmware, board và adapter. Điền kết quả thực tế kèm đường dẫn log. Dùng ĐẠT, LỖI, CHỜ hoặc KAD (không áp dụng, ghi lý do). Không tính ca bỏ qua là đạt.

## 1. Nhận diện lần chạy

| Trường | Bên nhận điền |
|---|---|
| Mã lượt, ngày giờ và múi giờ, người thực hiện | … |
| Firmware, commit hoặc hash nguồn, cấu hình, SHA-256 BIN và ELF | … |
| SHA-256 VSIX, phiên bản extension đang chạy và profile VS Code | … |
| Hệ điều hành, VS Code, Cortex-Debug hoặc ST Generic GDB Server, GDB, CMake | … |
| Probe A/B, ID đối chiếu độc lập, mode, IP trước/sau DHCP, UDP, hai cổng TCP, RSSI | … |
| Board, DEV_ID, CPUID, UID đã che bớt, dung lượng, SWD Hz, NRST | … |
| Project, preset, ELF và SHA-256, flash base, offset, địa chỉ biến RAM thử | … |
| Nơi lưu nội bộ bản sao gốc, manifest, SHA-256 toàn vùng và vùng bootloader | … |

## 2. Tái lập offline trước khi nối mạch

Cần checkout `01_source` đầy đủ với Python, MinGW GCC, Node.js và dữ liệu build phục vụ kiểm kê. Chạy PowerShell từ `01_source`. Nếu nhận ZIP riêng, đổi `$vsix` sang file vừa giải nén. Dùng thư mục kết quả mới cho mỗi lượt. Các test con dùng chung cache nên chạy tuần tự giữa các phiên bản.

```powershell
$vsix = (Resolve-Path '..\04_extension_for_vscode\dist\magic-debugger-tool-0.9.0.vsix').Path
$sha = '0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239'
if ((Get-FileHash -LiteralPath $vsix -Algorithm SHA256).Hash -ne $sha) { throw 'Sai VSIX' }
$py = '.\.tooling\python-env\Scripts\python.exe'
$out = '.cache/handoff-0.9.0/run-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
& $py .\tools\run_regression.py --cc C:/MinGW/bin/gcc.exe --vsix $vsix --extension-version 0.9.0 --output $out
if ($LASTEXITCODE -ne 0) { throw 'Kiem tra log trong thu muc ket qua' }
$r = Get-Content -Raw -LiteralPath (Join-Path $out 'host-gate.json') | ConvertFrom-Json
if (!$r.passed -or $r.hardware_executed -or $r.extension.sha256 -ne $sha -or $r.extension.version -ne '0.9.0') { throw 'Bao cao khong khop' }
$env:MAGIC_EXTENSION_ROOT = $r.extension.extracted
$env:MAGIC_EXTENSION_VERSION = '0.9.0'
$env:MAGIC_FIRMWARE_VERSION = '0.8.5'
```

Giá trị cuối dành cho binary đối chứng. Lệnh trên không build lại ESP32. Nếu mã firmware thay đổi, nhóm probe chạy thêm `--build` trong môi trường ESP-IDF của dự án, lưu kết quả riêng và ghi hash mới. Các biến môi trường trên chỉ áp dụng trong phiên PowerShell này. Kiểm tra các chỗ ghim phiên bản/ID ở BB-01 trước khi dùng script HIL.

## 3. Kiểm tra khi có probe thật

Dùng board thử nghiệm có thể dừng CPU. Đóng các phiên GDB khác trước ca C1. Lấy ID từ nhãn hoặc bản ghi đã đối chiếu độc lập. Thay IP và ID ví dụ bên dưới. Lệnh Discovery mở và đóng một kết nối GDB để quan sát `busy`. Công cụ compliance có thể làm target halt khi attach. Không chạy khi thiết bị đang điều khiển tải thực.

```powershell
# Từ 01_source sau bước 2
$ip = '192.0.2.10'
$id = 'magic-001122334455'
& $py .\tools\test_discovery.py $ip --port 2023 --expect-id $id --expect-version $env:MAGIC_FIRMWARE_VERSION
if ($LASTEXITCODE -ne 0) { throw 'Kiem tra Discovery va dung neu sai ID' }
# $kit la thu muc giai nen goi ban giao, chua tools\compliance-check.js
$kit = Read-Host 'Duong dan thu muc ban giao'
$cli = Join-Path $env:MAGIC_EXTENSION_ROOT 'tools'
New-Item -ItemType Directory -Force -Path $cli | Out-Null
Copy-Item -LiteralPath (Join-Path $kit 'tools\compliance-check.js') -Destination $cli
node (Join-Path $cli 'compliance-check.js') $ip 2022 2023
if ($LASTEXITCODE -ne 0) { throw 'Xem ket qua tung kenh' }
```

CLI bổ sung vào bản **giải nén kiểm thử** vì VSIX không chứa `tools/`. Có thể thay đoạn từ `$kit` bằng `npm.cmd run compliance -- $ip 2022 2023` tại `04_extension_for_vscode` nếu đang kiểm tra source. Ghi rõ client đã dùng. Xem cả WARN/SKIP. Nếu Discovery báo bận, đợi chủ hợp lệ kết thúc rồi chạy lại. Không dùng CLI để xác nhận tự tìm lại theo ID. Chức năng này cần thử qua extension đã cài VSIX trên profile VS Code riêng, chọn **Scan LAN** và lưu probe A trước khi đổi IP.

## 4. Ma trận nghiệm thu

| Mã | Thao tác | Điều kiện đạt và bằng chứng cần lưu | Kết quả / log |
|---|---|---|---|
| C1 | Chạy hai công cụ trên. Ghi UDP, version, scan, inspect, ping và đọc RAM. | ID và phiên bản đúng, XML và metadata đủ, không có FAIL. Giải trình từng WARN/SKIP. CLI đọc `0x20000000` có thể chấp nhận `null`, phải xác nhận mẫu hợp lệ tại RAM thật ở W1. | CHỜ |
| L1 | Chọn A, khởi động lại A, chuyển IP A bằng DHCP. Để B chiếm IP cũ và mở TCP. Thử Inspect và Live Watch. | ID A giữ nguyên. Hai kênh đi đúng IP và cổng mới của A. B không nhận TCP từ thao tác. Lưu log UDP/TCP cả hai phía. | CHỜ |
| L2 | Tắt A, giữ B ở IP cũ. Thử lại khi chặn UDP nhưng TCP vẫn mở. | Với ID A đã lưu, cả hai trường hợp đều dừng trước TCP. Không tự xóa ID hoặc hạ xuống IP thủ công. | CHỜ |
| L3 | Giữ GDB ở cửa sổ 1, thử cửa sổ 2 cùng máy và máy khác. Thử cả client TCP trực tiếp. | Một chủ GDB, bên đến sau bị chặn. Chủ đầu tiếp tục step. UDP vẫn trả `busy=true`. | CHỜ |
| L4 | Thử detach, Stop, hủy lúc chờ GDB, đóng cửa sổ và ngắt mạng khi chỉ debug. Sau mỗi ca thử mở phiên mới. | Không kẹt khóa sau cleanup. Ghi thời gian trả idle và kết quả lần nối kế. Không tự khởi chạy lại GDB hoặc phát lại ghi. | CHỜ |
| M1 | So sánh XML, `magic_info` và `magic_info identity-v1` khi đã attach với raw ID/UID/size. Đổi target giữa hai phiên đã đóng. | Metadata theo chip mới. F103C8 có signature 64 KiB thì vùng dùng tối đa 64 KiB, kể cả map 128 KiB. UID64 chỉ hai word. | CHỜ |
| M2 | Dùng bộ mô phỏng hoặc fixture để gây signature F1 bằng 0, `0xffff`, vượt map, UID sai, mất newline hoặc sai schema. | Không có erase/load. Lỗi metadata đã thương lượng không được kích hoạt legacy. Kiểm tra riêng encoding `words-minus-one` có low 16 bit `0xffff` hợp lệ. | CHỜ |
| M3 | Kiểm tra profile cần metadata với client cũ, driver chưa biết hoặc MP15 nếu có. | Có lý do chặn ghi đúng từng profile. MP15 cho nhận diện, `no_internal_flash`. Ghi rõ dữ liệu mô phỏng hay silicon. | CHỜ |
| W1 | Chọn biến đếm SRAM đã biết qua ELF. Đọc khi đứng riêng và khi GDB đang chạy, đối chiếu mẫu, thử vùng ngoài map và lúc SWD bận. | Đúng thứ tự và byte, counter tăng, không halt ngoài dự kiến. Lỗi từng vùng trả `null`, bận trả `SWD_BUSY` rồi hồi phục. | CHỜ |
| W2 | Chạy Live Watch, làm rớt socket, đổi IP hoặc cổng live, cho dịch vụ hoạt động lại trong các lần thử. Theo dõi Dashboard, Plotter, CSV. | Xác minh lại ID, ping rồi đọc đúng cổng live mới. Mất mẫu có thể nhận biết, không hiển thị dữ liệu cũ như mẫu mới. Ghi thời điểm rớt, thử lại và mẫu tốt đầu tiên. | CHỜ |
| W3 | Duy trì mất kết nối đến hết lượt, thử lại và bấm Stop trong thời gian chờ. | Tối đa ba lần chờ 0,5 / 1 / 2 giây cộng thời gian xác minh và kết nối. Stop hủy thử lại. Phiên IP thủ công không tự tìm lại. | CHỜ |
| D1 | Attach với ELF có sẵn, tắt connect-under-reset. Đặt breakpoint, step, continue, Restart, Disconnect. | Trước Restart không có startup reset do MAGIC, không build/nạp. Flash giữ nguyên. Restart và phiên kế tiếp thành công. Lưu log adapter và hash. | CHỜ |
| D2 | F5 Launch có nạp, lần lượt Debug và Release. Thử Cortex-only và ST-only, sau đó cả hai. | Mỗi lần đúng một build và một lượt nạp, đúng ELF, GDB và symbol. Breakpoint, step, Restart và Stop hoạt động. Không sửa cấu hình có dây. | CHỜ |
| FL1 | F411 sector đầu 16 KiB. Thử ảnh khớp offset `0x400` và fixture thiếu `blocksize` với offset khác 0. | Cả hai bị chặn trước erase/load. Lưu lý do, XML và hash bootloader. | CHỜ |
| FL2 | F411 có bootloader thử, ELF link từ `0x08004000` và `magicProbe.flashOffset=0x4000`. Nạp và đọc lại vùng trước ứng dụng. | Đúng ranh giới sector. Hash `[0x08000000,0x08004000)` giữ nguyên, dữ liệu ứng dụng khớp ELF. | CHỜ |
| FL3 | Backup, mở lại manifest v2, thử sai UID hoặc SHA trên bản sao kiểm thử rồi restore đúng board. | Sai UID/hash dừng trước ghi. Bản gốc phục hồi đủ toàn vùng, so byte và SHA-256 khớp, ghi trạng thái cuối. | CHỜ |

**Trước D2 và các ca có thể ghi**, xác nhận đúng probe và UID, cất riêng bản gốc đã đối chiếu và đường phục hồi. Dùng fixture cho ca lỗi có nguy cơ ghi nhầm. Restore toàn vùng có thể ghi đè bootloader. Không dùng restore làm phép kiểm giữ bootloader của FL2. Nếu mất kết nối khi đang ghi, dừng lượt, kiểm tra lại ID, UID và trạng thái Flash trước quyết định phục hồi. Không tự thử lại thao tác ghi.

## 5. Phạm vi báo cáo và quyết định

Ưu tiên đối chiếu lại F1 `0x410`, F411 `0x431`, H503 `0x474` và C562 `0x44e` khi có board. Với F411 lưu riêng lần mở đầu TCP 2024, kể cả khi thử lại đạt. Ghi rõ kết quả từng cấu hình Cortex-only, ST-only và cả hai. Mở rộng CubeMX/HAL/FreeRTOS nếu có project tương ứng. Đề xuất thử bền 100 chu kỳ kết nối/ngắt và 8–24 giờ Live Watch cùng GDB, ghi số lỗi và độ trễ. Đây là mục tiêu bổ sung, chưa có số đo với 0.9.0.

Chỉ kết luận đạt cho tổ hợp và chức năng đã kiểm. Nếu sai probe, tranh quyền, ghi khi metadata sai, đổi bootloader ngoài ý muốn hoặc phục hồi không khớp, dừng thử ghi và giữ lại bằng chứng. Khi cần quay lại bản đối chứng, dùng đúng gói đã xác minh của từng phía, chọn lại probe và kiểm tra lại trước khi ghi. Phục hồi firmware ESP32 và phục hồi nội dung STM32 là hai thao tác riêng.

- **Tổng hợp** — Đạt … / Lỗi … / Chờ … / KAD …, phạm vi được xác nhận …
- **Sự cố** — Mã ca …, cách tái hiện …, mong đợi …, thực tế …, lần đầu / thử lại …, bên xử lý …
- **Tệp gửi lại** — Hash, báo cáo offline, log có mốc giờ, kết quả so byte và SHA trước/sau, trạng thái khôi phục … Che ID/UID và đường dẫn riêng khi cần. Không đính kèm nội dung Flash, mật khẩu Wi-Fi hoặc mã nguồn khách hàng.
- **Kết luận** — ☐ Đạt trong phạm vi ghi trên  ☐ Cần sửa và thử lại  ☐ Chưa đủ bằng chứng
- **Xác nhận** — Người thử phía probe … / ngày … · Người đối chiếu phía extension … / ngày …
