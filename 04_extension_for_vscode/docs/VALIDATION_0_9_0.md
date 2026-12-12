# Kiểm thử MAGIC Wi-Fi Probe 0.9.0

Ngày 12/12/2026. Phạm vi LAN, ICD v1.4. Không nạp ESP32 hoặc ghi flash lên board đích.

Gói `dist/magic-debugger-tool-0.9.0.vsix` có SHA-256
`0C2DCC356FE61A41AC79789C69DE0A8065E4906B7486C2FC9270D9450255F239`.
Đối chiếu 26 file JavaScript runtime trong gói và bản cài với source đã build, khớp từng byte.

| Phép kiểm | Kết quả |
|---|---|
| Node 24.12.0, `npm.cmd run verify` | Đạt 55 file JS và 89/89 test, không bỏ qua test |
| VS Code 1.150.0, Cortex-Debug 1.12.1 và ST Generic GDB Server 1.6.0 | Kích hoạt VSIX trong profile riêng, đăng ký lệnh và sidebar, kiểm tra workspace hai folder |
| Probe WB06 giả lập trên loopback | Kiểm tra resolver cho cấu hình Cortex và ST, attach không nạp, cập nhật hai cổng theo ID, chuyển tiếp gói RSP và đóng gateway |
| Project STM32 CMake trong profile VSIX riêng | Debug 1.232 byte và Release 1.028 byte dữ liệu nạp. CMake Tools và bộ ST trả cùng ELF theo preset. Đã tìm GDB của ST 13.3.1+st.10 và xác nhận cấu hình có dây giữ nguyên |
| Phát lại dữ liệu từ bộ test firmware | 468 phản hồi monitor của 39 cấu hình, 500 kiểm tra tham chiếu, 506 kiểm tra guard của bản cài, 38 lần lưu và mở lại backup v2 |
| Case lỗi | Từ chối IP cũ trả sai ID, xung đột khóa, signature F103 sai, offset giữa sector F411 và UID sai khi kiểm tra ICD |

Các báo cáo trong `.cache/vscode-test-0.9/` gồm `result-20261212-121233-437.json` (gateway), `result-20261212-121259-249.json` (project) và `client-replay/client-compatibility.json` (UID).
Dữ liệu UID đầu vào lấy từ `01_source/.cache/uid_profile_tests/responses.log`.
Chạy `01_source/tools/test_uid_client.cjs` trên bản sao log trong cache của extension
để giữ nguyên dữ liệu kiểm thử firmware.

## Đối chiếu với bộ hồi quy bên probe ngày 12/12/2026

[Bàn giao BB-01](PROBE_HANDOFF_0_9_0.md) · [Phiếu nghiệm thu BB-02 và lệnh chạy](PROBE_ACCEPTANCE_0_9_0.md)

Từ `01_source`, chạy `tools/run_regression.py` với VSIX và phiên bản 0.9.0 chỉ định tường minh.
Lần mở MinGW GCC trong sandbox gặp WinError 623. Chạy lại toàn bộ ngoài sandbox, không dùng `--build`.
Báo cáo `.cache/handoff-0.9.0/regression/host-gate.json` ghi `passed=true`, `hardware_executed=false` và hash VSIX khớp.
**Đạt 14/14 nhóm**, gồm các nhóm sau.

| Nhóm trong báo cáo | Kết quả nổi bật |
|---|---|
| `discovery`, `live-protocol`, `diagnostics-codec` | Codec UDP với parser của VSIX, NDJSON, trạng thái chẩn đoán |
| `session`, `mem-ap` | 73 ca vòng đời phiên, 573 ca MEM-AP |
| `magic-info`, `uid-profiles` | Monitor C và parser VSIX. 468 ca từ 39 header ST cùng 39 phản hồi legacy. 500 phép kiểm tham chiếu, 506 phép kiểm của VSIX, 38 lần mở lại manifest v2 |
| `controllers`, `h5-controllers` | 1.432 ca WBA/WL3, 36 ca H5/C5 trên host |
| `f4-geometry`, `wb0-geometry`, `target-model`, `target-families` | 18 cấu hình F4, 20 cấu hình WB0, model F1/F4, 19 test họ chip |
| `stm32-inventory` | Đối chiếu danh mục hiện có, 14 hàm probe và 26 profile UID |

Kết quả UID ở đây bao phủ lại lượt phát log nêu trên, không cộng dồn số ca.
Đối chiếu `sources_sha256` với `01_source/.cache/firmware-0.8.5/release-2026-12-12/regression/host-gate.json`,
13/14 tệp khớp, chỉ `docs/stm32_catalog.json` khác. So sánh này giới hạn ở danh sách tệp trong báo cáo.
Các bài host chạy mã C với môi trường giả lập và có thể dùng chuỗi phiên bản fixture cũ.
Chưa chạy binary ESP32 với VSIX 0.9.0 trên mạch.
Bản ZIP chứa bản trích báo cáo đã bỏ đường dẫn cục bộ và lệnh máy thử, cùng log của 14 nhóm.

## Kiểm tra tiếp trên phần cứng

- [ ] Cùng probe trên router đổi DHCP, thử cả trường hợp địa chỉ cũ thuộc về probe khác.
- [ ] F5 Debug và Release trên từng adapter, xác nhận một lần build, một lần nạp, đúng symbol và breakpoint.
- [ ] Attach với ELF có sẵn, kiểm tra flash giữ nguyên. Thử Restart, Stop và hủy khi chờ GDB.
- [ ] Rút kết nối Wi-Fi khi Live Watch đang chạy, kiểm tra Plotter và CSV sau khi nối lại.
- [ ] Dùng board thử nghiệm có backup đã đối chiếu. Kiểm tra offset đúng sector, readback bootloader và restore.

Bài chạy gateway dùng client RSP giả lập. Bài build project không mở phiên debug phần cứng.
Không dùng kết quả firmware 0.8.5 với VSIX 0.8.3 để kết luận F5 trên VSIX 0.9.0 đã đạt.
