# Firmware MAGIC DEBUGGER TOOL

**Tự viết firmware** · [13 bài thực hành từ project trống đến ứng dụng ESP32-S3](step_by_step/README.md)

**Đọc mã nguồn** · [Hướng dẫn lần theo một phiên debug và một lượt Live Watch](docs/DOC_MA_FIRMWARE.md)

Firmware LAN **0.9.0** cho ESP32-S3 đã nạp qua **COM9** ngày 12/12/2026.
Đã kiểm tra trên **NUCLEO-C562RE** cùng **VSIX 0.9.0 / ICD v1.4**,
SWD 400 kHz, không nối nRST. [Kết quả C562](docs/C5_0_9_0_ACCEPTANCE.md) ·
[Bản nạp](.cache/firmware-0.9.0/release-2026-12-12/stm32_wifi_probe-0.9.0.bin) ·
[Cách chạy](docs/REGRESSION.md).

Mốc trước **0.8.5** đã nạp qua **COM9**, qua host regression/build và
nghiệm thu trên **NUCLEO-H503RB không nối nRST**, sau đó hồi quy **F1 DEV_ID 0x410**
và **F411 DEV_ID 0x431**, nghiệm thu thêm **C5/C562 DEV_ID 0x44e** không nối nRST
trên cùng binary, với **VSIX 0.8.3 / ICD v1.4**,
ngày **12/12/2026**. Đã khôi phục Flash gốc từng board: H503 **131.072 byte**,
F1 **65.536 byte**, F411 và C562 mỗi board **524.288 byte**, đối chiếu byte/SHA-256 khớp.
Bằng chứng F401 trên image 0.8.4 được giữ riêng.
Chạy trên
**ESP32-S3 N16R8**, ESP-IDF **v6.1**, Black Magic Debug **v2.1.0**.
ESP32 làm probe nhận lệnh GDB qua Wi-Fi/TCP và giao tiếp với STM32 qua SWD.

Phần mềm điều khiển **trên PC** nằm riêng trong
[04_extension_for_vscode](../04_extension_for_vscode/README.md): sidebar VS Code,
workflow ARM GDB và quản lý phiên debug. Đây là nơi chỉnh thao tác máy tính;
`01_source` chứa firmware chạy trên ESP32.

Tiến độ, giới hạn đã kiểm chứng và các mốc firmware tiếp theo:
[Roadmap firmware ESP32-S3](ROADMAP.md).

## Firmware 0.8.5 — H503/C5 và hồi quy F1/F411

- Sửa Live Watch đọc vắt qua các node RAM liền nhau trong backend, gồm SRAM1/2
  và alias H503. Giữ chặn khoảng trống/overrun; áp dụng attached và sau đóng phiên GDB.
- Host: **573 MEM-AP**, **28 mutation** toàn gate; session/controller/UID/codec/
  geometry và build/inventory đạt. Không thêm ngoại lệ production riêng cho H503.
- H503: UID/map 128 KiB Flash + 32 KiB RAM, nạp/compare/readback đủ hai bank,
  erase/write ba sector đại diện, debug/reset qua SWD, WFI/WFE và alias RAM đạt.
- Live Watch cùng GDB: **1.169 mẫu / 59,953 s**, không halt; client VSIX 49 mẫu,
  100 reconnect/dịch vụ, timeout/discovery và restore Flash gốc đạt.
- Hồi quy F1 trên **cùng SHA binary**: 17 kiểm tra đạt, Live Watch 1.127 mẫu / gần
  60 s, WFI/WFE, 100 reconnect/dịch vụ, offset và restore đủ 64 KiB gốc.
  Chỉ mở rộng fixture/harness F1; không chỉnh mã hay nạp lại firmware probe.
- Hồi quy F411 cùng binary: 17 kiểm tra đạt, Live Watch 1.171 mẫu / gần 60 s,
  offset giữ nguyên 16 KiB đầu và restore đủ 512 KiB gốc. Có một timeout mở TCP
  2024 ở lượt reconnect đầu; recheck 100 lần/dịch vụ đạt, giữ log và theo dõi
  nguyên nhân. Không sửa firmware hay nới timeout để đạt bài thử.
- C5/C562: 13 kiểm tra đạt ngay lượt đầu; hai bank Flash 512 KiB, RAM/alias 128 KiB,
  reset qua SWD không nRST, WFI/WFE, Live Watch 1.160 mẫu / gần 60 s, 100 reconnect
  mỗi dịch vụ và restore đủ 512 KiB gốc. Chỉ tham số hóa harness/fixture M33,
  không sửa production hay nạp lại ESP32.

[Bản nạp 0.8.5](.cache/firmware-0.8.5/release-2026-12-12/stm32_wifi_probe-0.8.5.bin),
[hash/artifact](.cache/firmware-0.8.5/release-2026-12-12/artifact.json),
[báo cáo H503](docs/H503_0_8_5_ACCEPTANCE.md), [hồi quy F1](docs/F1_0_8_5_REGRESSION.md)
[hồi quy F411](docs/F4_0_8_5_REGRESSION.md) và [nghiệm thu C5](docs/C5_0_8_5_ACCEPTANCE.md).

## Firmware 0.8.4 — bản LAN đã chốt trên F401

- Hoàn thiện MEM-AP theo RAM map/APSEL/CSW; sửa đường M4 H7/MP15 để không đọc
  DBGMCU F1/F4 sai family. Giữ context gắn UID sau detach, không tự scan/halt khi lấy mẫu.
- Native Flash WBA2/5/6 và WL3; WBA6 G/I dùng RAM theo factory density.
  [Phạm vi controller](docs/CONTROLLERS.md) ghi giới hạn WBA2/5 và các trạng thái bảo vệ.
- Host gate: **505 MEM-AP, 73 session, 1.432 WBA/WL3, 36 H5/C5**, cùng UID/guard/
  manifest/geometry/codec; **26 mutation** bị assertion phát hiện. WBA/WL3 chưa có HIL.
- F401 qua flash/verify/debug, WFI/WFE, Live Watch gần 60 s, 100 reconnect/dịch vụ,
  client VSIX, discovery, offset và restore đủ Flash gốc. Bàn giao owner 79/100/125 ms
  và giới hạn 200 ms được kiểm tra thật; RAM ngoài map trả null sau detach.
- GDB chuẩn vẫn dùng RSP và driver BMD. UID là metadata/guard cho luồng quản lý
  backup/restore của extension, không là bước cấp phép bổ sung trên đường vFlash.

[Bản nạp 0.8.4](.cache/firmware-0.8.4/release-2026-12-12/stm32_wifi_probe-0.8.4.bin),
[hash/artifact](.cache/firmware-0.8.4/release-2026-12-12/artifact.json) và
[báo cáo nghiệm thu](docs/FIRMWARE_0_8_4_ACCEPTANCE.md).
IP DHCP khi thử là `192.168.137.175`; dùng discovery/ID để tìm probe khi IP đổi.

## Bàn giao UID cho extension — firmware 0.8.3

Phần này lưu bằng chứng mốc 0.8.3. Trạng thái hiện tại xem đầu tài liệu.

[UID_PROFILE_PROTOCOL.md](docs/UID_PROFILE_PROTOCOL.md) ghi danh sách chip/layout,
địa chỉ và độ rộng UID/size, schema `identity`, lệnh `magic_info identity-v1`,
guard, thay đổi backup/restore và checklist test để bên extension làm tiếp.

[Nghiệm thu firmware 0.8.3](docs/FIRMWARE_0_8_3_ACCEPTANCE.md) ghi bản nạp,
hash VSIX, kết quả theo cơ chế, bằng chứng phần cứng và các giới hạn còn lại.

- Thêm U0/U3/L5/H7R/S/WB0, WBA/WL3 và UID-only MP15: **26 profile UID** tổng cộng.
  WB0/WL3 là **UID64, 16 hex**; các profile còn lại dùng UID96, 24 hex.
- Đối chiếu **39 header ST** ghim commit/hash: **468 ca monitor + 39 phản hồi legacy**,
  **500 kiểm tra tham chiếu, 506 kiểm tra guard của VSIX**, **38 manifest v2 mở lại**,
  20 tổ hợp WB0 geometry; tổng **12 bản chèn lỗi**
  của các bộ hồi quy bị assertion phát hiện. Đã sửa Flash base WB0 về `0x10040000`.
- Profile cần metadata mặc định chặn client cũ bằng `identity_metadata_client_required`.
  Extension 0.8.3 đã nhập descriptor/UID64, guard và backup v2; client 0.8.2 vẫn
  bị chặn ở các profile cần descriptor mới.
  WBA/WL3 chưa có native Flash driver tại mốc 0.8.3, đã bổ sung ở 0.8.4;
  MP15 không có internal Flash. **N6 bỏ qua**.
- Trên F401: JSON **648 byte** nhận đủ qua nhiều gói console; legacy và `identity-v1`
  khớp raw UID/signature/map. Guard sai UID/dung lượng chặn trước load; flash/debug,
  WFI/WFE, 1.154 mẫu Live Watch gần 60 s, 100 reconnect/dịch vụ, Reset MCU RSP,
  UDP unicast/broadcast và offset giữ đủ 16 KiB đầu đạt. Các profile mới ngoài
  F1/F4 vẫn chưa có HIL.
- Bài bổ sung **20 chu kỳ** Flash ownership đạt; restore ảnh nonbootable có pattern
  cuối Flash, restore backup v1 và audit **20 manifest** đạt. F401 đã về Flash gốc
  toàn FF; cuối phiên `errors=0`, `recoveries=0`, heap **174.716 byte**.

## Kiểm chứng hệ thống với extension 0.8.2

Đã dùng **đúng gói `magic-debugger-tool-0.8.2.vsix`**, SHA-256
`e2933cf331a6abe60c3f7855860b07a322782ee95a6355f93feedb371b24342e`.
Service/bridge/ARM GDB trong gói đã restore ảnh không bootable và ảnh toàn FF trên
F401, đọc lại đủ **393.216 byte** khớp bản gốc; giữ guard UID/dung lượng/checksum,
không reset-run ảnh không bootable. Không còn cần nhánh erase thủ công để restore
chip trống trong harness mới. Kết quả: `.cache/system-regression/f401-restore/`.

Ưu tiên kiểm thử theo cơ chế đã triển khai: **454 ca MEM-AP**, **53 ca vòng đời phiên**,
12 bản chèn lỗi đều bị phát hiện, 25 phản hồi baseline qua parser/guard của VSIX,
geometry F4/model/codec/inspector và build gate đạt. Hướng dẫn chạy và giới hạn:
[Bộ hồi quy production](docs/REGRESSION.md).

```powershell
# Từ 01_source, không truy cập chip thật.
.\.tooling\python-env\Scripts\python.exe .\tools\run_regression.py --cc C:/MinGW/bin/gcc.exe --build
```

Phạm vi tích hợp rộng hơn hai họ đã có board thật: ELF hiện có **12 hàm probe ST**
đăng ký và link mạnh, phủ **24 nhóm MCU/biến thể** cùng miền Cortex-M4 của MP15;
**26 profile UID family**. L4/L4+, H7/H7R/S và WB/WB0 được tách hàng trong cách đếm.
Đây là số nhánh driver hiện diện, không phải 24 nhóm đã nghiệm thu đầy đủ.
[Danh mục STM32 theo driver/UID/tính năng/phần cứng](docs/STM32_SUPPORT.md) ghi rõ
các nhóm đã tích hợp, managed flash còn bị chặn, giới hạn Live Watch và nhóm còn thiếu.
Không giới hạn sản phẩm vào danh sách F103/F401/F411 đã cắm thử.

## Firmware 0.8.2 — chuyển phiên và sleep F4; tương thích extension 0.8.2

Ngày 11/12/2026, dùng F401 đang cắm: DEV_ID `0x433` (nhóm D/E), revision `0x1001`,
CPUID `0x410fc241`, UID `002300273138511739363432`. Factory signature **384 KiB**,
map SRAM chính **96 KiB**, đã đọc được cả biên cuối RAM. Tên backend `STM32F401E`
là tên nhóm driver, không dùng để suy mã package đầy đủ hoặc ép dung lượng 512 KiB.

- Sửa race ACK/FIN ở phiên chưa attach. Trên 0.8.1, Check → Scan chỉ đạt 2/10 và
  Scan → Inspect 0/10 trước `ECONNRESET`; Inspect → Inspect đạt 10/10. Bản 0.8.2
  đạt 10/10 mỗi chuỗi, không thêm delay ở extension, và 20 inspect liên tiếp đạt.
  Listener chờ owner tối đa 50 ms rồi chỉ nhận khi slot đã nhả; client giữ phiên
  điều khiển vẫn bị từ chối. Không chuyển socket/backend sang owner thứ hai.
- Tái hiện F401 đang debug/WFI: SWD ACK nhưng SRAM trả 0 giả. Mở rộng kiểm tra
  sleep trước/sau batch từ F1 sang F4, cả AP đang attach và AP0 độc lập. PPB vẫn
  đọc được; batch có SRAM/peripheral bị ảnh hưởng trả `SWD_BUSY`. Query identity
  trả `SLEEP`, signature `UNREAD`; không công bố UID/dung lượng giả, không đánh thức
  hoặc halt CPU để lấy mẫu.
- Fixture lấy dung lượng Flash/RAM từ probe rồi mới link stack, thay các giả định
  512 KiB/128 KiB của harness F411. Flash F401 kết thúc tại `0x08060000`, RAM tại
  `0x20018000`; sector cuối dùng thử là `0x08040000..0x08060000`, không dùng địa chỉ
  sector cuối F411. Firmware vẫn theo driver family, không thêm whitelist SKU.
- Trên F401/HSI 16 MHz/SysTick 1 ms: WFI và WFE khi attach lần lượt có 56 và 52
  batch bị chặn, không nhận dữ liệu SRAM giả; counter vẫn tăng. Sau detach, cùng
  chế độ fixture xác nhận qua word điều khiển, đọc độc lập 42/41 mẫu đúng. Không
  đòi S_SLEEP còn quan sát được khi debug tắt. Đây là sleep thường, chưa nghiệm thu
  STOP/STANDBY hoặc suy rộng thành kết quả mọi F4.

Lượt nghiệm thu firmware ban đầu gọi service/bridge/GDB và client thật của extension
0.8.1; bằng chứng giữ tại `.cache/firmware-0.8.2/`. Harness
[test_extension_f4.cjs](tools/test_extension_f4.cjs) hiện dùng managed restore 0.8.2,
output mặc định `.cache/system-regression/f4-acceptance/`.
Hướng dẫn fixture và bảo vệ backup: [fixture F4](tests/fixtures/stm32f411/README.md).

**Vòng firmware ban đầu với extension 0.8.1 đạt đủ 17 mục:** build fixture, chuyển phiên, guard, flash ownership,
debug/core, metadata, sleep, Live Watch, diagnostics, transport, client, discovery,
offset và restore. Workflow thực hiện backup → load → compare-sections → readback
→ reset/hardware breakpoint. Guard UID/signature sai dừng trước load.

| Bằng chứng trên F401 | Kết quả |
|---|---|
| GDB + Live Watch | 1.093 mẫu / 59,938 s; uptime tăng 59.139 ms; RTT mean 30,981 ms, max 250 ms |
| Flash owner | 10 Live read + 5 query busy, owner read không tăng trong flash mode; Done phục hồi |
| Reconnect/timeout | 100 GDB + 100 Live Watch; TCP reset, idle 30 s, partial/slow/oversized frame đạt |
| Client extension thật | 5 compliance PASS; 48 mẫu / 2.972 ms, counter tăng 2.929 ms, CPU không halt |
| Offset `0x4000` | Nạp/verify/chạy đạt; toàn bộ 16 KiB đầu giữ nguyên |
| Khôi phục | Đọc lại đủ **393.216 byte** khớp từng byte và SHA-256 bản gốc toàn FF |
| Audit backup | 12 manifest cùng UID/identity, đủ dung lượng, checksum hợp lệ |
| Trạng thái cuối | STA `192.168.137.250`, GDB/Live idle, OLED online, SD mounted; errors=0, recovery=0, heap 174.724 byte |

Bản nạp đã chốt: `.cache/firmware-0.8.2/stm32_wifi_probe-0.8.2.bin`, **1.088.480 byte**,
SHA-256 `1ca61aeeb9c9da8c432449776efe0ccbb66f1027af4f6891fa812a6876ef7fc1`.
Báo cáo: [validation.json](.cache/firmware-0.8.2/validation.json),
[trạng thái cuối](.cache/firmware-0.8.2/final-diag.json),
[state/backup gốc](.cache/firmware-0.8.2/f4-acceptance/state.json).
SHA-256 Flash F401 đã khôi phục:
`c97fce784428a2e10cd6d4ef97ccc756f2e4c1b146a9b9dc5415d4e3e245b70a`.

**Lịch sử nghiệm thu với extension 0.8.1:** `backupImage()` khi đó từ chối ảnh toàn FF.
Lần nghiệm thu cũ dùng [restore_blank_f4.py](tools/restore_blank_f4.py) với guard
UID/SHA-256 và đọc lại đủ bank; bằng chứng cũ giữ nguyên tại `.cache/firmware-0.8.2/`.
**Đã giải quyết bằng extension 0.8.2:** harness hiện dùng managed restore cho cả ảnh
không bootable/trống; nghiệm thu mới nằm tại `.cache/system-regression/`. Các thay đổi
trong công việc này nằm ở folder 01; folder 04 được đọc và lấy gói VSIX để kiểm thử.

## Firmware 0.8.1 — ICD v1.3; đã nghiệm thu trên F411

Đã đọc release 0.8.1 và [ICD v1.3](../04_extension_for_vscode/docs/FIRMWARE_ICD.md)
trong folder 04. Mọi thay đổi tích hợp thuộc folder 01. Đã build, nạp app ESP32 qua
COM9 và xác minh hash; nghiệm thu bằng service/bridge/ARM GDB/client thật của extension.
Target là Black Pill F411CEU6, DEV_ID `0x431`, signature 512 KiB,
UID chuẩn `004e002d4731500420313348`. RAM 128 KiB là geometry backend báo.

- Thêm platform monitor command `magic_info`, trả đúng một dòng `MAGIC_INFO_V1 {JSON}`
  dài tối đa 1024 byte qua các gói `O`, kết thúc bằng `OK` của BMD. Dùng ngay socket
  GDB đang attach; mỗi lần gọi đọc lại target hiện tại, không dùng cache identity.
- Phản hồi có `attached`, driver/family, CPUID/DBGMCU, `flash_map_kib`,
  `flash_signature_kib`, `flash_usable_kib`, `map_valid`, `can_flash`, `uid_status`,
  `uid_format`, UID và lỗi. Chưa attach/đang flash, lỗi đọc, map/signature không hợp lệ,
  STM32 lỗi UID hoặc thiếu callback xóa/ghi đều công bố trạng thái chặn nạp.
- Hai tầng: driver generic Cortex-M có map và callback flash hợp lệ có thể báo
  `can_flash=true`, `uid_status=unsupported`; STM32 phải có profile/signature/UID hợp lệ.
  Không suy thêm driver hoặc khả năng nạp cho chip backend chưa hỗ trợ.
- Map lấy từ danh sách vùng của backend sau attach. Kiểm tra giới hạn, wrap/overlap,
  blocksize và callback; đếm vùng flash chính liên tục, không cộng trùng alias.
  Signature vượt map bị từ chối; map lớn hơn signature được chặn theo signature.
- Console `target`, `monitor uid`, `magic_info` và công cụ kiểm tra dùng UID chuẩn
  **`stm32-u32-words-hex`**: 24 hex chữ thường, `W0||W1||W2`. UID toàn 0/FF bị từ chối.
  Bytes UID trong API nội bộ vẫn là bytes đọc từ phần cứng, chỉ chuẩn hóa khi biểu diễn.
- Kiểm tra kết quả lỗi của **từng** giao dịch đọc; không dùng scalar helper làm mất
  fault trước khi kiểm tra. Áp dụng cả factory capacity/option register của geometry F4.
- Live Watch và console query trả `SWD_BUSY` trong toàn bộ flash mode, kể cả khoảng
  trống giữa các gói `vFlash*`; chỉ nhận lại sau `vFlashDone`. Job hết hạn không chạy muộn.
- Sửa race reconnect sau `D`: listener có cửa sổ chờ 50 ms cho owner dọn ACK/FIN,
  chỉ nhận phiên mới khi slot cũ thực sự nhả. Phiên đang điều khiển vẫn giữ một owner.
- Discovery và `magic_info` thêm caps `memory-map`, `magic-info`; `live-watch` chỉ được
  công bố khi service đã khởi động thành công. Giữ ba cổng 2022/2023/2024.
- Bộ chọn register theo 18 family trong ICD, gồm C0/C5/H5; UID đọc bằng ba giao dịch
  word 32-bit căn hàng, flash size bằng halfword 16-bit. Có nhánh riêng F72/F73,
  H7A/B và L1 theo part/category. Đây là bảng metadata cho driver đã nhận dạng được,
  không phải bằng chứng nghiệm thu phần cứng/nạp cho 18 họ chip.

**Host/build đạt:** strict warnings/GCC analyzer; production monitor/codec với parser
và guard thật extension trên 19 phản hồi; 18 family profile và biến thể; map
alias/overlap/wrap; lỗi đọc có dữ liệu khác 0; UID không hợp lệ; 18 cấu hình geometry
F4 chạy hàm attach production; discovery, mô hình F1/F4 và 19 bài family inspector.

**Nghiệm thu firmware/API trên F411 thật đạt:**

| Bài kiểm tra | Bằng chứng |
|---|---|
| Phiên GDB liên tiếp | 20 inspect qua extension, không thêm delay; UID/identity giữ đúng |
| Guard trước ghi | UID sai và signature sai đều dừng trước `load` |
| Flash/verify/reset | Workflow thật backup → load → compare-sections → đọc lại → hardware breakpoint/reset đạt |
| Quyền SWD trong flash mode | 10 Live Watch read và 5 console query trả busy; owner read không tăng; sau Done đọc lại được |
| Debug/core | Hai phiên đọc/thanh ghi/step/hardware breakpoint/continue-interrupt/detach đạt |
| GDB chạy cùng Live Watch | 1.133 mẫu / 59,937 s; counter tăng 59.564 ms; RTT trung bình 24,508 ms, tối đa 203 ms |
| Phục hồi/timeout | 100 reconnect mỗi dịch vụ, TCP reset, idle Live Watch 30 s, gói dở/nhỏ giọt/quá dài và pause GDB đạt |
| Client/ICD thật | 5 mục compliance đạt; client Live Watch 49 mẫu / 2.994 ms, uptime tăng 2.977 ms, CPU không halt |
| Discovery | UDP unicast/broadcast, datagram lỗi và busy/idle đạt |
| Bootloader offset | Nạp/verify/chạy tại `0x4000`; toàn bộ 16 KiB đầu giữ nguyên byte |
| Restore | Đọc lại toàn bộ **524.288 byte** khớp backup gốc; SHA-256 `5ccd2e3ab5d705784cd11a3cee931637a27cbd243ec0a50b422d7f7263f0f9fb` |
| Trạng thái cuối | GDB/Live Watch idle, OLED online, SD mounted, errors=0, backend recovery=0; heap free 174.776 byte |

Fixture chỉ dùng tạm để có counter biết trước; firmware gốc F411 đã được khôi phục.
Hướng dẫn tái lập và cơ chế backup/restore bắt buộc:
[fixture F411](tests/fixtures/stm32f411/README.md).

Bản nghiệm thu: `.cache/firmware-0.8.1/stm32_wifi_probe-0.8.1.bin`,
**1.088.400 byte**, SHA-256
`90928cd40730906d2cc341b7c5a941c7cd0e5738df7bf6ff8b48334d413a777a`.
Log, `validation.json`, 19 fixture JSON và ảnh 0.5.4 trước cập nhật nằm trong
`.cache/firmware-0.8.1/`. Báo cáo/backup mạch thật nằm trong `f411-acceptance/`.

Chạy lại host contract (không truy cập board):

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_magic_info_host.py --cc C:/MinGW/bin/gcc.exe
```

Đối chiếu query/UID/CPUID/DBGMCU/signature/map bằng `test_probe_target.py --family f4
--exercise-gdb`; bài này chỉ đọc/debug. Vòng nghiệm thu có ghi dùng
`test_extension_f411.cjs`, xác minh backup gốc trước và restore trong `finally`.
Phép so GDB–Live Watch dùng byte dữ liệu, chấp nhận cả hex RSP hoa và NDJSON thường.

Các nhóm STM32 khác mới có host coverage; F1 chưa được cắm lại sau thay đổi 0.8.1.
WFI/WFE trên F401 được bổ sung ở 0.8.2 phía trên. Chưa nghiệm thu phiên 2 giờ,
gián đoạn điện/mạng/target vật lý, low-power F411, STOP/STANDBY hay UI F5 trên hai IDE.
ARM GDB và workflow extension thật đã được thử; không suy thành nghiệm thu UI.

**Điểm cần đồng bộ với bên extension trước khi công bố rộng:** bảng fallback/guard
0.8.1 đang có địa chỉ chung theo family; F72/F73 dùng UID/size `0x1ff07a10/0x1ff07a22`,
H7A/B (`part=0x480`) dùng `0x08fff800/0x08fff80c`, L1 đổi địa chỉ và cách giải mã size
theo category. Firmware đã tách các nhánh này, nhưng guard đọc trực tiếp của extension
cũng cần theo biến thể hoặc metadata tương ứng. WB0/H7RS và layout chưa biết hiện trả
unsupported, chặn nạp. Folder 04 không được sửa trong lần nâng cấp/nghiệm thu này.

## Firmware 0.5.4 — Nhận dạng dòng F4; đã chốt bản nạp

Ngày **10/12/2026**, người dùng chuyển target sang **Black Pill F411CEU6** và yêu cầu
dừng ở bước chốt bản nạp. Firmware cuối đã build, nạp app qua **COM9** và được esptool
xác nhận hash; console sau nạp đọc được:

```text
TARGET_INFO result=OK family=STM32F4 group=F411 cpuid=0x410fc241 idcode=0x10006431 dev=0x431 rev=0x1000 flash_kib=512 signature=VALID uid=2d004e000450314748333120
```

- Mô hình nhận dạng Cortex-M4 + DEV_ID bao phủ 10 nhóm: `0x413` F405/407/415/417,
  `0x419` F427/429/437/439, `0x423` F401 B/C, `0x433` F401 D/E, `0x458` F410,
  `0x431` F411, `0x441` F412, `0x463` F413/423, `0x421` F446 và `0x434` F469/479.
  Alias `0x411` của F40x revision A được phân biệt với F2 bằng Cortex-M4; raw ID/revision
  vẫn được giữ. Không suy đầy đủ part number/package hoặc RAM từ signature flash.
- Lệnh `target` đọc flash size tại `0x1fff7a22`, UID tại `0x1fff7a10` qua cùng SWD owner.
  Host test F1 tiếp tục chạy; guard sleep đặc thù F1 vẫn theo chính sách của 0.5.3.
- Adapter build tạo bản driver F4 tích hợp trong thư mục build, kiểm tra từng anchor
  đúng một lần và dừng cấu hình nếu upstream thay đổi. Submodule được giữ nguyên.
  Sau halt, map dùng factory flash size; signature lỗi làm attach thất bại. Dung lượng
  hợp lệ phải kết thúc đúng biên sector (64 KiB hoặc bội 128 KiB, tối đa 2 MiB).
  F4 hai bank dùng dung lượng thật; với chip 1 MiB, `DB1M=1` chọn hai bank.
  Thuật toán ghi/xóa, sector và RAM/CCM tiếp tục theo driver.
- Cleanup scan-only đã mở rộng sang F4. Cửa sổ Live Watch SRAM mở tới `0x20050000`
  để bao phủ các nhóm có 320 KiB; cửa sổ này không chứng minh chip nào cũng có 320 KiB.
- Công cụ nhận dạng/query, Live Watch và bài client extension dùng chung F1/F4.
  Chỉ kiểm tra uptime khi có địa chỉ counter đã biết: `test_live_watch.py --require-uptime`
  hoặc đối số địa chỉ cuối của `test_extension_live_watch.cjs`.

Tham chiếu [RM0383](https://www.st.com/resource/en/reference_manual/rm0383-stm32f411xce-advanced-armbased-32bit-mcus-stmicroelectronics.pdf),
[DEV_ID trong UM1725](https://www.st.com/resource/en/user_manual/dm00105879-stm32cube-hal-and-lowlayer-drivers-api-reference-manual-stmicroelectronics.pdf),
[ES0182](https://www.st.com/resource/en/errata_sheet/dm00037591.pdf) và
[RM0386](https://www.st.com/resource/en/reference_manual/dm00127514-stm32f469xx-and-stm32f479xx-advanced-arm-based-32-bit-mcus-stmicroelectronics.pdf).

**Bằng chứng tại bước chốt bản nạp:** build strict/GCC analyzer đạt; host model F1/F4,
19 bài family, codec Live Watch và hàm attach production với 18 cấu hình dung lượng/bank
đạt. Trước lần siết kiểm tra signature cuối, F411 đã đạt query lặp/tranh chấp owner,
UID/map 512 KiB và hai phiên debug/core ở 400 kHz. Sau lần nạp cuối đã xác nhận lại
`target`, trạng thái idle, OLED online, SD mounted và errors=0. Mẫu đầu/cuối flash STM32
khớp baseline; đợt này không nạp/xóa flash hoặc ghi RAM STM32.

Chưa chạy đầy đủ hồi quy Live Watch/reconnect/timeout/extension trên ảnh cuối; chưa
nghiệm thu nạp/verify/restore F411, sleep/Stop/Standby F4 hoặc các nhóm F4 khác trên mạch.
F1 chưa được cắm lại để hồi quy phần cứng. Các mục này tiếp tục nằm trong roadmap.

Bản chốt: `.cache/firmware-0.5.4/stm32_wifi_probe-0.5.4.bin`, **1.082.816 byte**, SHA-256
`120b0c18a1f1fba6eb3437f5281db721c8c1e18a1bbbaf33d7907a79e0cdd516`.
Log, ảnh 0.5.3 để quay lại và `validation.json` cùng nằm trong `.cache/firmware-0.5.4/`.

## Firmware 0.5.3 — Nhận dạng dòng F1 và flash map theo signature

Ở mốc 0.5.3, ưu tiên là toàn dòng **STM32F1**, dùng con F1 đang cắm để nghiệm thu trước
khi chuyển sang F4. Mô hình trong `probe_debug/port/probe_target_model.*` nhận dạng
Cortex-M3 + DEV_ID theo các nhóm, không yêu cầu chọn một vài SKU:

| DEV_ID | Nhóm báo bởi probe |
|---|---|
| `0x412` | `LOW` |
| `0x410` | `MEDIUM` |
| `0x414` | `HIGH` |
| `0x430` | `XL` |
| `0x418` | `CONNECTIVITY` |
| `0x420` | `VALUE_LOW_MEDIUM` |
| `0x428` | `VALUE_HIGH` |
| `0x29b` | `COMPATIBLE_MEDIUM`, nhánh CS-compatible của BMD; không gán nhãn STM32 chính hãng |

Các nhóm ST dựa trên [RM0008](https://www.st.com/resource/en/reference_manual/rm0008-stm32f103xx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf)
và [RM0041](https://www.st.com/resource/en/reference_manual/cd00246267-stm32f100xx-advanced-armbased-32bit-mcus-stmicroelectronics.pdf).
Một DEV_ID có thể dùng chung giữa các model, nên probe không đoán đầy đủ mã linh
kiện, package hoặc dung lượng RAM từ mỗi ID. UID là dữ liệu signature đọc được,
không tự chứng minh nguồn gốc chip.

Lệnh console mới **`target`** đọc CPUID, IDCODE/DEV_ID/revision, nhóm F1, flash size
và UID 96-bit qua task SWD owner, không scan/halt/reset hoặc ghi bộ nhớ target:

```text
target
TARGET_INFO result=OK family=STM32F1 group=MEDIUM cpuid=0x411fc231 idcode=0x00006410 dev=0x410 rev=0x0000 flash_kib=64 signature=VALID uid=...
```

- Query dùng chung mailbox với Live Watch, cùng thời hạn nhận job 10 ms và chính
  sách không chạy muộn khi hủy. Console không gọi backend hoặc GPIO trực tiếp.
- Khi GDB chiếm bus trả `SWD_BUSY`; khi chưa có target trong phiên GDB trả
  `NO_TARGET`. Khi F1 đang sleep/debug trả `SLEEP`, `signature=UNREAD`, tránh công bố
  flash size/UID giả. Core/family khác báo `OTHER`, không đọc signature F1 của nó.
- Query identity không tính thành frame/read/owner timing của kênh Live Watch.
- Cleanup scan và guard sleep trước/sau batch được áp dụng bảo thủ cho tất cả nhóm
  F1 đã nhận dạng. Hiện tượng zero khi WFI được đo trên F103; các nhóm F1 khác vẫn
  cần nghiệm thu thực tế, có thể bỏ mẫu bảo thủ khi sleep.

**Sửa lỗi map vượt dung lượng:** baseline trên chip đang cắm đọc signature 64 KiB,
nhưng backend báo flash 128 KiB. Sau GDB attach, khi core đã halt và chưa vào flash
mode, adapter đọc signature rồi chỉ thu hẹp các vùng flash tới dung lượng thực;
không mở rộng map, giữ blocksize/driver ghi và xử lý cả hai bank XL. RAM map vẫn là
dữ liệu backend báo, không được suy thành dung lượng vật lý đã kiểm chứng. Upstream
BMD không bị sửa. Khi signature không đọc/kiểm tra được, có cảnh báo map chưa refine;
công cụ family vẫn đối chiếu signature/map trước bước đọc tiếp theo.

Ảnh 0.5.3 đã build với strict warnings/GCC analyzer và nạp COM9, esptool hash verify.
Host test production C bao phủ các nhóm/revision, signature và giới hạn một/hai bank;
bài mạch đối chiếu query/GDB, UID, tranh chấp mailbox và trạng thái sleep đạt trên F1
medium-density 64 KiB đang cắm. Chưa suy từ một chip sang nghiệm thu phần cứng cả dòng.
Nghiệm thu trên F103 medium-density, signature **64 KiB**, ngày **10/12/2026**:

| Bài kiểm tra | Kết quả |
|---|---|
| Nhận dạng trên probe | 25 query lặp, UID/CPUID/DEV_ID/flash khớp GDB; query đồng thời Live Watch và tranh chấp GDB đạt |
| Debug và memory map | Hai phiên đọc/thanh ghi/step/hardware breakpoint/continue/detach đạt; flash map 128 → 64 KiB |
| Live Watch khi GDB chạy | 551 mẫu trong 29,984 s; uptime tăng 29.934 ms; RTT trung bình 31,209 ms, tối đa 94 ms |
| Phục hồi dịch vụ | 100 reconnect GDB và 100 reconnect Live Watch; counter nhất quán, không recovery backend |
| Giới hạn transport | Gói đầu/gói dở/nhỏ giọt/quá dài, giữ phiên GDB đã kết nối và pause target đều đạt |
| Client extension hiện có | Compliance đạt; 43 mẫu trong 2.948 ms, uptime tăng tương ứng; UDP unicast/broadcast đạt |
| Trạng thái cuối | Firmware 0.5.3, GDB/Live Watch idle, OLED online, SD mounted, errors=0 |

Hash các mẫu đầu/cuối flash STM32 khớp baseline; đợt này không nạp/xóa flash hay reset
STM32 và không tính là nghiệm thu lại thuật toán nạp. Các nhóm F1 khác mới có bằng
chứng host; còn cần phần cứng để nghiệm thu, đặc biệt geometry/bank và nạp/restore.
Phiên chạy 2 giờ, toàn bộ thao tác IDE F5 và F4 vẫn chưa nghiệm thu trong đợt này.

Baseline, log và bản tổng hợp `validation.json` nằm ở `.cache/firmware-0.5.3/`.
Artifact `build-vscode/stm32_wifi_probe.bin` có **1.081.792 byte**, SHA-256
`48d0e329480ab1ff97edcefa6a597fef592cc81aad629dc6622c3c1a842f72f6`.
Chạy lại bài nhận dạng bằng:

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_probe_target.py <probe-ip> --serial COM9 --exercise-gdb --report .cache/firmware-0.5.3/probe-target.json
```

`--exercise-gdb` chủ động attach/pause/continue/interrupt rồi detach, không nạp flash
hoặc RAM. Bỏ cờ này để chỉ thử query độc lập và tranh chấp với Live Watch. Backend
GDB F4 vẫn được biên dịch, nhưng lệnh `target` mới và ưu tiên nghiệm thu lần này là F1.

## Firmware 0.5.2 — Giới hạn chờ transport và dọn phiên

Bản này xử lý hai trường hợp đã đo trên 0.5.1: socket GDB chưa gửi gói đầu vẫn giữ
probe bận sau 6 giây, và dòng Live Watch gửi nhỏ giọt vẫn giữ client sau 6 giây.

- GDB phải gửi một gói RSP hoàn chỉnh trong thời gian
  `CONFIG_PROBE_GDB_CONNECT_TIMEOUT_MS`, mặc định **5000 ms** sau khi owner nhận socket.
- Khi bắt đầu nhận gói RSP hoặc dòng NDJSON, thời gian ghép gói tối đa là
  `CONFIG_PROBE_FRAME_TIMEOUT_MS`, mặc định **5000 ms**. Gửi thêm byte không gia hạn;
  dòng quá dài thiếu newline cũng chịu giới hạn này.
- Hai cấu hình có miền 1000..60000 ms. Kiểm tra diễn ra tại các ranh giới chờ socket;
  Live Watch có thể cần thêm tối đa khoảng một chu kỳ recv 1 giây để nhận ra hết hạn.
- Sau gói GDB đầu hợp lệ, phiên được phép idle/pause lâu. Giới hạn ghép gói kết thúc
  trước khi backend xử lý lệnh, nên không áp timeout 5 giây lên thuật toán nạp flash
  hay thời gian chạy/dừng của target. TCP keepalive tiếp tục kiểm tra peer mất liên lạc.
- Live Watch hoàn thành dòng thì xóa deadline; idle timeout 30 giây của bản trước vẫn
  áp dụng khi không có đầu vào. Hết hạn frame đóng socket, không trả dữ liệu của dòng dở.
- `diag` bổ sung `protocol_timeouts` cho từng dịch vụ, tách khỏi `io_errors` và
  `idle_timeouts`. Gói chưa hoàn thành không tính thành frame/read đã xử lý.
- Dọn phiên F103 chỉ gọi detach bổ sung khi còn trạng thái debug/DBGMCU từ scan.
  Nếu lệnh detach trước đó đã dọn sạch, không lặp thêm chuỗi halt/resume khi đóng socket.
  Counter `DIAG_GDB scan_releases` đếm những lần dọn trạng thái scan thực sự thành công.

Đường lấy mẫu Live Watch, quyền sở hữu SWD, ICD v1.1 và ba cổng 2022/2023/2024 tiếp tục
theo bản trước. Giới hạn F103/WFI vẫn áp dụng. Artifact 0.5.1 trước cập nhật và log
0.5.2 nằm trong `.cache/firmware-0.5.2/`; các thay đổi lần này chỉ thuộc `01_source`.

Nghiệm thu timeout trên COM9/F103 ngày **10/12/2026**: socket GDB im lặng được đóng sau
5,015 s; gói GDB thiếu checksum sau 5,000 s; dòng Live Watch nhỏ giọt sau 5,625 s;
dòng quá dài thiếu newline sau 5,297 s. Phiên GDB đã kết nối và target đang pause
đều giữ được qua khoảng chờ 6,2 s. Scan-only được dọn một lần; explicit detach
không bị gọi lặp. Có thể chạy lại bằng:

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_transport_limits.py 192.168.137.218 --exercise-target --report .cache/firmware-0.5.2/transport-limits.json
```

`--exercise-target` chủ động scan/attach/pause/đọc và detach F103, không nạp flash/RAM.
Bài thử yêu cầu cấu hình timeout mặc định và không có debugger/serial client khác.

Kiểm tra tải trên cùng ảnh 0.5.2: **3.431 mẫu trong 179,922 s** khi CPU đang chạy với
GDB, uptime tăng **179.956 ms**; RTT trung bình **25,834 ms**, lớn nhất **171 ms**.
Không quan sát `S_HALT` trong mẫu; fixture đã được khôi phục toàn bộ thanh ghi và
đọc độc lập hoạt động lại sau detach. Hai snapshot đang tải cách nhau khoảng 92 s
có heap 173.664 rồi 174.084 byte, không tăng backend recovery/protocol timeout.
Bài 100 reconnect mỗi dịch vụ giữ cùng heap rảnh **175.720 byte** trước/sau.

Log và report gồm `transport-limits.json`, `diagnostics.json`, `live-watch-soak.json`
và `soak-snapshots.jsonl` tại cache 0.5.2. Ảnh app 1.079.424 byte đã được esptool
xác minh hash. Đây là bài tải 3 phút, chưa đóng mục nghiệm thu 2 giờ hoặc thay thế
các ca mất Wi-Fi/DHCP/target thật và toàn bộ F5 qua IDE.

Sau bài tải, compliance bằng module thật extension đạt cả 4 mục; LiveWatchClient
nhận 48 mẫu/2,968 s, uptime tăng 2.968 ms. Hai phiên hồi quy F103 đạt đọc bộ nhớ,
step, breakpoint và run/interrupt; discovery unicast/broadcast đạt. Chi tiết ở
`extension.json`, `stm32-debug.log`, các log discovery và `validation.json`.

## Firmware 0.5.1 — Chẩn đoán Live Watch và phiên GDB

Lệnh console **`diag`** in snapshot bộ đếm từ lúc boot, kết thúc bằng `DIAG_END`:

| Nhóm | Nội dung |
|---|---|
| `DIAG` | Uptime, internal heap đang trống/thấp nhất từ boot/khối trống lớn nhất và phiên bản firmware |
| `DIAG_GDB` | Phiên mở/đóng, client bị từ chối, lỗi chuyển socket/lỗi I/O, exception đã phục hồi, packet và byte nhận/gửi |
| `DIAG_LIVE` | Listener ready, phiên mở/đóng/từ chối, lỗi I/O, idle timeout, số frame/ping/request sai/frame quá dài |
| `DIAG_READ` | Batch đọc thành công, SWD bận, bỏ mẫu do sleep, không có target, lỗi adapter, request đọc bị từ chối; vùng hợp lệ/null và số byte hợp lệ |
| `DIAG_TIME` | Thời gian cuối/trung bình/lớn nhất của read API, job owner và chờ owner; đơn vị microsecond |

Ví dụ từ console ESP32, không phải GDB monitor:

```text
status
diag
```

- Counter lưu RAM, reset khi khởi động lại và bão hòa ở `UINT64_MAX`; đọc `diag` không
  reset số liệu, không gửi job SWD và không truy cập target.
- Component `probe_diagnostics` sao chép snapshot dưới spinlock ngắn; console/heap
  và I/O chạy sau khi nhả lock. Các điểm cập nhật nằm ngoài vòng tạo xung SWD.
- `reads = ok + busy + sleep + no_target + fault + bad_request`.
  `frames = pings + invalid + reads`; `oversized` là một phần của `invalid`.
- `ok` đếm batch có phản hồi dữ liệu, kể cả batch có vùng `null`; số vùng/byte hợp lệ
  được đếm riêng. `null` có thể do vùng ngoài aperture, lỗi hoặc hết ngân sách đọc.
- `busy` là tranh chấp/chưa nhận job; `sleep` là mẫu bỏ qua do giới hạn F103/WFI.
  Hai nhóm phản hồi cùng `SWD_BUSY` trên mạng nhưng được tách để chẩn đoán.
- Frame được tính khi xử lý xong, trước encode/send; số liệu này không chứng minh
  PC đã nhận phản hồi. EOF đóng bình thường, TCP reset/lỗi I/O và idle timeout được
  ghi nhận riêng. Socket chuyển queue thất bại không tính thành phiên đã mở.
- Thời gian read API gồm chờ/lập lịch và công việc owner; thời gian owner gồm cả
  khởi tạo DP/AP nếu cần. Thời gian chờ chỉ tính job owner đã chạy; job bị hủy/bận
  không tăng `owner_calls`. Encode, socket send và độ trễ Wi-Fi không nằm trong các
  số đo này; đo RTT từ PC để đối chiếu phần truyền mạng.
- Snapshot nhất quán tại thời điểm copy. Khi job đang chạy, số owner job hoàn tất có
  thể tạm đi trước kết quả read mà worker chưa ghi nhận. Uptime/heap/ready được đọc
  riêng sau snapshot, không phải một giao dịch nguyên tử với các counter.

Giao thức ICD v1.1 và ba cổng mặc định vẫn dùng như bản 0.5.0. Discovery/console và
monitor `version` báo **0.5.1**. Giới hạn F103 `WFI` và phạm vi chip đã nghiệm thu
vẫn được ghi trong phần 0.5.0 bên dưới. Artifact 0.5.0 trước cập nhật, log build/flash
và báo cáo lần này nằm tại `.cache/firmware-0.5.1/`.

Nghiệm thu **10/12/2026**, ESP32-S3 COM9, STA `192.168.137.218`, F103C8 64 KiB,
SWD cấu hình 400 kHz:

| Kiểm tra bản 0.5.1 | Kết quả |
|---|---|
| Build/nạp app | Đạt GNU17, strict warnings, GCC analyzer và esptool hash verify; app 1.078.912 byte |
| Host diagnostics production | Đạt phân loại kết quả, bão hòa và snapshot đồng thời khi hai writer cập nhật 20.000 lượt |
| Delta counter trên mạch | Đạt frame lỗi/quá dài, ping, valid/null/byte, client bị từ chối; đọc `diag` không sinh job target |
| Hủy job bận | Đạt; `busy` tăng, `owner_calls` không tăng và không thực hiện muộn; `NO_TARGET` được đếm riêng |
| Reconnect transport | 100 phiên GDB và 100 phiên Live Watch mở/đóng đúng; gồm FIN giữa gói RSP, không tăng recovery hoặc lỗi I/O |
| TCP reset và idle | Reset mỗi dịch vụ tăng đúng counter I/O và nhả phiên; timeout Live Watch 30 giây được đếm riêng |
| Live Watch với GDB/F103 | Đạt batch tối đa, scan cleanup, WFI guard và khôi phục thanh ghi fixture; 59 mẫu/2,985 s, uptime tăng 3.016 ms |
| Module thật extension 0.5.0 | Compliance đạt 4 mục; LiveWatchClient nhận 48 mẫu/2,957 s, uptime tăng 2.955 ms |
| Hồi quy debug và discovery | Hai phiên F103 đạt đọc/step/breakpoint/continue/detach; UDP unicast/broadcast và busy đạt |

Heap nội bộ tại snapshot rảnh trước/sau 100 reconnect mỗi dịch vụ đều là
**176.164 byte**; đây là số đo của bài thử ngắn, chưa thay cho phiên dài. Trạng thái
cuối: firmware 0.5.1, GDB idle, OLED online, SD mounted, target errors 0.
Lỗi I/O do hai TCP reset cố ý vẫn được giữ trong counter tới reboot.

Chưa thử phiên 2 giờ, mất Wi-Fi/AP/DHCP thật, gián đoạn target/nạp flash, toàn bộ F5
với bản mới hoặc chip khác. Giới hạn WFI đã biết vẫn áp dụng. Báo cáo cục bộ:
`validation.json`, `diagnostics.json`, `live-watch.json`, `extension.json` và log
GDB/discovery trong thư mục cache của bản 0.5.1.

## Firmware 0.5.0 — Live Watch và ICD v1.1

Firmware bổ sung kênh **TCP 2024** (`CONFIG_PROBE_LIVE_WATCH_PORT`) theo
[ICD v1.1 của extension](../04_extension_for_vscode/docs/FIRMWARE_ICD.md).
Discovery UDP 2023 vẫn dùng `proto: 1`; thêm `caps: ["swd", "connect-rst"]` và chỉ
thêm `"live-watch"`/`liveWatchPort` khi listener TCP đã khởi động thành công.
Console `status` và monitor `version` báo phiên bản app **0.5.0**.

- Kênh Live Watch nhận JSON theo dòng (`\n`), tối đa 4096 byte/dòng, hỗ trợ `ping` và
  `read`. Một batch có 1..32 vùng, mỗi vùng 1..256 byte, tổng tối đa 1024 byte.
- Parser có giới hạn, không cấp phát heap hoặc đệ quy; chấp nhận thứ tự khóa khác nhau,
  từ chối khóa lạ/trùng, chuỗi tên khóa/op có escape, số âm/thực và địa chỉ bị wrap.
- Task network core 0 chỉ xử lý framing và JSON. Job gồm dữ liệu inline được sao chép
  vào mailbox; **chỉ task SWD core 1** thực hiện thao tác DP/AP. Không thêm task thứ hai
  gọi backend BMD hoặc GPIO SWD.
- Job chưa được owner nhận trong 10 ms bị hủy và trả `SWD_BUSY`, không thực thi muộn.
  Job đã nhận được hoàn tất trước khi mailbox được tái sử dụng. Owner chỉ nhận job ở
  ranh giới an toàn giữa các thao tác GDB, không chen vào thuật toán flash hay step.
- Đường độc lập khởi tạo **DP/AP0 của ADIv5 single-drop**, không gọi `swd_scan`, attach,
  halt, reset hoặc ghi bộ nhớ target. Khi đã attach GDB, dùng AP của target đang chọn.
- Phản hồi giữ đúng thứ tự vùng đọc, hex little-endian; vùng không truy cập được hoặc
  hết ngân sách batch 500 ms trả `null`. Tần số lấy mẫu thực tế phụ thuộc clock SWD,
  kích thước batch và mạng; mức 1..20 Hz do extension điều phối.
- Read aperture hiện giới hạn SRAM `0x20000000..0x2003ffff`, CCM
  `0x10000000..0x1000ffff`, peripheral `0x40000000..0x5fffffff` và Cortex-M system
  `0xe0000000..0xe00fffff`. Không ghi dữ liệu vào bất kỳ vùng nào qua kênh này.

**Giới hạn F103 khi debug và WFI:** trên F103 medium-density đã thử, khi CPU sleep và
GDB đang giữ debug enable, SRAM/APB có thể trả ACK nhưng dữ liệu bằng 0. Firmware kiểm
tra trạng thái sleep trước/sau batch và trả `SWD_BUSY` cho vùng system-bus không sẵn
sàng, giữ lại giá trị cũ trên extension. Không tạm halt hoặc đánh thức CPU để lấy mẫu.
Đọc độc lập sau detach vẫn hoạt động với ứng dụng WFI; đọc đồng thời GDB được kiểm tra
riêng khi CPU không sleep. Các dòng chip và chế độ low-power khác cần nghiệm thu riêng.
Khi đóng phiên chỉ scan F103, adapter gọi detach chuẩn của driver để dọn cả DBGMCU,
DEMCR và debug enable. Scan/detach là thao tác GDB có thể tạm dừng core; đường lấy mẫu
Live Watch không gọi chúng. Guard sleep cũng áp dụng cho đường đọc độc lập nếu target
vẫn giữ cấu hình debug/sleep.

Mã mới nằm trong `components/probe_live_watch/`, `probe_debug/port/probe_mem_ap.*` và
mailbox trong `probe_debug.c`. mDNS, remote relay và plotter không thuộc bản firmware này.
Bản sao firmware 0.4.0 trước cập nhật và log 0.5.0 nằm trong `.cache/firmware-0.5.0/`.

Nghiệm thu **09/12/2026**, ESP32-S3 COM9, STA `192.168.137.163`, STM32F103
medium-density 64 KiB, SWD 400 kHz:

| Kiểm tra bản 0.5.0 | Kết quả |
|---|---|
| Build SDK/toolchain đã ghim | Đạt strict warnings/GCC analyzer; app 1.076.112 byte, còn 74% slot 4 MiB |
| Nạp riêng app | Đạt COM9, esptool xác minh hash; giữ bảng phân vùng và NVS |
| Codec production trên host | Đạt parser, mutation, biên 32 vùng/1024 byte và contract discovery với parser thật folder 04 |
| TCP Live Watch trên mạch | Đạt frame chia/gộp/quá dài, phục hồi sau request sai, batch tối đa và từ chối client thứ hai |
| Lấy mẫu độc lập | 39 mẫu/1,953 s, uptime tăng 1.988 ms; CPU không halt |
| Đóng phiên chỉ scan | Dữ liệu SRAM và uptime tiếp tục đúng sau khi dọn phiên GDB |
| GDB và Live Watch đồng thời | 58 mẫu/2,953 s khi CPU hoạt động, uptime tăng 2.962 ms; fixture được khôi phục toàn bộ thanh ghi |
| GDB đang xử lý lệnh | `SWD_BUSY` sau khoảng 16 ms; đọc lại thành công khi owner rảnh |
| Fixture WFI khi GDB giữ debug | `SWD_BUSY`, xác nhận `S_SLEEP=1`, `S_HALT=0`; không xuất số 0 giả |
| Module thật extension 0.5.0 | ICD compliance đạt cả 4 mục; LiveWatchClient nhận 46 mẫu/3,005 s, SRAM/CPUID đúng và uptime tăng 3.067 ms |
| Hồi quy GDB/SWD | Hai phiên đạt scan/attach, đọc lặp flash/RAM, single-step, breakpoint phần cứng, continue/interrupt và detach |
| UDP discovery trên mạch | Đạt unicast/broadcast, bỏ qua gói sai, `idle → busy → idle` và quảng bá đúng Live Watch |

Tốc độ 20 Hz là mức yêu cầu từ client; số mẫu thực tế phụ thuộc mạng và SWD.
Chưa nghiệm thu F5 qua Extension Host hoặc các họ STM32 khác. Báo cáo chi tiết nằm
trong `live-watch.json`, `extension-final.json` và các log cùng thư mục cache nêu trên.

## Firmware 0.4.0 — tương thích extension 0.4.0

Component `probe_discovery` trả lời giao thức **MAGIC LAN Discovery v1** để sidebar
**Discover LAN Probes** của extension tìm probe và tìm lại IP sau khi DHCP đổi.

- ESP32 nhận đúng 17 byte `MAGIC_DISCOVER_V1` tại UDP **2023**
  (`CONFIG_PROBE_DISCOVERY_PORT`), rồi trả JSON unicast về IP/cổng nguồn.
- `id` là `magic-` cộng đủ 12 chữ số hex của MAC eFuse gốc, ví dụ
  `magic-aca7042e2164`; ID giữ nguyên qua reboot và khi đổi AP/STA/IP.
- Reply tối đa 512 byte, gồm `proto`, `id`, `name`, `port`, `fw`, `mode`, `busy`;
  chỉ có `rssi` khi STA đang kết nối router. Không truyền SSID hoặc mật khẩu.
- `busy` đọc cùng atomic reservation với GDB và cấu hình Wi-Fi, bao gồm thời gian
  socket đang chờ task SWD nhận. Discovery vẫn trả lời khi probe đang bận.
- Task UDP chạy trên core 0, không scan/attach, không giữ khóa và không truy cập SWD.
  GDB/SWD vẫn do owner core 1 xử lý; TCP GDB mặc định là **2022**.
- Phiên bản app là `0.4.0`; console `status` có `fw=0.4.0`, còn monitor `version`
  giữ phiên bản Black Magic Debug và bổ sung `MAGIC-0.4.0`.

mDNS là phần bổ trợ chưa triển khai; discovery hiện dùng UDP IPv4. Mạng chặn
broadcast vẫn cần nhập IP thủ công. Firmware đáp ứng giao thức của extension;
phần tích hợp trên PC vẫn nằm trong dự án folder 04.

Khi bảng phân vùng trên mạch đã khớp [partitions.csv](partitions.csv), cập nhật riêng app:

```powershell
.\tools\dev.ps1 build
.\tools\dev.ps1 -p COM9 -b 460800 app-flash
```

App nằm tại `0x20000`; `app-flash` không ghi lại bootloader, partition table, NVS,
hai vùng ảnh STM32 hoặc FAT nội bộ. Bản sao trước cập nhật và log kiểm chứng cục bộ
được lưu trong `.cache/firmware-0.4.0/`, không đưa vào Git.

Nghiệm thu ngày **09/12/2026** trên ESP32-S3 COM9, MAC `ac:a7:04:2e:21:64`,
STA `192.168.137.163`, nối STM32F103 medium-density 64 KiB:

| Kiểm tra | Kết quả |
|---|---|
| Build Debug bằng SDK/toolchain đã ghim | Đạt; warnings nghiêm ngặt và GCC analyzer bật, app 1.070.384 byte |
| Codec C và parser thật của extension 0.4.0 | Đạt request sai, biên buffer, ID đủ MAC, busy/RSSI và giới hạn trường |
| Nạp app qua COM9 | Đạt, esptool xác minh hash; console báo `fw=0.4.0`, OLED ONLINE, SD MOUNTED |
| UDP trên mạch thật | Đạt unicast/broadcast, bỏ qua gói sai, trả lời khi GDB bận và trở lại idle sau disconnect |
| Module thật của extension | Đạt broadcast discovery, RSP check/scan và tìm lại probe theo ID từ endpoint giả lập không truy cập được |
| Hồi quy SWD | Hai phiên scan/attach, nhận dạng/thanh ghi và đọc lặp flash/RAM đạt ở 400 kHz, sau đó detach |

Lần này chưa thử router thực sự cấp lại IP, chưa nghiệm thu F5 qua Extension Host,
chưa thử đường AP riêng hay chip STM32 khác. Kiểm thử SWD chỉ đọc, không nạp lại STM32.

## Bắt đầu trong VS Code

Từ thư mục `01_source`, mở workspace bằng:

```powershell
..\open-vscode.ps1
```

Script mở [esp32-probe.code-workspace](../esp32-probe.code-workspace) bằng profile riêng
**ESP32 Probe**, đồng thời chuẩn bị đường dẫn SDK cho extension. Các extension được
khuyến nghị là ESP-IDF, C/C++ và CMake syntax.

- `Ctrl+Shift+B`: build firmware Debug.
- `Terminal → Run Task → ESP32: Flash`: nạp qua USB, cổng mặc định COM9.
- `ESP32: Monitor`: mở console; `Ctrl+]` để thoát và nhả COM trước lần nạp tiếp theo.
- `F5`: build, nạp và debug **ESP32 probe** qua USB-JTAG. Debug ứng dụng **STM32** dùng
  ARM GDB/Cortex-Debug qua TCP 2022, xem [hướng dẫn STM32](../02_document/12_vscode_debug.md).

Các lệnh bên dưới đều chạy tại thư mục `01_source`:

```powershell
.\tools\dev.ps1 build
.\tools\dev.ps1 -p COM9 -b 460800 flash
.\tools\dev.ps1 -p COM9 monitor --no-reset
```

Để dùng trực tiếp `idf.py` trong PowerShell hiện tại:

```powershell
. .\tools\terminal.ps1
idf.py build
idf.py -p COM9 monitor --no-reset
```

Dấu chấm đầu dòng là thao tác dot-source. Script này nạp toolchain cục bộ và định nghĩa
`idf.py` gọi qua `dev.ps1`, nên vẫn dùng đúng cấu hình `build-vscode`. Khi có dấu nhắc
`PS ...>` là đang ở PowerShell; lệnh firmware như `status` chỉ gõ bên trong monitor.

## Cây thư mục

```text
01_source/
├── main/
│   ├── main.c                    # app_main(): ghép và khởi động các dịch vụ
│   └── CMakeLists.txt            # Dependency của entry point
├── components/
│   ├── probe_board/              # Profile N16R8, pin map/Kconfig, kiểm tra phần cứng
│   ├── probe_bmd/                # Build adapter và shim cho Black Magic Debug
│   ├── probe_debug/              # TCP/GDB, task sở hữu SWD và port phần cứng
│   ├── probe_network/            # Wi-Fi AP/STA, lưu profile router trong NVS
│   ├── probe_discovery/          # UDP LAN Discovery v1, ID eFuse và trạng thái busy
│   ├── probe_live_watch/         # TCP NDJSON, codec có giới hạn và mailbox đọc MEM-AP
│   ├── probe_diagnostics/        # Counter/timing GDB và Live Watch, snapshot có khóa ngắn
│   ├── probe_wifi_setup/         # Web điện thoại, scan Wi-Fi, provision, Ping router
│   ├── probe_local_ui/           # Điều phối UI, model menu và lưu OLED % vào NVS
│   ├── probe_oled/               # SH1106 I2C, framebuffer, font và startup animation
│   ├── probe_encoder/            # Poll GPIO/nút, decoder xoay độc lập
│   ├── probe_console/            # Lệnh chẩn đoán/cấu hình qua serial
│   ├── probe_state/              # Snapshot trạng thái dùng chung giữa các task
│   └── probe_sd/                 # SPI2, microSD/FAT, API và mutex truy cập thẻ
├── external/
│   └── blackmagic/               # Git submodule backend BMD v2.1.0
├── cmake/
│   └── project_options.cmake     # C17/GNU17, warnings, -Werror, GCC analyzer
├── tests/                        # Bài thử host, SDK stubs và kiểm thử trang web
├── tools/                        # Setup, môi trường, build và script kiểm thử
├── tooling/                      # Dependency/constraints được quản lý bằng Git
├── .tooling/                     # SDK submodule, Python, compiler và công cụ cục bộ
├── .cache/                       # Log, host-test executable, backup; không commit
├── build-vscode/                 # Build Debug dùng trong VS Code; được sinh tự động
├── build/                        # Build CLI riêng; được sinh tự động
├── CMakeLists.txt                # Project, phiên bản firmware, kiểm tra SDK/target
├── partitions.csv                # Bố cục flash 16 MiB
├── sdkconfig.defaults            # Cấu hình nền của firmware
├── sdkconfig.vscode.defaults     # Overlay Debug và console USB native
└── tooling.lock.json             # Commit SDK/BMD và phiên bản bộ công cụ được ghim
```

Trong mỗi component, `include/` chứa API công khai; header cạnh file `.c` hoặc trong
`port/` là nội bộ. CMake của component khai báo source cần biên dịch và các dependency.

## Muốn chỉnh gì thì mở file nào?

| Phần cần chỉnh | File chính | Vai trò |
|---|---|---|
| Thứ tự khởi động, chính sách lỗi | [main/main.c](main/main.c) | Gọi các dịch vụ từ `app_main()` |
| Thống kê phiên, lỗi và timing | [probe_diagnostics.c](components/probe_diagnostics/probe_diagnostics.c) | Counter từ boot và snapshot; lệnh `diag` nằm trong `probe_console.c` |
| Trang menu, tiêu đề, dòng chọn, Back, preset | [probe_ui_settings.c](components/probe_local_ui/probe_ui_settings.c), [header](components/probe_local_ui/probe_ui_settings.h) | Model thuần C; xử lý input và tạo tám dòng chữ |
| Nhận encoder, lịch vẽ, gọi dịch vụ từ UI | [probe_local_ui.c](components/probe_local_ui/probe_local_ui.c) | Task sở hữu màn hình; nối model với phần cứng/NVS/mạng |
| Lưu/đọc mức OLED | [probe_ui_preferences.c](components/probe_local_ui/probe_ui_preferences.c) | NVS namespace `probe_ui`, khóa u8 `oled_pct` |
| Driver màn hình, vị trí pixel, animation | [probe_oled.c](components/probe_oled/probe_oled.c) | SH1106, truyền page I2C, vẽ chữ/startup và contrast |
| Font | [font8x8_basic_tr.h](components/probe_oled/font8x8_basic_tr.h) | Bảng font 8×8, 128 glyph |
| Encoder/nút: GPIO, polling | [probe_encoder.c](components/probe_encoder/probe_encoder.c) | Đọc chân và đưa sự kiện vào queue |
| Encoder: giải mã xoay/debounce | [probe_encoder_decode.c](components/probe_encoder/probe_encoder_decode.c) | Logic độc lập SDK, có thể kiểm thử host |
| AP, STA, kết nối lại và profile router | [probe_network.c](components/probe_network/probe_network.c) | Driver Wi-Fi và namespace NVS `probe_wifi` |
| Nội dung trang cấu hình điện thoại | [wifi_portal.html](components/probe_wifi_setup/wifi_portal.html) | HTML/CSS/JavaScript nhúng, giao diện tiếng Anh |
| HTTP API, scan, lưu mạng, Ping | [probe_wifi_setup.c](components/probe_wifi_setup/probe_wifi_setup.c) | HTTP trên AP, worker cấu hình và trạng thái bất đồng bộ |
| Decode form/escape JSON | [probe_wifi_form.c](components/probe_wifi_setup/probe_wifi_form.c) | Logic có giới hạn kích thước, kiểm thử host |
| Thêm lệnh serial | [probe_console.c](components/probe_console/probe_console.c) | Parse lệnh và gọi API của component tương ứng |
| Dịch vụ GDB, session và queue | [probe_debug.c](components/probe_debug/probe_debug.c) | Listener TCP và task sở hữu phiên debug |
| Timing/GPIO giao dịch SWD | [probe_swd.c](components/probe_debug/port/probe_swd.c) | Port SWD trên ESP32, chỉ được owner gọi |
| Cầu nối backend BMD | [probe_platform.c](components/probe_debug/port/probe_platform.c), [probe_bmd](components/probe_bmd/) | Platform hooks và adapter build upstream |
| Trạng thái hiển thị/chẩn đoán | [probe_state.h](components/probe_state/include/probe_state.h), [probe_state.c](components/probe_state/probe_state.c) | API cập nhật/copy snapshot có đồng bộ |
| microSD | [probe_sd.c](components/probe_sd/probe_sd.c) | Mount/unmount, list/read/write có giới hạn |
| Pin mặc định, tính năng phần cứng | [Kconfig](components/probe_board/Kconfig), [sdkconfig.defaults](sdkconfig.defaults) | Kconfig cố định pin PCB; defaults chọn profile/tính năng |
| Dung lượng và địa chỉ flash | [partitions.csv](partitions.csv) | Phân vùng ESP32 và các vùng dữ liệu dành sẵn |

Ví dụ thêm một trang OLED: khai báo trạng thái/trang trong `probe_ui_settings.h`, xử lý
chọn/xoay/Back và render trong `probe_ui_settings.c`. Nếu trang cần dữ liệu thật, nối
snapshot/yêu cầu dịch vụ trong `probe_local_ui.c`. Driver `probe_oled.c` nhận các dòng
đã render, nên thay đổi nội dung menu thường nằm ở model.

## Luồng hoạt động

```mermaid
flowchart LR
    ENC["Encoder / SW"] --> UI["probe_local_ui / core 0"]
    UI <--> MODEL["probe_ui_settings / model menu"]
    UI --> OLED["probe_oled / SH1106"]
    UI <--> PREF["probe_ui_preferences / NVS"]
    UI --> WEB["probe_wifi_setup"]
    PHONE["Điện thoại / web"] <--> WEB
    WEB --> NET["probe_network / AP + STA"]
    PC["PC / ARM GDB qua Wi-Fi"] <--> TCP["TCP 2022 / listener core 0"]
    TCP --> OWNER["swd_owner / core 1"]
    OWNER <--> BMD["probe_bmd / Black Magic Debug"]
    BMD <--> SWD["probe_debug/port / SWD"]
    SWD <--> STM["STM32 target"]
```

Thứ tự trong `app_main()`:

1. Kiểm tra chip ESP32-S3 hai lõi, flash 16 MiB, PSRAM 8 MiB và pin PCB.
2. Khởi tạo NVS; lỗi hết trang/sai phiên bản đi qua nhánh phục hồi của application.
3. Khởi động AP/STA và đọc profile router đã lưu.
4. Khởi động SWD owner trên core 1 rồi listener GDB/TCP trên core 0.
5. Khởi động dịch vụ web cấu hình Wi-Fi.
6. Tạo queue/input encoder và task UI; UI đọc mức OLED từ NVS, chạy startup rồi Settings.
7. Thử mount microSD tại `/sdcard`.
8. Mở console serial.

UI, encoder, console và các dịch vụ điều phối chạy trên core 0. Một task `swd_owner`
ở core 1 sở hữu backend và giao dịch SWD. UI đọc snapshot qua `probe_state` hoặc API
dịch vụ; thao tác target đi qua dịch vụ debug. Khóa snapshot chỉ bảo vệ copy ngắn,
không giữ trong lúc truyền OLED/chờ I/O. Ghi NVS của OLED đợi giữ được quyền cấu hình
khi probe rảnh; có GDB thì ghi được hoãn đến sau phiên.

OLED/microSD thiếu hoặc lỗi được xử lý nonfatal. Lỗi khởi tạo web cũng không dừng
probe; các điều kiện nền bắt buộc được application kiểm tra riêng.

## Cấu hình, build và file sinh ra

| File/thư mục | Cách dùng |
|---|---|
| `sdkconfig.defaults` | Cấu hình nền được commit: N16R8, flash/PSRAM, pin và ngoại vi |
| `sdkconfig.vscode.defaults` | Overlay cho Debug và console USB native |
| `sdkconfig.vscode` | Cấu hình đã sinh của VS Code, không commit |
| `sdkconfig` | Cấu hình đã sinh của build CLI, không commit |
| `build-vscode/` | App/ELF, partition binary, compile database của Debug |
| `build/` | Kết quả của `tools/idf.ps1`, độc lập với `build-vscode` |
| `tooling.lock.json` | Ghim SDK/BMD và công cụ; thay dependency theo quy trình setup |

Luồng VS Code dùng `tools/dev.ps1`. Luồng CLI riêng dùng `tools/idf.ps1`; hai build
có cấu hình và đầu ra riêng. IntelliSense của workspace đọc
`build-vscode/compile_commands.json`, nên build/reconfigure sau khi đổi source/CMake.

```powershell
# Sau khi thêm file .c hoặc đổi CMake/Kconfig
.\tools\dev.ps1 reconfigure build

# Điều chỉnh cấu hình build đang dùng
.\tools\dev.ps1 menuconfig

# In bảng phân vùng
.\tools\dev.ps1 partition-table
```

Thêm `.c` vào `SRCS` trong CMakeLists của component. API dùng bên ngoài component đặt
trong `include/`; khai báo dependency công khai bằng `REQUIRES`, dependency nội bộ bằng
`PRIV_REQUIRES`. Không sửa các file sinh ra trong `build*/`.

Giá trị đã có trong `sdkconfig.vscode` có thể ưu tiên hơn defaults: sau khi thay defaults,
đối chiếu cấu hình thực tế bằng `menuconfig`/file đã sinh. Hướng dẫn môi trường và máy mới
nằm trong [Build và bộ công cụ](../02_document/02_build_and_tooling.md).

## Phần đang hoạt động và phần cần nối tiếp

| Hạng mục | Trạng thái source hiện tại |
|---|---|
| SH1106 128×64, font 8×8, xoay 180°, startup | Đã có driver và animation; menu 8 dòng × 16 ký tự |
| OLED % | Preview trực tiếp; nhấn chốt lưu NVS, boot khôi phục; 50% là dự phòng |
| WiFi config trên OLED | Header cách một hàng; STA/NONE, setup ON/OFF, IP/AP/PW cùng lề khi ON, Back |
| Khi không có STA | Hiện NONE, giữ web setup ON để cấu hình |
| Web điện thoại | Nhập router SSID/password, scan/chọn mạng, đọc trạng thái và Ping gateway |
| AP của probe | `MAGIC-PROBE`, mật khẩu `1234567890`, web tại `http://192.168.4.1` khi setup ON |
| GDB/TCP | TCP 2022; F103 đã qua scan/attach, đọc thanh ghi/bộ nhớ, step, hardware breakpoint, run/interrupt ở 400 kHz |
| LAN Discovery v1 | UDP 2023, ID MAC eFuse đầy đủ, firmware/mode/busy/RSSI cho extension 0.4.0 |
| Live Watch ICD v1.1 | TCP 2024, batch đọc MEM-AP, discovery caps, một owner SWD; xem giới hạn sleep ở trên |
| Ví dụ nạp STM32 | [PC13 blink](examples/stm32f103_pc13_blink/): đã load/verify qua Wi-Fi/SWD, chu kỳ 500 ms |
| SWD Settings | Freq kHz / NRST / Reset ms / SWO lưu ý định trong RAM; chưa áp dụng vào backend |
| Flash REMOTE/SDCARD, Target UART/I2C/SPI, Link BLE/ESP-NOW | Các lựa chọn UI; những backend/chế độ này chưa được triển khai tương ứng |
| microSD | Mount FAT và thao tác console; job nạp STM32 độc lập từ SD chưa triển khai |
| `fw_1`/`fw_2`, FAT nội bộ, OTA và coredump | Đã dành phân vùng; chưa có đầy đủ chức năng sử dụng các vùng này |

OLED dùng NVS namespace `probe_ui`, khóa `oled_pct` (u8). Chỉ chấp nhận mức
10/25/50/75/100; xoay và hủy không ghi flash. Profile router dùng namespace `probe_wifi`.
Các lựa chọn mode/SWD còn ở RAM. Hiệu ứng startup có chuỗi contrast riêng trước khi
áp dụng mức OLED đã khôi phục cho menu.

ARM GDB đã nạp/verify ví dụ F103 PC13 và dừng đúng `main` với source/symbols. Phiên VS Code
theo source/biến và các model STM32 khác còn cần nghiệm thu; xem
[bằng chứng tích hợp](../02_document/09_integration_validation.md).

## Phần cứng và flash

Pin GPIO theo PCB revision C:

| Nhóm | GPIO |
|---|---|
| SWDIO / SWCLK / SWO / nRST | 4 / 5 / 6 / 7 |
| OLED SDA / SCL | 8 / 9 |
| Encoder A / B / SW | 15 / 16 / 17 |
| microSD CS / MOSI / SCK / MISO / DETECT_N | 38 / 39 / 40 / 41 / 42 |
| USB D− / D+ | 19 / 20 |
| UART0 TX / RX | 43 / 44 |

GPIO được Kconfig cố định theo PCB. Đấu nối và giới hạn phần cứng xem
[Phần cứng và local UI](../02_document/05_hardware_and_local_ui.md).

Flash N16 được chia như sau; R8 là PSRAM riêng:

| Nhãn | Offset | Dung lượng | Vai trò |
|---|---:|---:|---|
| `nvs` | `0x009000` | 64 KiB | Profile và tham số lưu lâu dài |
| `phy_init` | `0x019000` | 8 KiB | Vùng PHY dành sẵn |
| `otadata` | `0x01B000` | 8 KiB | Metadata chọn slot ESP32 |
| `ota_1` | `0x020000` | 4 MiB | ESP32 app, subtype SDK ota_0 |
| `ota_2` | `0x420000` | 4 MiB | ESP32 app, subtype SDK ota_1 |
| `coredump` | `0x820000` | 256 KiB | Vùng dump lỗi dành sẵn |
| `fw_1` | `0x860000` | 2 MiB | Ảnh `.bin` STM32, data partition |
| `fw_2` | `0xA60000` | 2 MiB | Ảnh `.bin` STM32, data partition |
| `storage` | `0xC60000` | 3,625 MiB | FAT nội bộ dành sẵn |

Bootloader/bảng phân vùng và 12 KiB căn chỉnh trước app nằm ngoài các dòng dữ liệu
trên; vùng cuối kết thúc đúng tại 16 MiB. SDK có thể cảnh báo nhãn `ota_1`/`ota_2`
khác số subtype; mapping 1→0 và 2→1 là chủ ý của bảng hiện tại.

Flash args do SDK sinh theo CSV. Khi đổi offset/kích thước vùng chứa dữ liệu, thực hiện
chuyển dữ liệu theo [hướng dẫn phân vùng/NVS](../02_document/02_build_and_tooling.md#cấu-hình-bộ-nhớ).

## Kiểm thử khi chỉnh source

### Chuẩn bị Black Pill F411CEU6

**Phạm vi thiết kế là toàn bộ dòng STM32F1 và STM32F4.** F103/F411 là board đại diện
để nghiệm thu, không phải danh sách model duy nhất được phép sử dụng.
Backend BMD hiện biên dịch cả driver family `stm32f1.c` và `stm32f4.c`; các nhánh
nhận dạng, geometry và thuật toán flash của chip thuộc driver đó.

`test_stm32_debug.py` mặc định `--family auto`: đọc tên driver từ scan, đối chiếu
CPUID, đọc DEV_ID và signature theo family F1/F4. Không có whitelist DEV_ID hoặc
bảng dung lượng RAM riêng cho vài SKU trong công cụ này. Có thể dùng `--family f1`
hoặc `--family f4` để yêu cầu đúng family; model backend chưa nhận dạng được sẽ báo
lỗi rõ ràng, không đoán từ mỗi CPUID rồi truy cập signature của một dòng khác.

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_stm32_debug.py <probe-ip> --family auto --report .cache/stm32-bringup/identity.json
```

Bố cục RAM/CCM, vùng flash, nhiều bank và blocksize lấy từ `qXfer:memory-map:read`
của driver. Report ghi rõ `backend-reported`; dung lượng flash đọc từ signature
phải nằm trong map. Map có thể là cận trên, đặc biệt trên một số F1, nên mặc định
chỉ đọc đầu các vùng RAM. `--sram-kib` chỉ dùng khi biết dung lượng SRAM liên tục từ
`0x20000000`; CCM được tách riêng. Các cờ `--expect-device`, `--expect-flash` là đối
chiếu tùy chọn khi biết board cụ thể, không giới hạn phạm vi thiết kế theo model.

Board trong đợt 0.8.1: **Black Pill STM32F411CEU6**, đã nghiệm thu firmware/API, nạp/verify/
restore, offset và Live Watch ở 400 kHz trong đợt 0.8.1. Xem phạm vi và giới hạn ở mục 0.8.1.
Hướng dẫn đấu nối để tái lập như sau.

Đổi target khi đã tắt nguồn, dùng một target trên bus SWD. Cấp nguồn Black Pill qua
USB của board, nối GND chung với probe; khi đã cấp nguồn riêng, không nối thêm hai
đường 3V3 giữa các board. Đấu theo tên in trên board, không suy thứ tự chân từ chiều
nhìn một ảnh khác revision:

| Probe ESP32-S3 | Black Pill F411 |
|---|---|
| GND | GND |
| SWDIO / GPIO4 | DIO / SWDIO / PA13 |
| SWCLK / GPIO5 | CLK / SWCLK / PA14 |
| nRST / GPIO7 | NRST / RST, tùy chọn khi cần connect-under-reset |

Tín hiệu SWD dùng mức 3,3 V. Khởi động bình thường, không giữ nút BOOT0.
Tham chiếu [datasheet ST](https://www.st.com/resource/en/datasheet/stm32f411cc.pdf) và
[pinout WeAct](https://github.com/WeActStudio/WeActStudio.MiniSTM32F4x1).

Bài đầu tiên sau khi đấu dây, lấy IP probe thực từ `status`:

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_stm32_debug.py <probe-ip> --family f4 --expect-device 0x431 --expect-flash 512 --sram-kib 128 --clock 400000 --report .cache/f411-bringup/identity.json
```

Script scan/attach có thể tạm dừng core rồi detach để chạy tiếp. Bài mặc định không
ghi flash/RAM hoặc gửi reset. Với lệnh đối chiếu board ở trên, kiểm tra CPUID
Cortex-M4 và device ID `0x431` trước signature F4; F411CEU6 phải đọc flash 512 KiB.
Sau đó đọc UID, thanh ghi, đầu/cuối flash theo signature và các đầu vùng RAM theo
map. `--sram-kib 128` thêm phép đọc biên SRAM của board này; chưa thay cho bài kiểm
tra vật lý đầy đủ dung lượng/alias RAM.

Khi bước đọc đạt mới chạy nhiều phiên và `--exercise-core` để thử step/breakpoint/
continue-interrupt trên chương trình phù hợp. Flash verify, backup/restore, Live
Watch, reset và bài lỗi F411 còn cần nghiệm thu riêng. Không dùng địa chỉ vòng lặp
hay biến uptime của fixture F103 cho F411.

`--report` lưu JSON sau khi các phiên thành công. `tools/test_target_families.py`
có 19 host tests dùng fake RSP: nhiều biến thể F1/F4, DEV_ID mở rộng từ backend,
signature, map chia chunk/CCM/multiple bank, giới hạn parser, cận trên RAM và cleanup
sau lỗi. Kết quả host không chứng minh mọi chip hoặc board F411 đã được nghiệm thu.

### Các bài thử host và mạch khác

Host test bên dưới cần GCC trên PATH và Node.js cho bài JavaScript. Chúng dùng mã
production với SDK stubs/mô hình, không truy cập PCB:

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_oled_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_ui_preferences_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_wifi_form_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_discovery_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_live_watch_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_diagnostics_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_target_families.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_target_model_host.py
& .\.tooling\python-env\Scripts\python.exe .\tools\test_sd_host.py
node .\tests\wifi_portal_test.cjs
```

`test_discovery_host.py` biên dịch codec C production, thử request sai/biên buffer rồi
đưa các reply qua parser thật của extension trong folder 04. Không sửa extension.
Kiểm tra discovery trên mạch thật bằng IP STA đọc từ console `status`:

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_discovery.py 192.168.137.163
```

Bài thử kiểm tra version/ID, gói sai bị bỏ qua và chuyển `idle → busy → idle` khi mở/đóng
TCP GDB; không gửi lệnh SWD. Có thể truyền địa chỉ broadcast subnet để kiểm tra tìm LAN.

Live Watch trên mạch thật:

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_live_watch.py 192.168.137.163
```

Thêm `--exercise-gdb` để thử attach, Continue/Interrupt và tranh chấp SWD; cần ứng dụng
đang chạy không sleep. Với đúng fixture CMake **Debug** hiện tại, có thể thêm
`--run-loop-address 0x080004a4`: bài thử xác minh opcode `FEE7` có sẵn, tạm đổi PC tới
vòng lặp đó, kiểm tra lấy mẫu khi CPU hoạt động, rồi khôi phục toàn bộ thanh ghi và
detach. Chỉ đổi PC khi fixture dừng ngoài exception. Không dùng
địa chỉ này với ELF khác. Bài thử không nạp flash hoặc ghi RAM STM32. Có thể thêm
`--report .cache/firmware-0.5.0/live-watch.json` để lưu số liệu.

Tham số `--sample-seconds <giây>` kéo dài pha lấy mẫu đồng thời GDB (mặc định 3 s),
`--standalone-seconds <giây>` kéo dài pha độc lập (mặc định 2 s). Bộ tổng hợp dùng bộ
nhớ hằng, báo số mẫu, uptime và RTT trung bình/lớn nhất từ PC. Pha GDB với fixture WFI
cần `--run-loop-address` đúng ELF như mô tả trên; toàn bộ thanh ghi được khôi phục ở
bước cleanup. Ví dụ thời lượng 7200 giây chỉ cấu hình bài thử 2 giờ, chưa là bằng chứng
bài thử đó đã được chạy và đạt.

`node tools/test_extension_live_watch.cjs <probe-ip> [report-path]` chạy compliance và
LiveWatchClient thật từ folder 04 mà không sửa extension. Bài thử đối chiếu RAM vector,
CPUID và `blink_uptime_ms` của đúng fixture CMake Debug F103 hiện tại.

Chẩn đoán và phục hồi transport trên mạch (đóng các client khác, lấy IP hiện tại từ
`status`; IP STA có thể thay đổi sau DHCP):

```powershell
& .\.tooling\python-env\Scripts\python.exe .\tools\test_diagnostics.py 192.168.137.218 --serial COM9 --reconnects 100 --idle-timeout --report .cache/firmware-0.5.1/diagnostics.json
```

Host test diagnostics dùng Windows/GCC, hai writer threads và snapshot reader để
kiểm tra tính nhất quán. Bài thử mạch đối chiếu chính xác delta counter, hủy job khi
GDB giữ ACK, `NO_TARGET` khi chưa scan/attach, reconnect hai dịch vụ, đóng giữa gói
RSP, TCP reset và timeout idle 30 giây. Không scan/attach, halt/reset hoặc nạp STM32.
Script đọc `DHCSR`, cần target đang chạy và hỗ trợ đường MEM-AP hiện tại.

`tests/encoder_test.c` kiểm tra decoder; `tools/test_board_config.py` đối chiếu pin với
netlist KiCad. Các script runtime/USB/GDB trong `tools/` dùng phần cứng thật, có tham số
riêng; xem `--help` và [tài liệu nghiệm thu](../02_document/09_integration_validation.md).

`tools/test_stm32_debug.py <probe-ip>` tự nhận dạng F1/F4 qua Wi-Fi/SWD: scan, attach,
đọc nhận dạng/thanh ghi và đọc lặp flash/RAM rồi detach. Thêm `--exercise-core` để thử
step, breakpoint phần cứng và run/interrupt. Công cụ không ghi flash hoặc RAM.
Ngày 26/11 đã xử lý BAT54C lắp nhầm vị trí BAT54S, trở về firmware chính và thử đạt
scan/attach, đọc nhận dạng/thanh ghi/bộ nhớ, step, hardware breakpoint và run/interrupt
trên F103 ở 400 kHz; ARM GDB cũng đã kết nối thành công. Các phép thử đó chỉ đọc.
Sau đó đã nạp và verify [ví dụ PC13](examples/stm32f103_pc13_blink/), dừng tại `main`
và đọc biến bằng ARM GDB với ELF khớp. Xem [quy trình](../02_document/12_vscode_debug.md).

Sau khi đổi mã C, build bằng SDK được ghim rồi kiểm tra phần chức năng liên quan trên
mạch. Mã dự án dùng C17; adapter Xtensa/FreeRTOS dùng GNU17, bật `-Werror` và GCC analyzer.
Quy ước là indent 4 dấu cách, Allman, khoảng 100 cột; comment mã nguồn tiếng Anh theo
Doxygen. Chi tiết: [quy chuẩn mã](../02_document/06_coding_standard.md).

## Dependency và tài liệu đọc tiếp

`external/blackmagic` và `.tooling/esp-idf-v6.1` là Git submodule đã ghim commit.
Mã port/adapter của dự án nằm trong `components/probe_debug` và `components/probe_bmd`;
giữ thay đổi tích hợp ở đây để dễ theo dõi khi cập nhật upstream. Python/compiler và
log/build nằm cục bộ, không commit credential, ảnh backup flash hay nội dung `.cache`.

- [Logic tổng thể và luồng debug](../02_document/10_project_logic.md)
- [Phần cứng, OLED/encoder và Wi-Fi setup](../02_document/05_hardware_and_local_ui.md)
- [Build, profile VS Code và chuyển phân vùng](../02_document/02_build_and_tooling.md)
- [microSD](../02_document/11_sd_storage.md)
- [VS Code/Cortex-Debug cho STM32](../02_document/12_vscode_debug.md)
- [Tooling lock/dependency](tooling/README.md)
