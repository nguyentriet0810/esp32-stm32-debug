# Roadmap firmware ESP32-S3 — MAGIC Debugger

Cập nhật **12/12/2026**. Firmware LAN **0.9.0** đã nạp **COM9** và thử cùng
**VSIX 0.9.0** trên [NUCLEO-C562RE](docs/C5_0_9_0_ACCEPTANCE.md).
Giữ ICD v1.4, giảm công việc khi xác minh ID qua UDP và nhả phiên Live Watch
ngay khi đã nhận FIN. Phạm vi 0.9.0 trên mạch hiện chỉ gồm C562.

Mốc trước **0.8.5** đã nạp **COM9**;
host regression/build và nghiệm thu **H503 không nối nRST + VSIX 0.8.3** đạt.
Đã [hồi quy F1](docs/F1_0_8_5_REGRESSION.md) trên cùng binary: 17 kiểm tra đạt,
không sửa/nạp lại ESP32, restore đủ 64 KiB Flash gốc khớp từng byte/SHA.
Đã [hồi quy F411](docs/F4_0_8_5_REGRESSION.md) trên cùng binary: 17 kiểm tra đạt,
restore đủ 512 KiB gốc. Một timeout TCP 2024 được giữ log; recheck 100 lần/dịch vụ
đạt, nguyên nhân ban đầu còn theo dõi, không sửa firmware/nới timeout.
Đã [nghiệm thu C5/C562](docs/C5_0_8_5_ACCEPTANCE.md) không nối nRST, cùng binary:
13 kiểm tra đạt ngay lượt đầu, hai bank/RAM alias/debug/Live Watch/reconnect,
restore đủ 512 KiB gốc; không sửa firmware hay nạp lại ESP32.
Xem [nghiệm thu H503](docs/H503_0_8_5_ACCEPTANCE.md): sửa đọc qua vùng RAM liền nhau,
nạp/verify hai bank, alias SRAM, debug/reset/WFI/WFE, Live Watch/reconnect/timeout
và restore đủ 128 KiB Flash gốc. Bằng chứng F401 trên
[0.8.4](docs/FIRMWARE_0_8_4_ACCEPTANCE.md) và F411 0.8.1 được giữ riêng;
không coi F401 đã được cắm lại trên image 0.8.5.
Không tự đóng các mục nghiệm thu family còn thiếu trong kế hoạch 0.6.0 trước đây.

**Điểm chốt bản LAN:** GDB/SWD, discovery, Live Watch và luồng managed của VSIX
trong phạm vi đã kiểm chứng. Các hướng SD/OTA, USB/trace, STM8/SWIM, MPU/boot media
và remote Internet được giữ riêng; không đưa chúng thành điều kiện mới để chốt
bản LAN. Các mục ở mốc cũ lưu lịch sử; kết quả thay thế nằm ở mốc mới tương ứng.

Tài liệu này theo dõi công việc firmware trong `01_source`: SWD/GDB, mạng, Live Watch,
OLED/encoder, lưu trữ và tích hợp phần cứng ESP32-S3 N16R8. Phần mềm PC được phối hợp
theo [roadmap extension](../04_extension_for_vscode/docs/ROADMAP.md) và
[hợp đồng giao tiếp ICD](../04_extension_for_vscode/docs/FIRMWARE_ICD.md).
Kế hoạch toàn dự án nằm tại [02_document](../02_document/04_development_plan.md).

Checkbox `[x]` chỉ đánh dấu phần đã triển khai và có bằng chứng tương ứng. Hoàn thành
mã hoặc kiểm thử với mock không thay thế nghiệm thu trên từng model STM32. Các phiên
bản tương lai bên dưới là định hướng; chưa ấn định ngày phát hành.

## 1. Vị trí hiện tại

| Mốc | Trạng thái firmware | Phần còn để chốt nghiệm thu |
|---|---|---|
| Nền SWD/GDB và phần cứng | Đã dùng được trên F103C8; Wi-Fi, OLED và SD hoạt động ở mức đã thử | Độ bền, timing SWD, UI/encoder và SD I/O đầy đủ |
| **0.4.0 — LAN discovery** | Đã triển khai, kiểm tra unicast/broadcast và trạng thái busy | Router thật đổi DHCP, đường AP riêng và luồng IDE đầy đủ |
| **0.5.0 — Live Watch** | Đã nạp; protocol và client thật extension kiểm tra đạt trên F103 | F5 bản mới, phiên dài và ma trận low-power/target |
| **0.5.1 — Chẩn đoán và phục hồi transport** | Đã nạp; `diag`, timing, 100 reconnect mỗi dịch vụ, TCP reset/idle timeout đạt | Phiên dài, gián đoạn mạng/target thật và F5 mới ở mục 4 |
| **0.5.2 — Tối ưu vòng đời kết nối** | Đã nạp; timeout, bỏ detach lặp, 100 reconnect/dịch vụ và tải GDB + Live Watch 3 phút đạt | Phiên 2 giờ và các ca gián đoạn thật |
| **0.5.3 — Nhận dạng toàn dòng F1** | Đã nạp; các nhóm F1, query owner và map flash theo signature; F1 hiện tại 64 KiB đạt | Các nhóm F1 khác, bài nạp và lỗi cần phần cứng nghiệm thu |
| **0.5.4 — Nhận dạng dòng F4** | Đã chốt bản nạp; F411 signature 512 KiB, query/debug cơ bản đạt | Dừng theo yêu cầu ở bước chốt bản nạp; hồi quy ảnh cuối và nghiệm thu nạp còn chờ |
| **0.8.1 — ICD v1.3 với extension 0.8.1** | Đã nạp; F411 đạt compliance, flash/verify/restore, offset, Live Watch/reconnect/timeout; gốc khớp đủ 512 KiB | F1 sau thay đổi, các biến thể khác, low-power, soak và UI hai IDE |
| **0.8.2 — Chuyển phiên và sleep F4** | F401 đạt vòng API/flash/debug/Live Watch/offset/restore; VSIX 0.8.2 restore nonbootable/all-FF đạt; host MEM-AP/session, 7 ca chèn lỗi và build gate đạt | Hồi quy F1/F411 bản mới, hai bank/biến thể khác, STOP/STANDBY, soak/UI; mở coverage theo cơ chế |
| **0.8.3 — UID đa dòng STM32** | 26 profile, 39 header ST; tích hợp VSIX 0.8.3, F401 metadata/flash/debug/sleep/Live Watch/offset/restore và build gate đạt | Native WBA/WL3 driver, HIL các dòng mới, hai bank/security/soak/UI |
| **0.8.4 — Controller và map/AP** | Đã chốt/nạp; 505 MEM-AP, 73 session, 1.432 WBA/WL3, 36 H5/C5, 26 mutation; F401 và restore đủ Flash gốc đạt | Giới hạn công bố: WBA2/5 RAM SKU, HIL các dòng mới/bank/security, detached ADIv6/multidrop và soak/UI dài |
| **0.8.5 — RAM liền vùng và H503** | Đã nạp; 573 MEM-AP, 28 mutation; H503 và C562 đạt, F1/F411 mỗi board 17 kiểm tra trên cùng binary; Flash gốc từng board được khôi phục đủ byte/SHA | Theo dõi timeout TCP 2024 một lần; HIL F401/biến thể C5 và các chip khác, bank swap/security; các giới hạn WBA/ADIv6/soak đã công bố vẫn giữ |
| **0.9.0 — Tích hợp LAN** | VSIX 0.9.0, 15 nhóm offline gồm build, C562 hai bank, debug, Live Watch tự nối lại, kiểm tra UID và phiên | Hồi quy F1/F4/H5, đổi DHCP thực với hai probe, thao tác F5 và Attach trên hai adapter, phiên dài |
| **0.6.0 — Toàn dòng STM32F1/F4** | Driver theo family; công cụ nhận dạng auto và đọc geometry từ backend | Nghiệm thu F103/F411 đại diện, mở rộng ma trận các nhánh F1/F4 |
| **1.0.0 — Remote qua Internet** | Chưa triển khai | Chốt giao thức, relay, chứng thực và phục hồi phiên với phía PC |

## 2. Nền đã có

- [x] Build bằng ESP-IDF v6.1 và toolchain được ghim; mã dự án dùng C17/GNU17,
  strict warnings và GCC analyzer theo quy chuẩn hiện tại.
- [x] Backend Black Magic Debug; task core 1 sở hữu toàn bộ SWD, task mạng ở core 0.
- [x] GDB RSP qua **TCP 2022**; giới hạn một client GDB, quản lý busy và dọn phiên.
- [x] Wi-Fi AP/STA, web cấu hình và lưu profile vào NVS; đã kết nối lại sau reset.
- [x] F103C8: scan/attach, thanh ghi/bộ nhớ, breakpoint, step, continue/interrupt và
  detach; nạp/verify và backup/restore đã có bằng chứng từ các bài tích hợp trước.
- [x] OLED SH1106, driver encoder, menu và lưu mức OLED vào NVS; trạng thái cuối bản
  0.5.0 là OLED `ONLINE`, SD `MOUNTED`, GDB `IDLE`, lỗi `0`.
- [x] Bảng phân vùng N16 có hai slot app 4 MiB, NVS, vùng ảnh STM32 và FAT dành sẵn.
  Cập nhật app 0.5.0 không đổi bảng phân vùng hoặc ghi lại NVS.

Clock SWD cấu hình trong bộ thử hiện tại là **400 kHz**; chưa có số đo dạng sóng để
kết luận tần số/timing thực. Các vùng flash dành sẵn chưa đồng nghĩa đã có OTA,
lưu ảnh STM32 hoặc luồng nạp độc lập từ SD.

## 3. Các mốc đã triển khai

### 0.4.0 — Tìm probe trong LAN

- [x] UDP responder **2023**, request `MAGIC_DISCOVER_V1`, reply `proto: 1` tối đa
  512 byte theo hợp đồng discovery.
- [x] ID ổn định từ MAC eFuse; trả tên, firmware, mode, cổng GDB, busy và RSSI STA.
- [x] Discovery vẫn trả lời trong lúc GDB giữ quyền điều khiển.
- [x] Host test codec C và parser thật của extension; thử datagram sai, unicast,
  broadcast và chuyển `idle → busy → idle` trên ESP32 thật.
- [ ] Nghiệm thu router thật cấp lại IP rồi extension tìm lại probe theo ID.
- [ ] Nghiệm thu đường AP dự phòng riêng và trường hợp router chặn broadcast.
- [ ] mDNS `_magic-probe._tcp.local` nếu cần bổ trợ; đây là tính năng tùy chọn.

**Điều kiện chốt:** probe tìm được và kết nối lại đúng trên các mạng đã công bố;
discovery không can thiệp SWD hoặc làm mất phiên GDB.

### 0.5.0 — Live Watch qua MEM-AP

- [x] Listener **TCP 2024**, NDJSON `ping`/`read`, giới hạn 4096 byte/dòng,
  32 vùng/batch, 256 byte/vùng và 1024 byte/batch.
- [x] Discovery chỉ công bố `live-watch` và `liveWatchPort` khi listener sẵn sàng.
- [x] Đọc độc lập qua ADIv5 DP/AP0; khi attach GDB dùng AP của target đang chọn.
- [x] Mailbox sao chép dữ liệu, một owner SWD, xử lý ở ranh giới GDB an toàn.
  Job chưa được nhận trong 10 ms bị hủy; không thực hiện muộn sau phản hồi busy.
- [x] Đường lấy mẫu không halt/reset CPU, không ghi flash/RAM target.
- [x] Parser có giới hạn; thử frame chia/gộp/quá dài, request sai, batch tối đa,
  phục hồi stream và từ chối client Live Watch thứ hai.
- [x] Dọn trạng thái sau phiên chỉ scan F103 bằng detach chuẩn của driver.
  Scan/detach thuộc vòng đời GDB và có thể tạm dừng core.
- [x] Tranh chấp khi GDB xử lý lệnh trả `SWD_BUSY`; đọc tiếp được khi owner rảnh.
- [x] Compliance ICD và `LiveWatchClient` thật của extension 0.5.0 kiểm tra đạt.
- [x] Hồi quy hai phiên GDB/SWD F103 trên bản cuối; UDP unicast/broadcast đạt.
- [ ] Nghiệm thu F5/launch/attach bản mới qua cả Cortex-Debug và debugger ST,
  phối hợp với Live Watch trong giao diện VS Code.
- [ ] Thử lấy mẫu đồng thời với nạp flash, reset và reconnect trong luồng IDE thật.
- [ ] Đo phiên dài, tốc độ batch và ảnh hưởng đến ứng dụng STM32 thực tế.

**Giới hạn đã xác nhận:** F103 medium-density có thể trả ACK nhưng dữ liệu SRAM/APB
bằng 0 khi sleep `WFI` và giữ cấu hình debug. Firmware kiểm tra trước/sau batch và
trả `SWD_BUSY` cho vùng bị ảnh hưởng, giữ giá trị trước ở client; không đánh thức hoặc
halt CPU để lấy mẫu. Đọc độc lập sau detach và đọc đồng thời GDB khi CPU hoạt động đã
được thử. Chưa suy rộng kết quả sang các chế độ low-power hoặc model khác.

**Bằng chứng 09/12/2026:** trên F103C8 64 KiB, đọc độc lập 39 mẫu/1,953 s; khi GDB
đang chạy, 58 mẫu/2,953 s và uptime tăng 2.962 ms. Client thật extension nhận 46 mẫu
trong 3,005 s. Mức 20 Hz là yêu cầu từ client, không phải bảo đảm tốc độ mọi batch/mạng.
App 1.076.112 byte đã được esptool xác minh hash. Chi tiết và các phép thử nằm trong
[README](README.md#firmware-050--live-watch-và-icd-v11).

## 4. Ưu tiên kế tiếp — Ổn định bản 0.5.x

### 0.5.1 — Chẩn đoán từ firmware

- [x] Console `diag`: bộ đếm phiên GDB/Live Watch, từ chối client, lỗi I/O và phục hồi backend.
- [x] Tách số batch thành công/bận/sleep/không target/lỗi; đếm vùng null và byte hợp lệ.
- [x] Đo thời gian read API, job MEM-AP và chờ owner; theo dõi heap hiện tại/minimum/khối lớn nhất.
- [x] Snapshot có khóa ngắn, cập nhật ngoài vòng bit SWD, không cấp phát heap hoặc thêm truy cập target.
- [x] Host test mã production: phân loại lỗi, chống tràn và snapshot khi hai luồng cập nhật 20.000 lượt.
- [x] Nghiệm thu delta counter và hủy job bận trên ESP32/F103 thật; đọc `diag` không sinh job SWD.
- [x] 100 reconnect GDB và 100 reconnect Live Watch, gồm đóng giữa gói RSP; không tăng recovery/lỗi I/O.
- [x] TCP reset nhả được phiên và tăng counter I/O; Live Watch idle timeout 30 giây được đếm riêng.
- [x] Hồi quy Live Watch/GDB/WFI trên F103, client thật extension và UDP discovery unicast/broadcast.

Bằng chứng **10/12/2026**: heap rảnh trước/sau bài 100 reconnect mỗi dịch vụ cùng
176.164 byte; không suy ra đã đạt bài chạy dài. CPU đang chạy với GDB đạt 59 mẫu
trong 2,985 s, uptime tăng 3.016 ms. Kết quả và giới hạn nằm trong
[README 0.5.1](README.md); log/report cục bộ ở `.cache/firmware-0.5.1/`.

### 0.5.2 — Vòng đời transport và dọn phiên

- [x] Đo lại trên 0.5.1: socket GDB im lặng và dòng Live Watch nhỏ giọt vẫn giữ phiên sau 6 giây.
- [x] Timeout gói GDB đầu và thời gian ghép gói/dòng, mặc định 5 giây; byte tới thêm không gia hạn.
- [x] Giữ phiên GDB đã kết nối/target đang pause lâu, không áp giới hạn ghép gói lên backend đang thực thi.
- [x] Đếm `protocol_timeouts` riêng; dòng dở không sinh job MEM-AP hoặc giả thành frame hoàn chỉnh.
- [x] Dọn scan F103 khi còn trạng thái debug/DBGMCU; tránh detach lần hai nếu native detach đã dọn sạch.
- [x] Nghiệm thu trên mạch: im lặng/thiếu checksum, nhỏ giọt/quá dài thiếu newline, frame chia nhỏ hợp lệ và pause dài.
- [x] Tham số thời lượng lấy mẫu, tổng hợp bộ nhớ hằng và RTT từ PC để hỗ trợ kiểm tra tải dài hơn.
- [x] 100 reconnect mỗi dịch vụ, TCP reset/idle timeout và tải đồng thời GDB + Live Watch 3 phút trên ảnh cuối.
- [x] Client thật extension, hai phiên GDB/SWD F103 và UDP discovery unicast/broadcast đạt sau bài tải.

Bài tải 0.5.2 đạt **3.431 mẫu/179,922 s**, uptime tăng 179.956 ms; RTT trung bình
25,834 ms, lớn nhất 171 ms. Hai snapshot cách nhau khoảng 92 s không tăng recovery
hoặc protocol timeout; heap từ 173.664 lên 174.084 byte. Heap rảnh trước/sau bài
100 reconnect mỗi dịch vụ cùng 175.720 byte. Đây chưa phải nghiệm thu phiên 2 giờ.

Chi tiết timeout/cấu hình và kết quả trong [README](README.md); bằng chứng cục bộ ở
`.cache/firmware-0.5.2/`. Đọc `scan_releases` để phân biệt cleanup scan với detach do
GDB đã thực hiện, không suy số lần detach từ số lần đóng socket.

### Các tiêu chí còn để đóng mốc ổn định

| Ưu tiên | Công việc | Điều kiện hoàn thành |
|---|---|---|
| 1 | Nghiệm thu IDE với extension 0.5.0 | Cả Cortex-Debug/ST hoàn thành build → launch hoặc attach → breakpoint/step → Live Watch → disconnect; đúng ELF và không nạp hai lần |
| 2 | Mạng và phục hồi phiên | Ghi nhận kết quả mất Wi-Fi/AP, đổi DHCP, client đóng đột ngột và target tháo/nối lại; tài nguyên được giải phóng, phiên mới dùng được |
| 3 | GDB và Live Watch chạy dài | Đã đạt 100 reconnect mỗi dịch vụ ở 0.5.1; còn phiên tối thiểu 2 giờ, ghi heap/watchdog/lỗi/độ trễ/số mẫu; không treo task hoặc giảm heap liên tục |
| 4 | Hiệu năng và tính đúng dữ liệu | Đo các mức SWD, batch 1..32 vùng, lấy mẫu 1..20 Hz; so mẫu với dữ liệu biết trước và ghi các trường hợp phải bỏ mẫu |
| 5 | Phục hồi sau gián đoạn nạp | Trên target có backup, thử gián đoạn có kiểm soát và quy trình kết nối lại/khôi phục; ghi rõ kết quả verify |
| 6 | Tái lập môi trường và phát hành | Máy Windows sạch setup/build được theo tài liệu; ghi phiên bản SDK/backend, artifact, checksum và ma trận target đã nghiệm thu |

Phiên 2 giờ vẫn là **mục tiêu chưa nghiệm thu**; các bài reconnect đã đạt được ghi
theo từng phiên bản ở trên. Chỉ chốt mốc ổn định khi có log và cấu hình chạy lại được.

### 0.5.3 — Ưu tiên F1 trên probe đang cắm

- [x] Mô hình chung low/medium/high/XL/value/connectivity theo CPUID + DEV_ID; nhánh CS-compatible có nhãn riêng.
- [x] Console `target` và API copied-job qua cùng SWD owner; không tự scan/halt/reset/ghi target để nhận dạng.
- [x] Đọc flash size/UID từ signature, không suy RAM hoặc đầy đủ part number từ DEV_ID dùng chung.
- [x] Giới hạn flash map theo signature sau attach, chỉ thu hẹp, giữ geometry/thuật toán driver và hỗ trợ hai bank XL.
- [x] Bỏ điều kiện chỉ riêng F103 medium-density trong cleanup/sleep guard, áp chính sách bảo thủ cho cả F1.
- [x] Host test C các nhóm/revision, flash size và clipping; trên chip hiện tại query/UID/GDB khớp, map 128 KiB được sửa về 64 KiB.
- [x] Chốt các bài hồi quy 0.5.3 trên F103 medium-density 64 KiB: hai phiên debug/core, 551 mẫu Live Watch trong khoảng 30 s, 100 reconnect mỗi dịch vụ, timeout, client extension và UDP unicast/broadcast đạt. Hash mẫu đầu/cuối flash khớp baseline; trạng thái cuối idle, errors=0, không recovery backend. Log và tổng hợp: `.cache/firmware-0.5.3/validation.json`.
- [ ] Nghiệm thu phần cứng các nhóm F1 khác, nhất là XL hai bank và value/connectivity; host test chưa thay thế được mạch thật.
- [ ] Nghiệm thu nạp/verify/restore sau khi đổi flash map; đợt 0.5.3 chỉ đọc/debug target đang cắm.

### 0.5.4 — Chốt bản nạp F4 với F411 đang cắm

- [x] Nhận dạng 10 nhóm F4 và alias F40x revision A, signature/UID qua owner; giữ raw DEV_ID/revision.
- [x] Adapter driver F4 dùng factory capacity và DB1M để dựng sector/bank map; signature lỗi từ chối attach, upstream thay đổi làm cấu hình dừng để review.
- [x] Cleanup scan F4 và cửa sổ Live Watch SRAM tối đa 320 KiB; host model F1/F4, 19 bài family và codec đạt.
- [x] Host test hàm attach production: 18 cấu hình dung lượng/bank, sector, RAM/CCM, signature lỗi và bus fault đạt; không thay thế nghiệm thu mạch thật.
- [x] F411 thật đã đạt query/signature/map và hai phiên debug/core 400 kHz trước lần siết signature cuối; ảnh cuối build/nạp/hash verify, xác nhận `target` và trạng thái idle/errors=0. Đã lưu ảnh có phiên bản và `validation.json` trong `.cache/firmware-0.5.4/`.
- [ ] Hồi quy đầy đủ Live Watch/reconnect/timeout/extension trên ảnh cuối; người dùng yêu cầu dừng ở bước chốt bản nạp.
- [ ] Nghiệm thu nạp/verify/backup/restore F411, low-power F4 và các nhóm F4 khác (nhất là hai bank); đợt này chỉ đọc/debug STM32.
- [ ] Cắm lại F1 để hồi quy phần cứng sau thay đổi F4.

### 0.8.1 — ICD v1.3 và nghiệm thu F411

- [x] Đọc tài liệu và parser/guard release extension 0.8.1; giữ folder 04 chỉ đọc.
- [x] `monitor magic_info` qua platform command của BMD, cùng socket/owner GDB; mỗi lần gọi dựng lại thông tin, không cache theo target cũ.
- [x] Trả schema `MAGIC_INFO_V1`, map/capability/UID/error rõ ràng; giới hạn một dòng 1024 byte và JSON escape đúng.
- [x] Chuẩn hóa UID W0||W1||W2 lowercase ở console/monitor/công cụ; reject UID 0/FF và lỗi đọc.
- [x] Kiểm tra primary flash/alias, blocksize, overlap/wrap, callback nạp và signature; bổ sung caps `memory-map`/`magic-info`, readiness cho Live Watch.
- [x] Profile register 18 family của ICD và nhánh F72/F73/H7A-B/L1; H5/C5 đọc UID word và size halfword. Profile/host test không thay thế nghiệm thu driver trên chip thật.
- [x] Đủ Tier 1 map/callback generic và Tier 2 STM32 signature/UID; unknown STM32 layout chặn nạp rõ ràng.
- [x] Kiểm tra lỗi từng giao dịch đọc; không làm mất lỗi UID/signature/geometry qua scalar helper. Host bắt cả lỗi trả dữ liệu khác 0.
- [x] Khóa Live Watch/query trong toàn bộ flash mode; 10 read và 5 query busy, không owner read; sau Done phục hồi trên F411.
- [x] Sửa race ACK/FIN sau detach; 20 inspect bằng extension liên tiếp không thêm delay đạt.
- [x] Build strict/analyzer; host production monitor + parser/guard thật extension với 19 phản hồi, geometry F4, discovery, mô hình F1/F4 và 19 bài family đạt. Artifact, checksum và `validation.json`: `.cache/firmware-0.8.1/`.
- [x] Nạp COM9/hash verify; compliance ICD v1.3 thật trên F411 và đối chiếu console/monitor/raw UID/map đạt.
- [x] Guard UID/signature sai trước load; backup/nạp/verify/reset/hardware breakpoint; hai phiên debug/core; 1.133 mẫu Live Watch gần 60 s, client thật 49 mẫu/3 s đạt.
- [x] 100 reconnect mỗi dịch vụ, TCP reset, idle 30 s, frame timeout, UDP unicast/broadcast đạt; trạng thái cuối idle/errors=0/recovery=0.
- [x] Offset 0x4000 nạp/verify/chạy được, giữ nguyên toàn bộ bootloader 16 KiB. Restore và đọc độc lập đủ 524.288 byte khớp gốc, SHA-256 `5ccd2e3ab5d705784cd11a3cee931637a27cbd243ec0a50b422d7f7263f0f9fb`.
- [ ] Đổi target/tháo nối vật lý, hồi quy F1 và các biến thể khác; soak 2 giờ, low-power F4 và UI hai IDE.
- [ ] Đồng bộ guard register của extension cho F72/F73, H7A/B và L1 theo biến thể; bảng family chung chưa đủ. WB0/H7RS/layout chưa biết hiện chặn nạp rõ ràng.

### 0.8.2 — Chuyển phiên điều khiển và sleep F4 trên F401

- [x] Tái hiện race Check → Scan (2/10), Scan → Inspect (0/10) trên 0.8.1; mở rộng handoff có giới hạn cho phiên chưa attach. Mỗi chuỗi và Inspect → Inspect đạt 10/10 trên 0.8.2, không delay phía extension; giữ một owner.
- [x] F401 DEV_ID `0x433`, UID `002300273138511739363432`: factory Flash 384 KiB, SRAM chính 96 KiB; map/UID/console/GDB thống nhất, đọc được biên RAM.
- [x] Tái hiện ACK/zero SRAM khi F401 debug/WFI; mở guard sleep trước/sau batch cho F1/F4, cả AP attach và AP0 độc lập; identity ngủ không công bố signature/UID giả.
- [x] WFI/WFE khi attach: PPB còn đọc được, SRAM batch trả busy, không mẫu 0 giả, counter vẫn chạy. Sau detach: mode fixture được đối chiếu, đọc 42/41 mẫu đúng và counter tiến; không yêu cầu quan sát S_SLEEP khi debug đã tắt.
- [x] Harness F4 lấy geometry từ probe trước khi link fixture/stack; chọn sector ownership từ map. F401 dùng `0x08040000..0x08060000`, không lấy sector F411.
- [x] Backup gốc đủ 393.216 byte trước ghi, gắn UID/SHA-256. Có nhánh restore all-FF: kiểm identity, erase đúng map/signature, đọc đủ bytes, rồi backup extension độc lập để so lại.
- [x] Build strict/analyzer, nạp app COM9/hash verify; host contract/geometry/model/discovery/Live Watch và 19 bài family inspector đạt.
- [x] Workflow flash/verify/reset, guard UID/signature, flash ownership, hai phiên debug, target metadata và Live Watch đồng thời gần 60 s đạt trên F401.
- [x] Chốt đủ 17 mục: 100 reconnect mỗi dịch vụ, TCP reset/idle/frame timeout, 5 compliance thật, UDP unicast/broadcast; offset giữ đủ 16 KiB đầu. Restore đủ 393.216 byte khớp gốc/SHA-256; audit 12 manifest UID/identity/checksum đạt. Artifact và [validation.json](.cache/firmware-0.8.2/validation.json) nằm tại `.cache/firmware-0.8.2/`; cuối phiên errors=0/recovery=0, heap 174.724 byte.
- [x] Dùng gói VSIX 0.8.2 để nghiệm thu restore backup không bootable và toàn FF trên F401; giữ guard UID/dung lượng/checksum, compare-sections/readback, không reset-run ảnh không bootable. Đọc lại đủ 393.216 byte khớp gốc. Các harness mới dùng managed restore; bằng chứng cũ dùng erase fallback được giữ nguyên.
- [ ] Hồi quy F1/F411 trên bản mới, F4 hai bank và các biến thể khác; STOP/STANDBY, soak 2 giờ, gián đoạn vật lý và UI hai IDE.

## 5. Mốc nghiệm thu toàn dòng STM32F1/F4 — Kế hoạch 0.6.0 trước đây

**Mục tiêu người dùng chốt: dùng cho mọi nhánh STM32F1 và STM32F4 trước.** Thiết kế,
nhận dạng, memory map và thao tác debug/nạp tổ chức theo driver family, không cố định
một vài SKU. F103/F411/F401 là các target đã dùng để nghiệm thu; kết quả trên chúng không tự chứng
minh mọi biến thể. Các họ ST khác được rà coverage phần mềm ngay; mở rộng và lấp
khoảng trống driver sau nền kiểm thử cơ chế, không chờ có đủ board của từng SKU.

**Target hiện tại là F401:** DEV_ID `0x433`, factory Flash 384 KiB, SRAM chính 96 KiB;
mốc 0.8.2 đã nghiệm thu và khôi phục Flash gốc. F411CEU6 đã đạt ở 0.8.1 trước đó.
Chưa đóng ma trận phần cứng toàn dòng F4.

Backend hiện đã link 14 hàm probe ST, phủ 26 nhóm MCU/biến thể và miền M4 của MP15;
F1/F4 là phần đã có board thật, không phải toàn bộ phạm vi driver. Xem
[danh mục source/dispatch/ELF và khoảng trống](docs/STM32_SUPPORT.md).
Công cụ kiểm tra F1/F4 dùng `--family auto`
hoặc bộ lọc `f1`/`f4`, nhận tên driver/CPUID, đọc signature theo family và lấy geometry
qua GDB `qXfer:memory-map:read`. DEV_ID được ghi nhận thay vì làm whitelist cố định.
Model backend chưa nhận dạng hoặc geometry không phù hợp phải có lỗi và đường xử lý
rõ ràng. Trạng thái bên dưới mô tả bằng chứng, không giới hạn danh mục chip mục tiêu.

| Target | Bằng chứng hiện tại | Việc tiếp theo |
|---|---|---|
| F103C8, signature 64 KiB | Đã có luồng debug/nạp/verify/backup/restore và Live Watch trong phạm vi nêu trên | Dùng làm target hồi quy; hoàn thiện WFI và độ bền |
| F103 medium-density 128 KiB | Có nền driver/profile; chưa nghiệm thu chip 128 KiB thật | Kiểm tra nhận dạng, biên flash, backup/program/restore |
| F411CEU6, Black Pill | 0.8.1: signature 512 KiB, UID/map, debug/core, flash/verify/backup/restore, offset, Live Watch/reconnect/timeout đạt | Low-power, soak, UI hai IDE và gián đoạn vật lý |
| F401 đang cắm, nhóm D/E (`0x433`) | 0.8.4 + VSIX 0.8.3: factory 384 KiB, SRAM 96 KiB; map/AP, flash/debug/Live Watch, WFI/WFE, bàn giao ACK/FIN, reconnect/UDP, offset và restore đủ Flash gốc đạt | STOP/STANDBY, soak, UI và gián đoạn vật lý; không suy mã package đầy đủ từ tên backend |
| Các nhánh F1/F4 còn lại | Thuộc phạm vi thiết kế; driver đã có nhiều nhánh nhận dạng/geometry | Kiểm tra coverage driver, ngoại lệ silicon và ma trận nghiệm thu theo nhánh |
| Các nhóm ST khác | Driver/profile và giới hạn được ghi trong danh mục STM32; chưa có HIL | Phủ tự động theo controller/AP/security và hoàn thiện các năng lực thiếu; không đợi đủ từng SKU |

- [ ] Với mỗi nhóm cơ chế và target đại diện đang có: nhận dạng/UID/dung lượng →
  attach → RAM/thanh ghi → breakpoint, step/reset → backup → program/verify → restore
  → Live Watch và lỗi kết nối. Không đặt điều kiện phải có phần cứng của từng SKU.
- [x] Công cụ dùng chung F1/F4: auto-detect/bộ lọc family, signature theo dòng, geometry
  từ backend, đọc UID/RAM/flash và detach/đóng socket cả khi lỗi; 19 host tests đạt.
- [x] Cờ đối chiếu DEV_ID/flash/SRAM tùy chọn cho board đã biết, không tạo whitelist SKU;
  map RAM chỉ là dữ liệu driver báo, không tự coi là dung lượng vật lý đã kiểm chứng.
- [x] Nghiệm thu firmware/API, debug, nạp/verify/backup/restore, offset và Live Watch trên
  Black Pill F411CEU6 thật ở 0.8.1. Xem [hướng dẫn đấu nối](README.md#chuẩn-bị-black-pill-f411ceu6).
- [ ] Xác định giới hạn vùng đọc và trạng thái sleep theo target; mở rộng aperture
  Live Watch khi có yêu cầu và bằng chứng, không chỉ dựa vào profile trên PC.
- [ ] Rà toàn bộ nhánh F1/F4 của driver và các vùng SRAM/CCM lớn hơn aperture Live Watch
  hiện tại; giữ phần điều phối chung và quản lý ngoại lệ theo khả năng target.
- [x] Luồng managed flash/backup theo descriptor/family/geometry đồng bộ với VSIX 0.8.3;
  đã nghiệm thu F401 ở 0.8.4. Folder 04 do Gemini phụ trách, không sửa trong chat này.
- [ ] Đo tốc độ đọc/nạp và timing SWD theo từng mức clock có thể sử dụng.
- [x] Offset `0x4000` đã nghiệm thu trên F411/F401 với fixture giữ đủ 16 KiB đầu.
  Multiple image và bootloader ứng dụng thực tế khác vẫn cần coverage riêng.

### Chiến lược kiểm chứng khi số chip thử có hạn

Ưu tiên tiếp theo là lấp khoảng trống kiểm thử theo **cơ chế và trạng thái**, trước
khi mở rộng danh sách chip. Không dùng số lượng model đã cắm làm thước đo duy nhất.
Mỗi lỗi mới phải tạo được bài hồi quy cho phần mã chung hoặc nhánh driver liên quan.

Hai lỗi 0.8.2 cho thấy khoảng trống này: ACK/FIN là lỗi vòng đời phiên dùng chung,
không phụ thuộc F401; ACK/zero SRAM khi debug/sleep đã gặp trên F1 nhưng guard và
bài kiểm tra trước đó chưa bao phủ cùng tình huống trên F4. Lần thử F411 0.8.1 dùng
fixture busy loop, không có bằng chứng WFI/WFE. Đây chưa phải bằng chứng F401 cần
một thuật toán riêng hay một ngoại lệ theo SKU.

| Nhóm cơ chế | Phủ tự động không cần đủ chip | Vai trò phần cứng đại diện |
|---|---|---|
| Phiên GDB, TCP và quyền SWD | ACK/FIN, close/reset, reconnect tức thì, một owner, job hết hạn không chạy muộn; điều khiển thời điểm sự kiện | Xác minh RTOS/lwIP/GPIO thật trên probe; không cần đổi MCU cho từng ca transport |
| MEM-AP và trạng thái CPU | Backend giả mô phỏng run/halt/sleep/reset, attach/detach/flash; WAIT/FAULT, lỗi từng giao dịch, ACK nhưng dữ liệu bị gating, đổi trạng thái giữa batch | F103/F401 xác minh hiện tượng thực; thử cùng một bộ trạng thái trên các board đang có |
| Nhận dạng và geometry | Sinh tổ hợp DEV_ID/revision, UID, signature/map; alias/overlap/wrap, biên RAM/Flash, dữ liệu hợp lệ lẫn lỗi | Đối chiếu dữ liệu factory và biên thực trên vài cấu hình đại diện |
| Thuật toán Flash | Kiểm tra hàm production: page F1, sector F4, dung lượng cắt, bank/DB1M, offset; cấm erase/write vượt vùng đã xác nhận | Chọn đại diện theo nhánh controller/bank, không theo từng dung lượng hoặc mã package |
| Ngoại lệ silicon | Rà reference manual/errata theo nhóm và revision; thêm profile/quirk có nguồn và bài hồi quy khi thực sự cần | Xác minh ngoại lệ khi có đúng silicon; không suy rằng model chưa cắm đã được nghiệm thu |

**Phần đã có:** host test geometry F4 chạy hàm attach production trên 18 cấu hình,
trong đó đã có F401 384 KiB/96 KiB; host model/monitor/codec và inspector. Các bài này
không tự kiểm chứng được trình tự MEM-AP khi CPU đổi trạng thái hoặc race giữa task.

**Phần cần làm tiếp:**

- [x] Backend giả cho module MEM-AP production đầy đủ và exception BMD thật; **454 ca** cho F1/F4, AP attach/AP0, state/fault, timeout, identity và map/cache; không cần MCU thật.
- [x] Hồi quy sleep trước/trong/sau batch, debug bật/tắt, PPB so với SRAM/peripheral,
  query identity và phục hồi sau sleep. Dữ liệu 0 hợp lệ khi đang chạy phải vẫn được
  chấp nhận; không coi mọi số 0 là lỗi và không suy ACK đồng nghĩa dữ liệu đáng tin.
- [x] **53 ca** chạy hàm listener/owner/transport/mailbox production với thời điểm ACK/FIN và deadline được điều khiển; giữ một owner, job đã hủy không chạy muộn, flash/config lock và exception cleanup đạt.
- [ ] Sinh thêm tổ hợp/ca biên từ cấu trúc driver, kiểm tra invariant vùng nhớ và
  erase/write bằng mã production; tránh mock chỉ trả lại đúng dữ liệu mong muốn.
- [x] Một lệnh `tools/run_regression.py --build` gom host contract/geometry/model/MEM-AP/session/codec/inspector và audit ELF; dùng parser/guard của VSIX 0.8.2 đã ghi hash. **7 bản chèn lỗi** đều bị assertion bắt, không tính compile error là bắt lỗi. [Hướng dẫn](docs/REGRESSION.md).
- [ ] Chạy fixture đa trạng thái và bài hệ thống trên F103/F401/F411 đang có; chỉ tìm
  thêm phần cứng khi cần một nhánh cơ chế chưa được đại diện. Hai bank vẫn là khoảng
  trống nghiệm thu phần cứng hiện tại, dù đã có host coverage.

**Điều kiện chốt:** công bố coverage theo nhánh driver/cơ chế và ma trận model đã
thử cụ thể. Phân biệt khả năng do driver/host kiểm chứng, kết quả phần cứng thực tế,
và layout/chức năng chưa hỗ trợ. Danh sách board đã nghiệm thu không trở thành
whitelist khóa các chip khác có driver và geometry hợp lệ. Mô phỏng không thay thế
silicon thật; thiếu một board không có nghĩa phải trì hoãn toàn bộ nền dùng chung.

Danh mục rộng đã được rà source/dispatch/strong symbols: **26 nhóm MCU/biến thể +
M4 của MP15**, **26 profile UID family**. Mục tiêu mở tới toàn bộ dòng ST;
**N6 được bỏ qua** theo yêu cầu. UID/layout mới đã có cho U0/U3/L5/WB0/H7R/S,
WBA/WL3 và MP15. Firmware 0.8.4 thêm native controller WBA/WL3 với coverage host,
chưa có silicon HIL; MP15 chỉ đọc UID/debug
miền M4, các miền MPU/boot media khác và STM8/SWIM là các khoảng trống riêng.

### 0.8.3 — Bàn giao UID và geometry cho extension

- [x] Thêm 8 profile, chọn longest prefix và layout theo part/variant; UID64 của
  WB0/WL3 không đệm thành UID96, không đọc word thứ ba.
- [x] Descriptor địa chỉ/độ rộng/encoding, opt-in `identity-v1`; legacy chặn profile
  cần client mới, gồm các biến thể F72/H7A-B/L1 có guard địa chỉ/encoding khác.
- [x] 39 header ST ghim commit/hash, 468 ca monitor + 39 legacy, 500 kiểm tra guard;
  WB0 map/controller 20 tổ hợp; tổng 12 bản chèn lỗi được phát hiện; build gate đạt.
- [x] Sửa JSON vượt giới hạn console 511 ký tự/gói bằng chia gói; host mô phỏng
  giới hạn và bắt được mutant cắt JSON. Bản sửa đã nạp và F401 nhận đủ 648 byte.
- [x] [Bàn giao extension](docs/UID_PROFILE_PROTOCOL.md): parser/RSP/workflow,
  guard UID64/96 và signature, geometry/manifest, tương thích backup cũ và test.
- [x] Tích hợp đúng VSIX 0.8.3 có SHA-256 người dùng cung cấp; 506 guard checks,
  38 manifest v2 mở lại, 468 ca monitor + 39 legacy đạt; folder 04 giữ nguyên.
- [x] F401 qua metadata legacy/identity-v1, guard, nạp/verify/debug, WFI/WFE,
  Live Watch/Reset MCU/reconnect/UDP/offset; restore toàn Flash gốc khớp byte/SHA.
- [x] 20 chu kỳ Flash ownership: 200 read + 100 query bị chặn đúng; một BUSY sau Done
  được phân loại và phục hồi đúng UID. Restore nonbootable pattern/v2 và gốc v1 đạt;
  audit 20 manifest, cuối phiên errors=0/recoveries=0, heap 174.716 byte.
- [x] Native Flash WBA/WL3 được triển khai và kiểm thử host ở 0.8.4; xem phạm vi dưới.
- [ ] HIL WBA/WL3, security/đa lõi/MPU và SWIM; không dùng profile UID hoặc test host
  để đánh dấu các tính năng này đã nghiệm thu silicon.

### 0.8.4 — Controller mới và Live Watch theo map/AP

- [x] Native Flash WBA2/5/6 và WL3, đăng ký dispatch và strong symbols thật trong ELF;
  không sửa submodule. 15 header/8 file HAL ST ghim commit/SHA.
- [x] 1.432 ca toàn bộ driver production: geometry, erase/program, hai bank/swap,
  WRP/RDP/TZEN/ECC, timeout và fault/exception từng transaction; năm mutation bị bắt.
- [x] Live Watch dùng RAM map target; bản sao map/APSEL/CSW gắn UID64/96 sau detach,
  kiểm tra lại identity mỗi batch bus; hotplug cần inspect lại, không tự scan/halt.
- [x] 505 ca MEM-AP gồm AXI/DTCM/alias, AP1/2/3, security view, map lỗi, UID đổi,
  M4 H7/MP15 và sleep/PPB; chín mutation bị bắt. ADIv6 attached dùng backend, detached từ chối.
- [x] 36 ca callback H5/C5 cho sector biên hai bank, lỗi status/protection/bus và
  lock/program; hai mutation bị bắt. F4/WB0 geometry tiếp tục chạy trong gate.
- [x] Build strict/analyzer, audit 14 strong probe/26 profile UID và gate tổng với
  đúng VSIX 0.8.3 đạt; tổng 26 mutation compile được và bị assertion bắt.
- [x] 73 ca vòng đời phiên, gồm bàn giao ACK/FIN tối đa 200 ms, không chiếm phiên đang attach;
  mutation cửa sổ 50 ms cũ bị bắt.
- [x] Chốt nghiệm thu F401 trên đúng image 0.8.4 ngày 12/12, gồm retained-map bounds,
  bàn giao owner 79/100/125 ms và giới hạn 200 ms; khôi phục đủ Flash gốc khớp byte/SHA.
- [ ] Xác định RAM SKU WBA2/5 đầy đủ; hiện map công bố phần giao an toàn, có thể chặn ELF
  dùng stack/RAM cao của SKU lớn. Geometry vượt 128 page/bank bị chặn, không đoán.
- [ ] Mô hình NVM đầy đủ các controller cũ, security/TrustZone thực, nhiều lõi,
  detached ADIv6/multidrop; HIL theo cơ chế khi có board.

[Phạm vi controller](docs/CONTROLLERS.md) và [Live Watch map/AP](docs/LIVE_WATCH_MEMORY.md)
ghi giới hạn cụ thể. MPU/boot media và STM8/SWIM tách nhánh, N6 tiếp tục bỏ qua.

## 6. Công việc song song — UI và lưu trữ

- [ ] Thử đầy đủ encoder: xoay nhanh/chậm, dội, nhấn/giữ, Back, khởi động lại và lỗi OLED.
- [ ] Nối các lựa chọn SWD Settings còn là model UI với lệnh owner và NVS theo quyền
  sở hữu; thao tác xung đột phải báo bận khi host đang debug.
- [ ] Thử UI đồng thời GDB/Live Watch; đo ảnh hưởng lên độ trễ và watchdog.
- [ ] microSD: đọc/ghi/verify, đầy thẻ, thiếu/tháo/lắp thẻ, lỗi nguồn và chạy cùng debug;
  `MOUNTED` chỉ xác nhận mount, không đóng toàn bộ nghiệm thu lưu trữ.
- [ ] Chốt nhu cầu lưu ảnh STM32/nạp độc lập từ SD trước khi triển khai luồng sử dụng.
- [ ] OTA ESP32: thiết kế xác minh ảnh, đổi slot, rollback và giữ cấu hình NVS;
  hiện mới có dung lượng phân vùng dành sẵn.

## 7. Mốc 1.0.0 — Remote Debug qua Internet

- [ ] Chốt ICD remote với extension/relay: định danh probe, xác thực, framing,
  timeout và các kênh GDB/Live Watch.
- [ ] ESP32 mở kết nối outbound TLS/WSS tới relay; quản lý token/chứng thư và reconnect.
- [ ] Giữ một owner SWD và chính sách một phiên điều khiển khi đi qua relay.
- [ ] Thử mất mạng, độ trễ/băng thông khác nhau, hủy phiên và quyền truy cập thiết bị.
- [ ] Nghiệm thu hai mạng thực sự khác nhau; có số đo và quy trình phục hồi khi nạp lỗi.

**Điều kiện chốt:** đường PC ↔ relay ↔ ESP32 ↔ STM32 hoạt động có chứng thực và phục hồi
phiên được kiểm chứng. Transport LAN hiện tại chưa phải triển khai remote.

## 8. Hướng mở rộng sau các mốc chính

- [ ] MCUViewer acquisition: giao thức tương thích riêng, timestamp, buffer, báo mất
  mẫu và phối hợp với GDB; Live Watch NDJSON hiện tại không tự thay thế giao thức này.
- [ ] SWO/trace: thu tín hiệu trên phần cứng, giải mã/đệm và thống kê mất dữ liệu.
- [ ] USB/CMSIS-DAP: dùng chung quyền sở hữu SWD, chốt endpoint và khả năng host/IDE.
- [ ] Phối hợp dữ liệu cho plotter/RTT/RTOS khi có đặc tả; biểu đồ và giao diện PC
  thuộc folder 04, phần thu/truyền dữ liệu cần thiết thuộc folder 01.

Chưa gán phiên bản hoặc lịch cho các hướng này trước khi chốt yêu cầu và phần cứng thử.

## 9. Cách cập nhật roadmap

Sau mỗi thay đổi, ghi rõ phiên bản, model/board, phép thử, kết quả và giới hạn trước
khi đánh dấu hoàn thành. Cập nhật [README firmware](README.md) cùng roadmap này;
phối hợp ICD khi thay đổi giao thức với phía extension.

Log và ảnh backup cục bộ hiện nằm tại `.cache/firmware-0.4.0/` và
`.cache/firmware-0.5.0/` trong folder 01; các đường dẫn này không phải artifact được
commit. Giữ thông tin đăng nhập, token và ảnh backup ngoài Git. Bằng chứng bản 0.5.0
gồm `validation-final.json`, `live-watch.json`, `extension-final.json` và các log
build/flash/GDB/discovery; [README](README.md) giữ phần kết quả có thể đọc trong repo.
