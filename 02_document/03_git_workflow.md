# Quy trình Git

## Repository

- URL: https://github.com/nguyentriet0810/esp32-stm32-debug
- Quyền truy cập: public.
- Nhánh chính: `main`.
- Cây làm việc hiện gồm `01_source`, `02_document`, `03_pcb` và `04_extension_for_vscode`.

## Mốc trước khi dọn

[Commit 5ac13e4](https://github.com/nguyentriet0810/esp32-stm32-debug/commit/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe)
lưu mã firmware và extension 0.9.0 trước khi tinh gọn. Tag `firmware-v0.9.0`
được tạo cục bộ tại commit này. Dùng mã commit để tra cứu trên máy khác.

```powershell
git show --stat 5ac13e4
git ls-tree --name-only 5ac13e4
git show 5ac13e4:01_source/docs/REGRESSION.md
```

## Dữ liệu trên máy phát triển

| Đường dẫn tương đối từ gốc repo | Nội dung |
|---|---|
| `_archive/5ac13e4/` | Cấu trúc đường dẫn cũ, báo cáo, build, VSIX, Flash gốc và bản sao 0.9.0. Tra `README.md` và `SHA256SUMS.txt` tại đây |
| `.cache/pcb-archive-5ac13e4/` | Các bản KiCad trước AI_PCB cùng Gerber và lịch sử cục bộ |
| `01_source/.cache/firmware-0.9.0/` | Bản nạp, ELF, báo cáo và dữ liệu phục hồi của C562 |
| `04_extension_for_vscode/dist/` | VSIX đã nghiệm thu và ZIP bàn giao 0.9.0 |

Git bỏ qua các thư mục này. Clone hoặc checkout tag chỉ khôi phục nội dung đã commit.
Giữ bản sao dữ liệu cần phục hồi ở vị trí lưu trữ riêng trước khi dọn cache.
Các file trạng thái cũ có thể chứa đường dẫn tuyệt đối trước khi di chuyển.
Giữ `backup.bin` cạnh `backup.json`, đối chiếu SHA-256 và UID khi phục hồi.

`npm run clean` trong extension chỉ dọn hai thư mục smoke và gateway-smoke.
Đóng gói lại cùng phiên bản có thể ghi đè VSIX gốc mà bộ hồi quy kiểm tra theo hash.

## Nội dung được quản lý

| Nội dung | Cách quản lý |
|---|---|
| Firmware và cấu hình mặc định | Commit trực tiếp |
| Tài liệu và script | Commit trực tiếp |
| ESP-IDF | Submodule tại commit cụ thể |
| Black Magic Debug | Submodule tại commit cụ thể, build adapter nằm trong components/probe_bmd |
| Phiên bản công cụ và package Python | Lock file, constraints và manifest của SDK |
| Compiler, GDB, CMake, Ninja, Python và venv | Có cục bộ trong `.tooling`, không push binary |
| Build, cache, sdkconfig sinh ra, log | `.gitignore` |

Không commit Wi-Fi password, access token hoặc cấu hình riêng của máy.
`dependencies.lock` của ESP-IDF component manager cần được commit khi dự án có
dependency do component manager quản lý.

## Một thay đổi thông thường

```powershell
git switch -c codex/probe-update
# Sửa mã nguồn và tài liệu liên quan.
.\01_source\tools\dev.ps1 build
git status --short
git diff --check
git diff
git add 01_source/main/main.c
git diff --cached --check
git diff --cached --stat
git diff --cached
git commit -m "feat: update probe startup"
git push -u origin codex/probe-update
```

Chỉ stage các đường dẫn của thay đổi đang làm. Kiểm tra cả nội dung staged trước khi push.
Mã C mới tuân theo [quy chuẩn dự án](06_coding_standard.md), có SPDX GPL-3.0-or-later,
comment API và kết quả build/analyzer. Ngoại lệ mới được ghi trong hồ sơ tương ứng.

## Đồng bộ submodule

```powershell
git pull --ff-only
git submodule update --init --recursive
```

Khi nâng SDK, tạo nhánh riêng, đổi gitlink và `tooling.lock.json`, cập nhật Python lock
nếu cần, build và kiểm tra trên board trước khi merge. Không dùng `git submodule update --remote`
cho build thông thường vì lệnh đó có thể chuyển SDK khỏi commit đã chốt.
