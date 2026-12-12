# Kiến trúc MAGIC Debugger Tool

Nếu lần đầu viết JavaScript hoặc extension VS Code, bắt đầu với [loạt bài thực hành từng bước](../step_by_step/README.md).

Tài liệu này mô tả cấu trúc mã nguồn, ranh giới giữa các tầng trách nhiệm và quy ước mở rộng
cho extension **MAGIC Debugger Tool** trong `04_extension_for_vscode`.

## 1. Nguyên tắc thiết kế

1. **Giữ nguyên native debugger của project**: Extension không tự triển khai Debug Adapter (DAP) mới.
   Cortex-Debug (`cortex-debug`) và ST Generic GDB Server (`stgdbtarget`) tiếp tục xử lý build,
   symbols, source mapping, breakpoint, Watch và Call Stack.
2. **Tách biệt rõ VS Code API khỏi logic nghiệp vụ**: Chỉ `src/extension.js`, `src/controller.js`
   và `src/ui/` được phép import `vscode`. Toàn bộ `src/core/`, `src/debug/`, `src/probe/` là
   Node.js thuần, kiểm thử được bằng `node:test` không cần mở VS Code Extension Host.
3. **An toàn nạp flash (fail-closed)**: Mọi thao tác ghi flash đều phải xác thực ELF/chip,
   lưu backup toàn bank với SHA-256 và UID64/96 khi có trước lệnh `load` đầu tiên,
   rồi đối chiếu byte trong từng section khi đọc lại. Với offset khác 0, giữ
   `blocksize` từng vùng trong `eraseRegions` riêng với `flashRegions` đã gộp.
4. **LAN nội bộ**. Khi lưu ID probe, `LanTcpTransport` dùng UDP xác nhận ID trước khi
   mở mỗi kết nối TCP. Cache chỉ gợi ý IP cho lần hỏi tiếp theo. Phiên debug và các
   tác vụ GDB batch của phiên chia sẻ transport, workspace folder và khóa. Chỉ kênh
   đọc Live Watch có thể thử nối lại khi mất kết nối. Remote tạm hoãn.

## 2. Cấu trúc thư mục

```text
04_extension_for_vscode/
├── .vscode/                   # Cấu hình F5 & Tasks khi mở trực tiếp thư mục này
├── docs/                      # Tài liệu kiến trúc, lộ trình & hợp đồng firmware (ICD)
├── media/                     # Biểu tượng UI (SVG)
├── src/
│   ├── extension.js           # Entry point tối giản (activate / deactivate)
│   ├── controller.js          # Điều phối vòng đời, commands, DebugConfigurationProvider
│   ├── core/                  # Tầng lõi thuần Node.js (không phụ thuộc mạng/VS Code)
│   │   ├── config.js          # Validate settings (kể cả flashOffset), tìm ARM GDB
│   │   ├── targets.js         # Bảng đăng ký đa dòng STM32 (F103, F401/F411/F407, G0, G4)
│   │   ├── elf.js             # Parse ELF32 ARM (standalone & bootloader offset), verify readback
│   │   ├── backup.js          # Manifest UID/SHA-256, ghi atomic, đóng gói ELF restore
│   │   ├── backup-store.js    # Liệt kê, xóa an toàn và dọn dẹp backup trong globalStorage
│   │   ├── plotter-data.js    # Ring buffer chuỗi thời gian và xuất CSV an toàn cho Live Plotter
│   │   └── diagnostics.js     # Escape HTML và tạo báo cáo chẩn đoán Markdown/JSON
│   ├── debug/                 # Tầng tích hợp debugger gốc của project
│   │   ├── project-debug.js   # Chuyển đổi profile Cortex/ST, kiểm duyệt hook, runtime config
│   │   └── launch-file.js     # Cập nhật launch.json dạng JSONC giữ nguyên comment
│   ├── probe/                 # Tầng giao tiếp & thực thi với ESP32 Black Magic Probe
│   │   ├── discovery.js       # Auto-discovery UDP LAN (Protocol v1.2 + caps, subnet broadcast)
│   │   ├── transport.js       # Trừu tượng Transport (LanTcpTransport + DHCP recovery, Local Bridge)
│   │   ├── memory-map.js      # Parse GDB <memory-map> XML (Tầng 1 tự động Flash/RAM cho mọi chip)
│   │   ├── target-info.js     # Parse `magic_info identity-v1` (ICD v1.4), UID64/96, descriptor & guard planner
│   │   ├── live-watch.js      # Client đọc RAM non-intrusive (NDJSON MEM-AP qua Transport)
│   │   ├── rsp.js             # Minimal RSP client (bootstrap + Check/Scan/Auto-Inspect 2 tầng)
│   │   ├── gateway.js         # Localhost TCP gateway (127.0.0.1) relay RSP 2 chiều
│   │   ├── probe-lock.js      # Khóa sở hữu theo probeId/endpoint liên tiến trình do OS quản lý
│   │   ├── gdb.js             # Chạy tiến trình ARM GDB batch có timeout/cancel/log
│   │   ├── workflows.js       # Sinh script GDB đa dòng STM32 có target guard & parse marker
│   │   └── probe-service.js   # Điều phối tuần tự Check/Scan (RSP) & Inspect/Backup/Flash (Bridge)
│   └── ui/                    # Tầng giao diện VS Code
│       ├── probe-controls.js  # Sidebar Probe & Target (LAN Probes, SWD, Backups, Tools)
│       ├── live-watch-view.js # View Live Watch chuyên biệt trong Activity Bar
│       ├── live-plotter.js    # Webview biểu đồ sóng realtime (Canvas 2D) & xuất CSV
│       └── dashboard-view.js  # Webview Dashboard, Health Check, sơ đồ nối dây SWD
├── test/                      # Unit tests (node:test) & Extension Host suites
└── tools/                     # Check, clean, package VSIX, dev launcher, live smoke tests
```

## 3. Luồng dữ liệu khi nhấn F5

```mermaid
flowchart LR
    VS["VS Code (F5)"] --> CTRL["Controller.resolveDebug"]
    CTRL -->|"tạo cổng động"| GW["ProbeGateway (127.0.0.1)"]
    VS --> DAP["Cortex-Debug / ST Generic"]
    DAP --> GDB["ARM GDB của project"]
    GDB <-->|"RSP / loopback"| GW
    GW -.->|"launch: beforeConnect"| SVC["ProbeService (backup + flash + verify)"]
    SVC -->|"batch GDB"| ESP["ESP32 / Black Magic Debug (:2022)"]
    GW <-->|"RSP bootstrap + relay"| ESP
    ESP <-->|"SWD"| MCU["STM32"]
```

## 4. Quy ước kiểm tra chất lượng

* Chạy `npm run verify` trước mỗi thay đổi lớn (gồm `node tools/check.js` và `node --test test/*.test.js`).
* Mọi file JS mới phải có SPDX header (`/* SPDX-License-Identifier: GPL-3.0-or-later */`),
  `'use strict';`, và tuân thủ `.editorconfig` (4 spaces, LF, UTF-8).
* Không thêm runtime dependency ngoài khi Node.js built-in đáp ứng được.
