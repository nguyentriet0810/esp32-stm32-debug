# BB-01 · Bàn giao MAGIC Wi-Fi Probe cho nhóm firmware

**Ngày 12/12/2026 · Bên giao 04_extension_for_vscode · Bên nhận 01_source · LAN IPv4**

**Kết luận bàn giao.** Có thể bắt đầu tích hợp VSIX **0.9.0** với firmware **0.8.5** nguyên trạng trên bàn thử. Hồi quy offline đạt **14/14 nhóm**. Chưa nghiệm thu cặp này trên silicon hoặc router thật. Giữ ICD v1.4, Discovery v1, Live Watch v1, `MAGIC_INFO_V1` và `identity.schema = 1`. Chưa thấy yêu cầu phải tăng phiên bản firmware hoặc đổi giao thức chỉ để ghép với 0.9.0.

## 1. Chốt đầu vào

| Thành phần | Định danh | SHA-256 |
|---|---|---|
| VSIX bàn giao | `magic-probe.magic-debugger-tool`, `magic-debugger-tool-0.9.0.vsix` | `0c2dcc356fe61a41ac79789c69de0a8065e4906b7486c2fc9270d9450255f239` |
| Firmware đối chứng, ESP32-S3 | `stm32_wifi_probe-0.8.5.bin` | `683c306dd30511286a75ac87db7d30ded7fb5e7b5f9d530dd66c8c5b1df669df` |

Trong kho, VSIX ở `04_extension_for_vscode/dist/`, binary đối chứng ở `01_source/.cache/firmware-0.8.5/release-2026-12-12/`. Gói bàn giao chỉ mang VSIX, tài liệu, công cụ kiểm tra và bằng chứng offline. Firmware do nhóm probe quản lý. Với bản thử mới, ghi riêng phiên bản, SHA-256 binary và ELF, cấu hình build và mã nguồn tương ứng vào [BB-02](PROBE_ACCEPTANCE_0_9_0.md).

## 2. Việc cần làm theo thứ tự

1. Kiểm tra SHA-256 VSIX. Chạy lại hồi quy với `--extension-version 0.9.0`. Giữ lại kết quả 0.8.3 làm đối chứng. Hướng dẫn và phiếu trả kết quả nằm trong [BB-02](PROBE_ACCEPTANCE_0_9_0.md).
2. Cập nhật tham số của bộ kiểm thử phần cứng như bảng dưới. Thử bản 0.8.5 gốc trước để tách lỗi cũ khỏi lỗi phát sinh sau thay đổi.
3. Xác minh sáu điểm giao tiếp trên LAN. Chỉ thay mã firmware khi kết quả cho thấy có sai lệch. Ghi log trước và sau sửa với cùng board, project, phiên bản adapter và điều kiện mạng.
4. Khi thêm MCU, cập nhật driver và metadata ở `01_source` trước. Tiếp tục chạy kiểm tra client cũ và client 0.9.0. Chuyển lại phiếu, hash và log cho nhóm extension, kể cả ca chưa đạt.

### Những chỗ dễ chạy nhầm bản trong `01_source/tools`

| Tệp | Hiện trạng và hành động của nhóm probe |
|---|---|
| `run_regression.py` | Mặc định 0.8.3. Truyền cả đường dẫn VSIX và phiên bản. Kiểm tra trường `extension.sha256` của báo cáo. |
| `extension_under_test.cjs` | Khi chạy script Node riêng, đặt `MAGIC_EXTENSION_ROOT` trỏ vào thư mục `extension` đã giải nén và `MAGIC_EXTENSION_VERSION=0.9.0`. Thiếu root có thể dùng mã đang sửa ở 04. |
| `test_extension_h503.cjs` | H503 và C562 đang so sánh cứng với `'0.8.3'`. Đổi giá trị kỳ vọng sang biến `MAGIC_EXTENSION_VERSION` với mặc định `0.8.3` như F4, giữ kiểm tra manifest. Đặt biến môi trường thôi vẫn chưa đủ cho script hiện tại. |
| `test_extension_f4.cjs`, `test_extension_restore.cjs`, `probe_contract.cjs` | Tách phiên bản extension khỏi phiên bản firmware. Dùng `--expect-version 0.8.5` ở lệnh nhận cờ, `MAGIC_FIRMWARE_VERSION=0.8.5` ở script đọc biến. Đổi giá trị theo binary thực tế. |
| `test_extension_f4.cjs`, `test_extension_f411.cjs`, `test_extension_h503.cjs`, `probe_contract.cjs` | Có ID probe phòng thử viết cố định hoặc chọn phần tử đầu nếu không khớp. Truyền ID thực của board, bắt buộc khớp trước thao tác ghi. Khi thử DHCP phải cấu hình cả `probeId` cho transport. Bài nối thẳng IP không chứng minh chống nhầm probe. |

Đây là các việc cần rà soát trong công cụ HIL của bên nhận. Lượt bàn giao này giữ nguyên mã kiểm thử và firmware bên 01.

## 3. Sáu điểm phải đối chiếu

Chi tiết khung dữ liệu trong [ICD v1.4](FIRMWARE_ICD.md) và [Discovery v1](DISCOVERY_PROTOCOL.md). Đường dẫn firmware bên dưới tính từ `01_source/components/`.

| Điểm | Hành vi client 0.9.0 | Trách nhiệm probe và nơi kiểm tra | Ca BB-02 |
|---|---|---|---|
| 1. Đúng probe | Với `probeId` đã lưu, xác minh UDP trước từng socket TCP mới. IP cũ chỉ là gợi ý. Sai hoặc thiếu ID thì dừng. | `probe_discovery/probe_discovery.c` và `probe_discovery_protocol.c`. Giữ `magic-` + 12 hex MAC eFuse qua reboot, DHCP, AP/STA và nâng cấp. Trả unicast cho cả hai kiểu hỏi, ngay cả lúc GDB bận. | L1–L2 |
| 2. Một chủ GDB | Khóa giữa các cửa sổ trên cùng máy qua chuỗi kiểm tra → backup → nạp → debug. Nếu thấy `busy`, đợi 210 ms rồi hỏi lại một lần. | `probe_debug/probe_debug.c`. Phân xử cả máy khác, bảo vệ chủ đang chạy, đóng socket cạnh tranh, cập nhật `busy` theo trạng thái thực. Nhả quyền sau detach, FIN và lỗi. | L3–L4 |
| 3. Live Watch | Tìm lại theo ID, chọn `liveWatchPort` riêng. Chỉ tự nối lại kênh đọc khi mất phiên đang chạy có ID. | `probe_live_watch/probe_live_protocol.c` và `probe_debug/port/probe_mem_ap.c`. Chỉ quảng bá `live-watch` khi sẵn sàng. Giữ UDP hoạt động, phân xử SWD, báo `SWD_BUSY` khi cần, giữ CPU chạy. | W1–W3 |
| 4. Bootloader | Kiểm tra ELF và biên xóa theo XML live. Offset khác 0 thiếu hình học vùng xóa sẽ bị chặn. | Driver đích và `external/blackmagic/src/target/target.c` dưới `01_source`. Xuất riêng mỗi vùng có `blocksize` khác nhau. Thao tác xóa phải đúng hình học đã công bố. | FL1–FL2 |
| 5. Flash signature và UID | Đối chiếu giới hạn nạp và đọc lại thanh ghi trong từng phiên GDB ghi. Chỉ hạ về cách đọc legacy khi lệnh thực sự không được hỗ trợ. | `probe_debug/port/probe_monitor.c` và `probe_magic_info.c`. Trả metadata của target hiện tại, đọc đúng độ rộng, chặn ghi khi map, signature, UID hoặc quyền không hợp lệ. | M1–M3, FL3 |
| 6. Kiểm tra tuân thủ | Công cụ 04 ghi FAIL khi scan hoặc inspect ném lỗi. WARN/SKIP và mẫu `null` cần đọc riêng. | Cung cấp gói UDP, XML, hai phản hồi monitor, ping và mẫu RAM thật. Ghi lại kết quả theo từng ca, kể cả khi CLI trả 0. | C1, W1 |

`probeId` chọn ESP32. UID chọn MCU nối SWD. Hai định danh có nhiệm vụ riêng. Discovery v1 không xác thực mật mã. Chỉ sử dụng trên LAN tin cậy. Nhập IP thủ công với ID rỗng bỏ qua xác minh UDP và tự tìm lại theo ID.

## 4. Trình tự cần giữ khi nâng cấp

- **F5 Launch có MAGIC nạp** dùng build, toolchain, ELF của project trên PC. Probe có thể thấy nhiều kết nối GDB nối tiếp cho inspect, backup, nạp và gateway. Mỗi lần kết nối mới có thể có truy vấn UDP. Đừng giữ quyền của phiên đã đóng hay tái sử dụng metadata target cũ. Client kiểm tra sau nạp bằng `compare-sections` và đọc lại dữ liệu ảnh.
- **Attach không nạp** dùng ELF có sẵn, bỏ bước build/nạp và `vRun;` lúc khởi động. Attach vẫn có thể halt. Tắt `connectUnderReset` khi kiểm tra yêu cầu không reset.
- **Restart và Disconnect** dùng adapter có sẵn. Cortex-Debug nhận `restart`, ST nhận `adapter/resetTarget` rồi `continue`. Hỗ trợ `vRun;` trả stop reply, detach và đóng socket. Khi mất mạng không tự phát lại lệnh ghi hoặc tiếp tục phiên GDB cũ.
- **Live Watch, Plotter và Dashboard** dùng dữ liệu từ probe. PC quản lý biến, đồ thị, CSV và giao diện. Backup/Restore cùng manifest v2 cũng ở PC. Không cần thêm DAP, API vẽ đồ thị, máy chủ build hoặc lưu ELF trên ESP32. Remote ngoài LAN nằm ngoài đợt bàn giao.

## 5. Bổ sung MCU và tương thích ngược

1. Xác minh driver thật, vùng Flash/RAM, biên sector, thanh ghi và khả năng ghi theo biến thể chip. Đối chiếu `01_source/docs/UID_PROFILE_PROTOCOL.md` và `uid_sources.json`. Thêm ca đúng, sai địa chỉ/độ rộng, UID sai, quyền ghi bị hạn chế và chip không có Flash.
2. `monitor magic_info` quảng bá `identity-metadata` ở `probe.caps`. Với profile cần client mới, giữ `can_flash=false` và `identity_metadata_client_required` ở lệnh mặc định. Client 0.9.0 hỏi tiếp `magic_info identity-v1` trong cùng phiên. Không cần thêm cap này vào UDP.
3. Trả schema 1 với encoding trong [ICD](FIRMWARE_ICD.md). Chỉ cho ghi khi phần cứng, map, descriptor và driver đều hợp lệ. UID64 giữ đúng hai word. MP15 CM4 giữ `no_internal_flash`. Chưa hiểu layout thì trả lý do cụ thể và chặn nạp.
4. Profile khớp schema đã hỗ trợ có thể đi qua parser và kiểm tra thanh ghi hiện có. Encoding, độ rộng, cách ánh xạ hay quy trình nạp mới cần thống nhất với nhóm extension trước khi bật ghi. Không suy rộng kết quả mô phỏng cho toàn họ MCU.

## 6. Tình trạng bàn giao

[Biên bản kiểm thử 04](VALIDATION_0_9_0.md) ghi kết quả VSIX và hồi quy 01. [Phiếu nghiệm thu 01 → 04](PROBE_ACCEPTANCE_0_9_0.md) dành cho từng bản thử. Các lần chạy F1, F411, H503 và C562 trên firmware 0.8.5 với **VSIX 0.8.3** chỉ là mốc đối chiếu. Đặc biệt, cần theo dõi lại lần timeout TCP 2024 đầu tiên trên F411 dù lần thử lại trước đây đạt. Chưa xác định nguyên nhân.

| Mốc | Trạng thái | Người phụ trách / ngày |
|---|---|---|
| Chuẩn bị VSIX, hợp đồng, bằng chứng offline và phiếu nghiệm thu | Hoàn tất 12/12/2026 | Nhóm extension |
| Xác nhận đã nhận đúng gói và chọn firmware thử | Chờ bên nhận | … |
| Xác nhận trên mạch và quyết định phát hành | Chờ BB-02 | … |
