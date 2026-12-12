# Lộ trình phát triển sản phẩm — MAGIC Debugger Tool

Tài liệu này tổng hợp lộ trình phát triển **MAGIC Wi-Fi/SWD Debugger** theo từng phiên bản,
tách rõ phần việc của **VS Code Extension (`04_extension_for_vscode`)** và phần phối hợp với
**Firmware ESP32 (`01_source`)** khi cần.

---

## Giai đoạn 1 — Chuẩn hóa dự án & Tối ưu mạng LAN (`v0.4.0`)

**Mục tiêu:** Cắm mạch và PC vào cùng router LAN là dùng mượt như probe có dây, không phải gõ lại IP mỗi khi DHCP đổi, chẩn đoán nhanh và rõ ràng.

### Phía Extension (`04_extension_for_vscode`)
- [x] Chuẩn hóa cấu trúc dự án phân tầng (`src/core/`, `src/debug/`, `src/probe/`, `src/ui/`), `.editorconfig`, `jsconfig.json`, `.vscode/`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`.
- [x] Lớp trừu tượng `Transport` (`src/probe/transport.js`) + `createLocalBridge` cho toàn bộ batch ARM GDB (nền tảng để cắm Remote sau này).
- [x] Chẩn đoán `Check Connection` & `Scan SWD` trực tiếp qua RSP (`src/probe/rsp.js`) — không cần spawn GDB, đo và hiển thị độ trễ LAN (`ms`).
- [x] Chốt đặc tả giao thức LAN Discovery v1 (`docs/DISCOVERY_PROTOCOL.md`) và triển khai UDP Auto-Discovery (`src/probe/discovery.js`).
- [x] Sidebar **LAN Probes**, lưu `magicProbe.probeId`, khóa sở hữu theo `probeId`, tự phục hồi IP khi DHCP đổi và phát hiện probe đang `busy`.
- [x] Chỉnh nhanh **SWD Clock** và **Connect under reset** trực tiếp trên Sidebar (ghi đè cấu hình xuống probe khi kết nối).
- [x] Chốt Hợp đồng Giao tiếp Firmware (`docs/FIRMWARE_ICD.md`), bộ giả lập (`tools/mock-probe.js`) và công cụ nghiệm thu (`tools/compliance-check.js`).
- [ ] Nghiệm thu thực tế với firmware ESP32-S3 trên router LAN thật (Cortex-Debug & STM32CubeIDE).

### Phía Firmware ESP32 (`01_source`)
- [ ] Bổ sung UDP Discovery responder cổng `2023` theo [docs/DISCOVERY_PROTOCOL.md](DISCOVERY_PROTOCOL.md) (trả `id` từ MAC eFuse, `name`, `port`, `fw`, `mode`, `busy`, `rssi`).
- [ ] Bổ sung mDNS `_magic-probe._tcp.local` (tùy chọn bổ trợ).

---

## Giai đoạn 2 — Live Watch không dừng CPU (`v0.5.0`)

**Mục tiêu:** Theo dõi biến cảm biến, PID, trạng thái chương trình theo thời gian thực khi STM32 đang chạy, **không halt CPU** (không làm khựng PWM, UART hay ngắt thời gian thực).

### Yêu cầu kỹ thuật cốt lõi
* **Đọc RAM non-intrusive qua ARM CoreSight AHB-AP / MEM-AP** trên đường SWD (không dùng kiểu tạm Pause → đọc → Continue).
* Đồng bộ khóa truy cập SWD nội bộ trên ESP32 để không xung đột với phiên debug chính.

### Phía Firmware ESP32 (`01_source`)
- [ ] Thêm kênh/lệnh đọc bộ nhớ RAM qua SWD MEM-AP khi target đang chạy (hỗ trợ đọc theo danh sách nhiều vùng địa chỉ trong 1 gói để giảm độ trễ Wi-Fi).
- [ ] Cơ chế khóa SWD an toàn giữa luồng debug chính (BMD) và luồng đọc Live Watch.

### Phía Extension (`04_extension_for_vscode`)
- [x] Client đọc RAM non-intrusive (`src/probe/live-watch.js`) & View **MAGIC Live Watch** (`src/ui/live-watch-view.js`) theo hợp đồng ICD v1.1 (NDJSON `:2024`, giải mã 8 kiểu dữ liệu, phân giải biến C khi dừng, kiểm thử đầy đủ bằng `mock-probe.js`).
- [x] Biểu đồ sóng realtime (**Live Watch Plotter** Webview `src/ui/live-plotter.js` + xuất CSV `src/core/plotter-data.js`).
- [ ] Kênh Live Watch native cho Cortex-Debug/ST sau khi kiểm thử mạch thật ESP32-S3.

---

## Giai đoạn 3 — Mở rộng dòng chip & Nâng cấp trải nghiệm sản phẩm (`v0.6.0`)

**Mục tiêu:** Đáp ứng nhu cầu sử dụng hàng ngày trên nhiều dòng STM32 phổ biến, thao tác trực quan.

- [x] **Quản lý Backup trực tiếp trên Sidebar**: liệt kê các bản backup đã lưu (thời gian, chip UID, dung lượng), bấm 1 nút để Restore, mở thư mục hoặc dọn dẹp bản cũ (`src/core/backup-store.js`).
- [x] **Mở rộng danh mục chip nạp/backup có quản lý — Kiến trúc 2 Tầng thông minh & Hợp đồng Firmware 0.8.3 / ICD v1.4 (`v0.7.0` – `v0.8.3`)**:
  * **Tầng 1**: Tự động đọc `<memory-map>` XML sau `vAttach` qua `qXfer:memory-map:read::` (chặn chặt wrap/overlap và không ép `0x08000000`).
  * **Tầng 2 & `identity-v1` (`v0.8.3`)**: Thương lượng `monitor magic_info identity-v1` khi probe quảng bá `"identity-metadata"`, hỗ trợ cả **UID96 (`stm32-u32-words-hex`)** và **UID64 (`stm32-u32-words64-hex`)**, đọc descriptor `target.identity` schema 1 và sinh guard trực tiếp theo 6 encoding (`kib`, `low-byte-kib`, `l1-category4`, `words-minus-one`, `fixed-64k`, `none`) — bao phủ U0/U3/L5/H7R-S/WB0/WBA/WL3/MP15 và biến thể F72x/H7A-B/L1 mà không phụ thuộc danh sách model cố định.
  * **Backup Manifest v2 & Restore an toàn**: Lưu đủ `uidFormat`, `identity` và geometry để đóng/mở lại VS Code vẫn restore được target ngoài registry (gồm Flash base `0x10040000`, backup trống `0xFF`/không bootable và backup v1 UID96 cũ).
  * **Tương thích song song 2 Debugger**: Đã chuẩn hóa đầy đủ cho cả **Cortex-Debug (`cortex-debug`)** và **STM32CubeIDE for VS Code (`stgdbtarget`)**, kèm tự tìm ARM GDB trong STM32CubeCLT và STM32Cube Bundles.
  * Đã bàn giao đặc tả chi tiết trong [docs/FIRMWARE_ICD.md](FIRMWARE_ICD.md) và kiểm chứng tự động trong `tools/compliance-check.js` + `test/identity-v1.test.js`.
- [x] **Hỗ trợ Bootloader Offset** (`magicProbe.flashOffset`, căn lề 1 KiB, bảo vệ bootloader khi readback verify).
- [x] **Trang Dashboard / Getting Started (Webview)** (`src/ui/dashboard-view.js`): tổng quan kết nối, kiểm tra môi trường (Health Check), sơ đồ nối dây SWD và xuất báo cáo chẩn đoán (`Export Diagnostics`).

---

## Giai đoạn 4 — Tích hợp IDE và LAN (v0.9.0)

- [x] Xác nhận ID qua unicast trước TCP, tìm lại IP, phân biệt GDB và Live Watch, khóa ID và endpoint.
- [x] Attach tạm không build/nạp, restart qua adapter, hủy khi gateway đang chờ.
- [x] Dashboard theo metadata, reconnect Live Watch có giới hạn, Plotter theo cửa sổ thời gian.
- [x] Kiểm tra backup offline, đối chiếu descriptor và ranh giới sector cho bootloader.
- [ ] Thử đổi IP trên router thật và kiểm tra F5, Attach, Restart, Disconnect với hai adapter trên firmware 0.8.5.

## Remote Debug khác mạng / qua Internet (tạm hoãn)

**Mục tiêu:** Probe cắm ở Wi-Fi A (nhà máy, phòng lab, khách hàng), PC debug từ Wi-Fi B bất kỳ qua Internet an toàn.

### Kiến trúc dự kiến (tái sử dụng 100% lớp `Transport` đã xây từ `v0.4.0`)
```text
[PC - Wi-Fi B]                         [Relay Server]                  [Wi-Fi A]
GDB ◄─► Local Gateway/Bridge ◄══ TLS/WSS + Auth ══► Relay ◄══ Outbound TLS ══► ESP32 ◄─► STM32
```

- [ ] **Firmware ESP32**: Chủ động mở kết nối outbound mã hóa (TLS/WSS) tới Relay Server kèm chứng thực thiết bị (`probeId` + device token) để xuyên NAT không cần cấu hình router.
- [ ] **Extension**: Bổ sung `RemoteRelayTransport` vào `src/probe/transport.js`, giao diện đăng nhập & chọn probe theo tài khoản/ID.
- [ ] **Tối ưu độ trễ Internet**: Gộp gói đọc/ghi bộ nhớ, cơ chế truyền ảnh nạp flash tối ưu cho băng thông/độ trễ cao (30–100+ ms).
