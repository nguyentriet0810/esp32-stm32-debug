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
Output mặc định nằm trong `.cache/system-regression/`; dùng `--output <dir>` trong
folder 01 để giữ báo cáo release riêng. Bản tích hợp 0.8.3 dùng
`.cache/firmware-0.8.3/extension-0.8.3-acceptance/regression/`; bản 0.8.4 dùng
`.cache/firmware-0.8.4/release-2026-12-12/regression/`; bản 0.8.5 dùng
`.cache/firmware-0.8.5/release-2026-12-12/regression/`.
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

Để chạy lại cặp phiên bản cũ, chỉ định cả hai biến phiên bản, thư mục
VSIX tương ứng và ID probe. Bài LAN riêng dùng transport 0.9.0.

## Các phần đã chạy trên 0.8.5 và VSIX 0.8.3

| Bộ | Phạm vi | Kết quả ngày 12/12/2026 |
|---|---|---|
| MEM-AP | Module production đầy đủ + exception BMD thật; F1/F4, M4 H7/MP15 và M33, AP attach/private AP1/2/3, CSW security view, RAM map/AXI/DTCM, UID64/96, đổi chip/map, sleep/PPB, malformed map và fault; đọc qua vùng RAM liền nhau, khoảng trống, map 64 vùng và overrun | **573 ca đạt** |
| Vòng đời phiên | Các hàm production của listener/owner/transport/mailbox; điều khiển thời gian ACK/FIN, nhả owner trong/ngoài 200 ms, hàng đợi đầy, disconnect, I/O error, deadline, partial send/EINTR, job hủy/đã nhận, flash/config lock và exception cleanup | **73 ca đạt** |
| Chèn lỗi | 11 MEM-AP, 5 session, 4 UID/metadata/console, 1 WB0, 5 WBA/WL3 và 2 H5/C5; sinh bản lỗi trong cache, không sửa production | **Cả 28 bản lỗi đều bị assertion bắt** |
| Metadata baseline/extension | Monitor/codec production với parser/flash guard của VSIX; lỗi UID/size/core, map, unknown layout | **25 phản hồi đạt**, gồm 6 layout ST không xác định bị chặn đúng |
| UID mới | 39 header ST độc lập đối chiếu production monitor, UID64/96, đúng width/encoding, quyền truy cập, fixed capacity, no-Flash và legacy gate; mô phỏng giới hạn console 511 ký tự/gói | **468 ca + 39 legacy**, **500 kiểm tra tham chiếu**, **506 kiểm tra guard của VSIX 0.8.3** |
| Manifest v2 của VSIX | Guard plan khớp nguồn ST; lưu backup toàn FF rồi đọc lại từ đĩa, giữ UID64/96, descriptor và Flash base, từ chối UID khác | **38 backup mở lại đạt**; MP15 no-Flash bị chặn |
| Geometry WB0 | Chạy probe/map/erase/write production từ bản backend đã sửa NVM base, RAM/capacity, word address và drift guard | **20 tổ hợp**, mutant ROM base bị bắt |
| Geometry F4 | Chạy hàm attach production được sinh từ backend ghim; dung lượng/bank/sector/RAM/CCM, signature lỗi, drift guard | **18 cấu hình đạt** |
| Native WBA/WL3 | Toàn bộ driver production + exception BMD thật, facts độc lập từ 15 header ST; register/NVM, geometry, two-bank/swap, WRP/RDP/TZEN/ECC, timeout, fault/exception từng transaction erase/write | **1.432 ca đạt**, chưa có silicon HIL |
| Controller H5/C5 | Callback production từ backend ghim: sector biên hai bank, lỗi status/protection/bus, lock/unlock, command program | **36 ca đạt**; không phải mô hình toàn SKU/NVM/security |
| Các hợp đồng còn lại | Model F1/F4, family inspector, discovery, Live Watch codec, diagnostics codec | Đạt |
| Build/inventory | Build firmware; kiểm tra source driver, đăng ký Cortex-M dispatch và strong symbols của ELF so với catalog | Đạt; firmware **0.8.5**, **14 strong probe**, **26 profile UID** |

Header giả chỉ thay biên SDK/RTOS/socket/AP. Không viết một phiên bản thuật toán
MEM-AP khác để tự kiểm tra. Bộ MEM-AP biên dịch nguyên module production; bộ phiên
trích đúng thân hàm và các biến riêng từ production, dừng nếu hàm bị đổi/mất. Hàm
owner và BMD exception thật cũng được chạy để kiểm chứng nhả slot và phục hồi.

Các bản chèn lỗi phải compile thành công rồi **thất bại ở assertion** của chính bộ
test; compile error không được tính là đã bắt lỗi. Binary lỗi có tên riêng trong
cache; executable baseline giữ nguyên. Host dùng C11 do GCC MinGW hiện có; firmware
vẫn build C17/GNU17 với strict warnings/analyzer như trước.

Số 0 hợp lệ khi CPU đang chạy vẫn được chấp nhận. Guard từ chối dữ liệu khi quan
sát được sleep/gating; ACK hoặc bản thân một giá trị 0 không đủ kết luận về độ tin
cậy. Live Watch khi CPU chạy không phải snapshot nguyên tử của toàn bộ ứng dụng.
Mô hình AP không thay cho điện/timing SWD, RTOS/lwIP thật, errata silicon hoặc các
đường ADIv6/security/đa lõi chưa có HIL. AP selection và security fail-closed có
coverage host như bảng; detached ADIv6/multidrop chưa triển khai.

## Bản 0.8.5 và nghiệm thu H503

[Báo cáo H503](H503_0_8_5_ACCEPTANCE.md) ghi binary đã nạp COM9, 573 ca MEM-AP,
28 mutation toàn gate và silicon H503 không nối nRST: hai bank Flash, RAM/TAR/alias,
step/breakpoint/reset/WFI/WFE, Live Watch gần 60 s, client VSIX, reconnect/timeout,
discovery và restore đủ 128 KiB Flash gốc. Artifact ở
`.cache/firmware-0.8.5/release-2026-12-12/`.

Các log fail do script reset/lifecycle/scan-counter cũ được giữ riêng. Bộ thử cuối
giữ 11 bài đã đạt trên cùng binary, sau restore chạy lại hai bài chỉ đọc còn lại
và lấy backup độc lập; báo cáo ghi rõ phần được dùng lại. F401 0.8.4 không được
đánh dấu đã nghiệm thu lại trên image 0.8.5.

[Hồi quy F1 trên 0.8.5](F1_0_8_5_REGRESSION.md) hoàn tất sau H503, cùng SHA binary
và ELF, không sửa firmware hay nạp lại ESP32. Thêm family/HSI/Cortex-M3 vào fixture
và tái dùng harness theo geometry: 17 kiểm tra đạt, gồm WFI/WFE, Live Watch gần
60 s, 100 reconnect/dịch vụ, client VSIX, discovery unicast/broadcast, offset và
restore đủ 64 KiB gốc. `f1-validation.json` giữ bằng chứng mới; `validation.json`
và gate H503 giữ snapshot cũ. Catalog chỉ cập nhật bằng chứng silicon F1;
`audit_stm32_support.py --check` kiểm lại catalog/docs/ELF hiện tại.

[Hồi quy F411](F4_0_8_5_REGRESSION.md) tiếp tục trên cùng binary/ELF, không sửa
firmware hay nạp lại ESP32: 17 kiểm tra đạt, khôi phục đủ 512 KiB gốc. Lượt đầu
timeout mở TCP 2024 trong reconnect; sau restore an toàn, recheck đủ 100 lần mỗi
dịch vụ đạt, giữ 9 bài đã hoàn tất rồi chạy tiếp transport/client/discovery/offset
và restore gốc lần cuối. `first-reconnect-timeout/` và `resumeEvidence` giữ lịch sử;
không coi recheck đạt là đã sửa nguyên nhân. `f411-validation.json` cùng
`f411-inventory.json` giữ bằng chứng bổ sung, snapshot H503/F1 được giữ riêng.

[C5/C562 trên cùng 0.8.5](C5_0_8_5_ACCEPTANCE.md) đạt 13 kiểm tra ngay lượt đầu,
không sửa production hoặc nạp lại ESP32: đủ 512 KiB qua hai bank, RAM alias/TAR,
debug/reset không nRST, WFI/WFE, Live Watch gần 60 s, client VSIX, 100 reconnect,
transport/discovery và restore đủ Flash gốc. Thêm `--family c5` vào harness M33,
tham số hóa stack/Flash/RAM/marker; mặc định H503 giữ geometry trước. Bằng chứng
ở `c5-acceptance/`, `c5-validation.json` và `c5-inventory.json`; các snapshot trước
được giữ riêng, catalog chỉ bổ sung bằng chứng silicon.

## Bản LAN 0.8.4 đã chốt

[Báo cáo 0.8.4](FIRMWARE_0_8_4_ACCEPTANCE.md) ghi đúng image đã nạp COM9 và nghiệm thu
F401 ngày 12/12/2026, gồm ACK/FIN trì hoãn thực, Flash/debug/sleep/Live Watch,
discovery/offset và restore đủ Flash gốc. Artifact và `validation.json` nằm tại
`.cache/firmware-0.8.4/release-2026-12-12/`.

Sau app-flash 0.8.4, dùng `tools/wait_probe_ready.py --expect-id <probe-id> --expect-version 0.8.4 --report <ready.json>` để lấy IP
DHCP hiện tại từ serial và xác minh discovery/ID/version. Client test discovery
thử lại tối đa ba lần cho request hợp lệ bị timeout UDP; lỗi payload/ID/version
vẫn fail ngay, request âm tính chỉ gửi một lần. Bằng chứng timeout đầu được giữ;
chỉ dùng `--resume` khi SHA image và source đã xác nhận không đổi.

## Nghiệm thu với VSIX 0.8.2 trên F401

Đã gọi trực tiếp service, bridge và ARM GDB trong gói VSIX:

- Restore một backup không bootable, vector toàn FF và có 64 byte pattern ở cuối
  Flash; đọc lại toàn bank đối chiếu byte đạt.
- Restore backup gốc toàn FF bằng **chính `prepareRestore()`/`restore()`**; đọc lại
  đủ **393.216 byte**, UID và SHA-256 khớp gốc:
  `c97fce784428a2e10cd6d4ef97ccc756f2e4c1b146a9b9dc5415d4e3e245b70a`.
- Cả hai script vẫn có guard và `compare-sections`/readback, không có `hbreak`/`run`
  cho ảnh không bootable. Đường Flash ELF bình thường vẫn từ chối vector không hợp lệ;
  guard UID sai và checksum sai vẫn được kiểm tra.
- Check → Scan, Scan → Inspect, Inspect → Inspect đều đạt 10/10 không thêm delay;
  20 inspect liên tiếp bằng gói mới đạt; đọc identity/Flash và biên SRAM đạt.

Đầu ra: `.cache/system-regression/f401-restore/state.json` và `extension.log`.
`complete-original-restored` cùng `restored=true` xác nhận hoàn thành. Backup gốc
và bằng chứng các lần nghiệm thu 0.8.1/0.8.2 trước đó được giữ riêng.

Bài restore có ghi Flash; chỉ chạy khi đã có managed backup đầy đủ của đúng chip.
Kịch bản này yêu cầu bản gốc trống toàn FF, không tự chọn chip theo tên:

```powershell
$env:MAGIC_EXTENSION_ROOT = "$PWD\.cache\extension-0.8.2\extension"
$env:MAGIC_EXTENSION_VERSION = '0.8.2'
node .\tools\test_extension_restore.cjs <probe-ip> --backup-manifest <backup.json> --output "$PWD\.cache\my-restore-test"
```

Script kiểm checksum/UID/identity trước ghi và luôn restore gốc trong `finally`
sau khi đã thử ghi, rồi backup độc lập để so lại. Khi chưa có bằng chứng phục hồi
hoàn tất, giữ nguyên backup và trạng thái để xử lý; không ghi đè bản gốc bằng ảnh thử.

Harness F4 đầy đủ cũng dùng module selector `extension_under_test.cjs`, nhận
`--output` nằm trong folder 01, `--expect-version` chọn firmware cần kiểm tra và
dùng managed restore của gói VSIX được chọn cho cả ảnh trống. Mặc định harness
hiện dùng 0.8.3; bằng chứng 0.8.2 bên trên giữ nguyên.
`restore_blank_f4.py` được giữ để tái lập bằng chứng cũ, không còn là đường restore
mặc định của các harness mới.

## Ưu tiên tiếp theo

1. RAM map và APSEL/CSW đã triển khai ở 0.8.4; mở tiếp detached ADIv6/multidrop,
   RAM SKU WBA chính xác, HIL nhiều lõi và security khi có board.
2. Thêm bài production cho những nhánh Flash khác theo controller/bank, mở rộng generated
   cases và rà errata; dùng chip thật đại diện khi có, không chờ đủ từng SKU.
3. Duy trì descriptor/UID64, guard theo encoding và geometry trong backup của
   VSIX 0.8.3 theo [bàn giao](UID_PROFILE_PROTOCOL.md). Bản sửa JSON đã nạp và
   bộ nghiệm thu chính F401 đã đạt; [báo cáo 0.8.3](FIRMWARE_0_8_3_ACCEPTANCE.md)
   ghi thêm bài restore/stress và giới hạn.
   [Danh mục STM32](STM32_SUPPORT.md) ghi riêng driver, managed identity,
   phần cứng đã thử và các khoảng trống; không dùng số board làm giới hạn sản phẩm.
