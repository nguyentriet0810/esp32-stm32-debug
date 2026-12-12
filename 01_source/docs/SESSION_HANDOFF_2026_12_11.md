# Tạm dừng phiên firmware 0.8.4 — 11/12/2026

**Bản ghi lịch sử tại lúc dừng ngày 11/12.** Người dùng đã yêu cầu tiếp tục vào
12/12/2026; source M4 đang dở bên dưới đã hoàn thiện, build và nghiệm thu.
Trạng thái mới: [firmware LAN 0.8.4 đã chốt](FIRMWARE_0_8_4_ACCEPTANCE.md).
Các nội dung bên dưới được giữ làm snapshot trước khi tiếp tục.

## Trạng thái phần cứng và bản nạp

- Probe ESP32-S3: COM9, IP lần cuối `192.168.137.250`, firmware version `0.8.4`.
- Image cuối đã nạp/hash-verify: **1.094.896 byte**, SHA-256
  `a116e15c13aa05ea112b2244dd4c666953d57713aad3530a3e9fb5b091cd473f`.
  File `.cache/firmware-0.8.4/stm32_wifi_probe-0.8.4.bin`;
  metadata `artifact.json`, log `flash-final-image.log` cùng thư mục.
- F401 UID `002300273138511739363432`, Flash 384 KiB, RAM 96 KiB.
  Bộ chính đã khôi phục đủ **393.216 byte toàn FF**, đọc lại byte/SHA khớp:
  `c97fce784428a2e10cd6d4ef97ccc756f2e4c1b146a9b9dc5415d4e3e245b70a`.
  Bằng chứng `.cache/firmware-0.8.4/f401-release/state.json`:
  `acceptance-complete-original-restored`, `restored=true`.
- Sau lần restore này chỉ cập nhật app ESP32. Bài đọc target trên image cuối
  dừng ngay ở UDP discovery timeout; **chưa chạy backup-only, Live-map hoặc
  handoff-grace trên image cuối**. Không ghi Flash STM32 trong bước đó.
  Log `final-target.log`; không kết luận Wi-Fi đã sẵn sàng sau lần reboot cuối.

## Những phần đã triển khai và có bằng chứng

- Native controller WBA2/5/6, WL3, guarded Cortex-M dispatch, strong symbols.
- Live Watch theo RAM map; bản sao APSEL/CSW/UID sau detach, UID64/96, bỏ context
  trước lần inspect UID/layout mới; fault/sleep không biến thành dữ liệu hợp lệ.
- Bàn giao control ACK/FIN có giới hạn 200 ms; không chiếm phiên đang attach.
- WBA6 G/I RAM theo RM0515: Flash 1 MiB -> SRAM1 192 KiB;
  Flash 2 MiB -> SRAM1 448 KiB; SRAM2 64 KiB tại `0x20070000`.
  WBA2/5 vẫn chỉ công bố phần giao RAM chắc chắn, cần giải quyết SKU RAM đầy đủ.
- Gate cuối đã đạt trên source **trước sửa M4 đang dở bên dưới**:
  **493 MEM-AP**, **73 session**, **1.432 WBA/WL3**, **36 H5/C5**,
  cùng UID/guard/manifest/geometry/codec; **25 mutation bị assertion phát hiện**.
  `.cache/firmware-0.8.4/regression/host-gate.json` và các log là bằng chứng.
- VSIX đúng gói 0.8.3, SHA
  `98bcfe8f584a67d4751afb9308455e3dacae7d904e1fbcb680002f53a5934804`;
  chỉ dùng module đã trích vào folder 01, không sửa folder 04.

## Phân biệt bằng chứng candidate và image cuối

Bộ F401 đầy đủ trong `f401-release/` chạy trên candidate SHA
`478eb864f4c3ef96e1396259a50b20badfe51a570e543a2d2fa13c74f5c50c7f`:
control/rapid sessions, guard, flash/verify, ownership, debug/core, UID/map,
WFI/WFE, Live Watch 60 s, reconnect/timeout, client thật, UDP, offset giữ 16 KiB
đầu và restore đủ Flash gốc đều đạt. `candidate-handoff-live-map.json` xác nhận
10 batch, hai biên RAM đọc được, hai địa chỉ ngoài RAM trả null, core không halt.

Image `a116...` chỉ sửa WBA6 RAM/geometry so với candidate đó; đối chiếu hash gate
xác nhận khác `probe_stm32wba.c` và `controller_sources.json`. Host gate đạt nhưng
HIL bổ sung image cuối chưa hoàn thành. Không ghi bộ đầy đủ như đã chạy trên a116.

Các candidate/log lỗi cũ giữ nguyên: `initial-hil-attempt/`,
`f401-pre-handoff/`, `regression-initial/`, `regression-pre-handoff/`,
`regression-handoff/`, và các `candidate-*-artifact.json`.

## Source mới nhất đang dở — chưa build/chưa test

Ngay trước yêu cầu dừng đã sửa `components/probe_debug/port/probe_mem_ap.c`:

- Khi có context, `memory_open()` xác định policy F1/F4 từ metadata đã nhớ,
  không đọc thử `0xe0042000` chỉ vì core là M4.
- `probe_mem_ap_identify()` tránh địa chỉ DBGMCU F1/F4 khi backend/context cho
  thấy target khác. H7 M4 và MP15 M4 có địa chỉ DBGMCU khác; code cũ cần sửa này.

`tests/mem_ap_test.c` đã thêm `fake.device_address`, `forbid_legacy_id` và chỉnh
fixture M33. **Chưa thêm xong các ca M4 H7/MP15, chưa thêm mutation tương ứng,
chưa format/build/gate bản source mới.** Source hiện tại khác image đang chạy;
không dùng gate/image a116 để xác nhận các sửa này.

`tools/test_handoff_grace.py` mới được viết nhưng **chưa chạy**. Nó dự kiến giữ
control ACK, thử nhả owner sau 79/100/125 ms và kiểm tra giữ nguyên owner khi hết
200 ms. Khi tiếp tục cần rà cleanup của socket khi tạo successor thất bại.

## Tiếp tục khi được yêu cầu

1. Hoàn thiện host cases M4 H7/MP15 (AP/DBGMCU khác), chặn mọi phép đọc DBGMCU
   F1/F4 sai family; test cả attached/private và console identify. Thêm mutation.
2. Format, chạy gate/build; lưu image/hash mới. Không tái dùng gate cũ.
3. Chờ probe thực sự kết nối Wi-Fi sau app-flash rồi bắt đầu nghiệm thu;
   discovery timeout ngay sau reboot không đủ kết luận firmware hỏng.
4. Nghiệm thu image mới trên F401, retained-map bounds và real delayed-ACK/FIN;
   giữ backup gốc, restore/đọc lại toàn Flash khi có ghi thử.
5. Cập nhật README/ROADMAP/báo cáo release bằng kết quả cuối. README phần đầu và
   roadmap phần đầu còn ghi mốc đã nghiệm thu 0.8.3; mục 0.8.4 mới là đang làm.

WBA/WL3 chưa có silicon HIL; TrustZone/đa lõi hiện có coverage host theo cơ chế,
chưa nghiệm thu phần cứng. MPU/boot media và STM8/SWIM là nhánh riêng; N6 bỏ qua.
