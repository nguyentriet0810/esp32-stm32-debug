# Kiểm thử theo cơ chế của probe

> **Tích hợp 0.9.0 ngày 12/12/2026.** [BB-01](../../04_extension_for_vscode/docs/PROBE_HANDOFF_0_9_0.md)
> và [BB-02](../../04_extension_for_vscode/docs/PROBE_ACCEPTANCE_0_9_0.md) mô tả lúc bàn giao.
> [14 nhóm offline](../../04_extension_for_vscode/docs/VALIDATION_0_9_0.md) khi đó dùng mã 0.8.5.
> Bộ thử hiện mặc định chọn firmware và VSIX 0.9.0. Các báo cáo cũ giữ nguyên cặp phiên bản đã thử.

Lệnh hồi quy không cần chip thật, mặc định không truy cập phần cứng hoặc mạng:

```powershell
# Từ 01_source; thêm --build để build ESP-IDF sau khi host tests đạt.
.\.tooling\python-env\Scripts\python.exe .\tools\run_regression.py --cc C:/MinGW/bin/gcc.exe --build
```

Gate kiểm tra **VSIX 0.9.0** theo SHA-256
`0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239`,
xác minh package/version và giải nén vào `.cache/extension-0.9.0/`.
Parser/guard/backup chạy từ gói này, không phụ thuộc source folder 04 đang được chỉnh.
Có thể truyền `--vsix <path> --extension-version <version>` để tái lập gói cũ.

Output mặc định nằm trong `.cache/system-regression/`. Dùng `--output <dir>`
bên trong `01_source` để giữ riêng báo cáo của mỗi lần phát hành.
`host-gate.json` ghi kết quả,
log, lệnh chạy, phiên bản/hash VSIX và hash mã production. Gate thất bại nếu một
bài thất bại, timeout, không build được, hoặc catalog/source/ELF không còn khớp.

## Attach khi bảng vector đã bị xóa

Gate `blank-attach` dùng CMake để sinh lại mã Cortex-M từ backend đã ghim.
`tools/test_blank_attach_host.py` biên dịch chính hàm `cortexm_halt_poll`
với mô hình thanh ghi ở `tests/blank_attach_test.c`. Thử cả hai địa chỉ
bảng vector lúc khởi động, lỗi đọc từng bước, vector chỉ bị xóa một phần,
VTOR chuyển sang RAM, CPU đang chạy, lỗi khi đã attach và các lõi khác.
Đường xử lý riêng chỉ được chạy sau khi CPU đã dừng. Đọc lỗi phải chặn attach.

Khi có board, xác minh lại bằng GDB và VSIX sau khi sao lưu ứng dụng.
Thử một lệnh attach mỗi phiên, không thêm `maintenance packet vAttach;1`.
Kiểm tra thanh ghi, UID, map, ảnh trắng và đối chiếu độc lập sau Restore.
Xem [lượt thử WB35/55](WB_0_9_0_ACCEPTANCE.md).

## Kiểm thử Wi-Fi

Chạy từ `01_source` với GCC và Node.js có sẵn trong PATH.

```powershell
.\.tooling\python-env\Scripts\python.exe tools/test_wifi_form_host.py
node tests/wifi_portal_test.cjs
```

Bài C biên dịch mã xử lý mạng với driver mô phỏng, bao gồm kết nối đang dở,
router đã liên kết nhưng chưa có IP, mất router giữa lần quét và driver bận
liên tục. Bài giao diện kiểm tra nút mắt không gửi form, tự ẩn mật khẩu khi
gửi hoặc ẩn trang, giữ nội dung khi gửi lỗi và xóa sau khi gửi thành công.

Trên mạch, khi GDB và Live Watch đã nhả phiên, gõ `scan` một lần trên
console. Chờ `net` báo `busy=NO scan=2` và `scan_result=ESP_OK`. Kiểm tra
`status` và Discovery UDP sau khi probe trở lại STA. Lặp lại ngay khi
console khởi động, trước khi STA có IP. Lệnh quét thứ hai gửi trong lúc
bận sẽ bị từ chối. Không cần đổi SSID hoặc ghi lại mật khẩu cho các bước này.

Ngày 17/12/2026, bản ứng dụng 0.9.0 có SHA-256
`cf9a5d18bb5167526e3dae9fbfe6ccd51fc09bdbb6b8abc1fb788ebc323ff96b`
đã quét thành công ba lần khi đã kết nối và hai lần khi khởi động. Sau
lần khởi động đầu, STA nhận IP muộn hơn thời gian chờ 24 giây của script.
Lần sau tìm thấy 4 mạng và xác nhận UDP sau khoảng 11 giây. Chưa tái hiện
trên chính router yếu ban đầu. Log nằm cục bộ trong `.cache/wifi-portal-20261217/`.

## Thử trên C562 với VSIX đã giải nén

[Nghiệm thu 0.9.0](C5_0_9_0_ACCEPTANCE.md) ghi kết quả thực tế và phạm vi đã thử.

Chạy từ `01_source`. Chọn ID của ESP32-S3 từ MAC eFuse đã biết.
Đối chiếu địa chỉ bằng serial và UDP. Các bài raw TCP dùng địa chỉ hiện tại và
cổng chuẩn. Nếu đổi IP, lấy lại địa chỉ trước khi chạy. Đặt thư mục đầu ra mới
cho từng lượt để giữ bản gốc và lịch sử. Không nối nRST.

```powershell
$env:MAGIC_EXTENSION_ROOT = "$PWD\.cache\extension-0.9.0\extension"
$env:MAGIC_EXTENSION_VERSION = '0.9.0'
$env:MAGIC_FIRMWARE_VERSION = '0.9.0'
$env:MAGIC_PROBE_ID = 'magic-aca7042e2164' # thay bằng ID probe đang thử
$trial = ".cache/c562-$(Get-Date -Format yyyyMMdd-HHmmss)"
.\.tooling\python-env\Scripts\python.exe tools/wait_probe_ready.py --serial COM9 --expect-id $env:MAGIC_PROBE_ID --expect-version $env:MAGIC_FIRMWARE_VERSION --report "$trial/ready.json"
if ($LASTEXITCODE) { throw 'Probe chưa sẵn sàng' }
$probeIp = (Get-Content -Raw "$trial/ready.json" | ConvertFrom-Json).host
node tools/test_extension_h503.cjs $probeIp --family c5 --backup-only --output "$trial/preflight"
if ($LASTEXITCODE) { throw 'Backup chưa được xác minh' }
$saved = Get-Content -Raw "$trial/preflight/state.json" | ConvertFrom-Json
$saved.target.uid
$saved.originalSha256
```

Đối chiếu UID với board dự định thử. Lệnh sau ghi ảnh thử đủ hai bank,
khôi phục trong `finally` và đọc lại toàn bộ để so từng byte. Khi mất nguồn
hoặc tiến trình bị dừng, kiểm tra trạng thái và giữ bản gốc trước khi phục hồi.

```powershell
node tools/test_extension_h503.cjs $probeIp --family c5 --expect-uid $saved.target.uid --backup-manifest $saved.originalManifest --output "$trial/acceptance"
if ($LASTEXITCODE) { throw 'Xem trạng thái và kết quả khôi phục trong state.json' }
node tools/test_extension_lan.cjs $probeIp "$trial/lan.json"
```

## Thử trên G03/4 trắng 32 KiB

[Bài thử G0](G0_0_9_0_ACCEPTANCE.md) chỉ dành cho DEV_ID `0x466` có chữ ký
32 KiB và Flash chính trống. Dùng cùng các biến môi trường, bước kiểm tra
COM9/UDP và cách lấy `$probeIp` như trên, đổi `$trial` sang thư mục mới cho G0.
Không chạy các lệnh `--family c5`. Cần GCC, objcopy và GDB ARM cùng thư mục.

Tạo backup bằng extension 0.9.0, giữ `backup.json` cạnh `backup.bin`. Đối chiếu
UID với board cần thử trước khi chạy. Script kiểm tra bản sao và đọc lại
Flash trước khi nạp. Nếu một trong hai ảnh có dữ liệu, script dừng.

```powershell
$manifest = Read-Host 'Đường dẫn backup.json của G03/4'
$uid = Read-Host 'UID đã đối chiếu, 24 chữ số hex viết thường'
node tools/test_extension_g0.cjs $probeIp $uid $manifest "$trial/acceptance" --test-blank
if ($LASTEXITCODE) { throw 'Kiểm tra phase, testError, error và blankVerified trong state.json' }
```

Sau khi nạp, script thử debug và Live Watch rồi xóa 16 trang trong `finally`.
Nếu nạp lỗi trước khi đối chiếu xong, script đọc lại chip. Script chỉ tự xóa
ảnh dở dang khi UID khớp và mỗi byte đều là `FF` hoặc khớp ảnh thử ở cùng
địa chỉ. Nếu đã trắng thì bỏ qua lệnh xóa và vẫn báo bài nạp thất bại.
Nếu dây tuột, mất điện hoặc tiến trình bị dừng, việc xóa có thể chưa xong.
Chỉ xác nhận chip trắng khi đã đọc lại toàn bộ và `blankVerified` là `true`.

## Phục hồi và đối chiếu

Giữ `backup.json` cạnh ảnh Flash tương ứng. Script thử phục hồi F401
`tools/test_extension_restore.cjs` cần `--backup-manifest <đường-dẫn-backup.json>`.
Đây là bài ghi Flash cho fixture F401 trống. Chỉ dùng với đúng board và ảnh gốc.

Các kịch bản cũ cho F1, F4 và H503 nằm trong
[quy trình tại checkpoint](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/01_source/docs/REGRESSION.md).
Kiểm tra lại phiên bản, UID và thư mục đầu ra trước mỗi lượt.
