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

## Phục hồi và đối chiếu

Giữ `backup.json` cạnh ảnh Flash tương ứng. Script thử phục hồi F401
`tools/test_extension_restore.cjs` cần `--backup-manifest <đường-dẫn-backup.json>`.
Đây là bài ghi Flash cho fixture F401 trống. Chỉ dùng với đúng board và ảnh gốc.

Các kịch bản cũ cho F1, F4 và H503 nằm trong
[quy trình tại checkpoint](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4/01_source/docs/REGRESSION.md).
Kiểm tra lại phiên bản, UID và thư mục đầu ra trước mỗi lượt.
