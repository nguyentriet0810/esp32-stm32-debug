# Bộ bàn giao cho nhóm probe · MAGIC 0.9.0

**12/12/2026 · LAN · Firmware đối chứng 0.8.5**
Hồi quy trên máy phát triển đạt 14/14 nhóm. Thử trên mạch với VSIX này còn chờ.

1. Đọc [BB-01 · Yêu cầu tích hợp và các chỗ cần chỉnh trong bộ test](PROBE_HANDOFF_0_9_0.md).
2. Đối chiếu [ICD v1.4](FIRMWARE_ICD.md) và [UDP Discovery v1](DISCOVERY_PROTOCOL.md).
3. Xem [kết quả đã kiểm tra](VALIDATION_0_9_0.md). Trong ZIP, `evidence/` chứa báo cáo rút gọn, 14 log và kết quả UID của VSIX.
4. Dùng [BB-02 · Lệnh chạy và phiếu nghiệm thu](PROBE_ACCEPTANCE_0_9_0.md) cùng checkout `01_source` để thử firmware và trả kết quả.

## Kiểm tra nhanh khi chỉ có ZIP

Giải nén `magic-probe-handoff-0.9.0.zip`. Mở PowerShell ngay tại thư mục có `SHA256SUMS.txt`.
Đoạn dưới xác minh các tệp, giải nén bản sao client vào thư mục tạm mới và chạy probe giả lập trên loopback. Chỉ cần Node.js (đã thử 24.12.0) và PowerShell. Không cài VSIX vào profile cá nhân, không mở kết nối tới mạch.

```powershell
Get-Content -LiteralPath '.\SHA256SUMS.txt' | ForEach-Object {
    $hash, $name = $_ -split '  ', 2
    if ((Get-FileHash -LiteralPath $name -Algorithm SHA256 -ErrorAction Stop).Hash -ne $hash) { throw $name }
}
$vsix = (Resolve-Path '.\magic-debugger-tool-0.9.0.vsix').Path
if ((Get-FileHash -LiteralPath $vsix).Hash -ne '0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239') { throw 'Sai VSIX' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$work = Join-Path $env:TEMP ('magic-090-' + [guid]::NewGuid())
[System.IO.Compression.ZipFile]::ExtractToDirectory($vsix, $work)
$client = Join-Path $work 'extension'
Copy-Item -LiteralPath '.\tools' -Destination $client -Recurse
Write-Host "Client path = $client"
Push-Location $client
try {
    node .\tools\mock-probe.js --host 127.0.0.1 --chip f103c8-128map --port 22022 --discovery-port 22023 --live-port 22024
} finally {
    Pop-Location
}
```

Giữ cửa sổ này mở. Mở PowerShell thứ hai tại cùng thư mục bàn giao. Dán nguyên đường dẫn sau `Client path =` của cửa sổ đầu khi được hỏi.

```powershell
$client = Read-Host 'Client path'
Set-Location -LiteralPath $client
node .\tools\compliance-check.js 127.0.0.1 22022 22023
```

Kỳ vọng năm dòng PASS cho Discovery, version, scan, inspect và Live Watch. Inspect báo 64 KiB dùng được trên map 128 KiB. Dừng mock bằng Ctrl+C sau thử. Phiên bản có hậu tố `-mock` là dữ liệu mô phỏng. Các cổng 22022–22024 chỉ dùng cho ví dụ loopback.
