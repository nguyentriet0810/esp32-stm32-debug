# Hồi quy F1 trên firmware 0.8.5

Ngày 12/12/2026. **17 kiểm tra đạt; đã khôi phục đủ 64 KiB Flash gốc.**
Không chỉnh production hay nạp lại ESP32; dùng cùng image 0.8.5 đã nghiệm thu H503.
Toàn bộ thay đổi của lượt này nằm trong folder `01_source`.

| Thành phần | Giá trị |
|---|---|
| Probe | `magic-aca7042e2164`, COM9, LAN `192.168.137.175` |
| Firmware | 0.8.5, 1.095.088 byte |
| SHA-256 binary | `683c306dd30511286a75ac87db7d30ded7fb5e7b5f9d530dd66c8c5b1df669df` |
| Client | Gói VSIX 0.8.3 đã giải nén trong folder 01 |
| Target | `STM32F1 L/M density M3`, DEV_ID `0x410`, raw IDCODE `0x00006410` |
| CPUID | `0x411fc231` |
| UID | `0671ff373634574e4317edbe` |
| Flash/RAM | 64 KiB / 20 KiB; erase page 1 KiB |
| Flash gốc | Có chương trình, 65.536 byte |
| SHA-256 Flash gốc | `05144ffa8c81e560e5bce59bbd8bc34d21d11fb4cdbc0dcce5a185adc1955286` |

Nhận diện UID/map đã đạt, bản gốc được backup và xác minh trước khi nạp fixture.
Mỗi phiên dùng `connect_rst disable` và SWD cấu hình 400 kHz. Không sửa option byte.

## Kết quả

| Bài | Kết quả |
|---|---|
| Control/reconnect nhanh | Check → Scan, Scan → Inspect, Inspect → Inspect mỗi chuỗi 10/10; 20 inspect liên tiếp |
| Metadata | UID/CPUID/IDCODE/signature/map khớp console và raw GDB; descriptor schema 1 |
| Guard | UID/signature sai bị chặn trước load |
| Flash ownership | Erase page cuối `0x0800fc00..0x08010000`, Live Watch/query bị chặn khi Flash mode; phục hồi sau Done |
| Debug | Hai phiên scan/attach, đọc lặp Flash/RAM, biên SRAM tại `0x20004fc0`, step/breakpoint/continue/interrupt |
| Sleep attached | WFI 57 và WFE 55 mẫu sleep; SRAM được bỏ qua an toàn, UID báo SLEEP/UNREAD, counter vẫn tiến khi kiểm lại lúc halt |
| Sleep standalone | WFI 44 và WFE 45 mẫu SRAM hợp lệ, magic/counter đúng, core không halt; mode được xác minh khi attach lại |
| Live Watch + GDB | 1.127 mẫu / 59,984 s; uptime tăng 59.970 ms; request trung bình 27,019 ms, tối đa 156 ms |
| Client VSIX | 49 mẫu / 2,987 s; uptime tăng 2.988 ms; direct RSP reset 222 ms |
| RAM sau đóng phiên | Đọc đúng đầu/cuối RAM 20 KiB; ngoài map trả null, core không halt |
| Transport | 100 reconnect/dịch vụ, TCP reset, idle 30 s, partial/slow-drip/oversized timeout 5 s đạt |
| Cleanup F1 | Scan-only vẫn chạy workaround F1/F4 đúng 1 lần; explicit detach không bị lặp; paused target sống qua budget |
| Discovery | UDP unicast/broadcast, invalid datagram và busy → idle đạt |
| Offset | Nạp/verify tại `0x4000`; đủ 16 KiB đầu giữ nguyên từng byte |
| Restore | Backup độc lập đọc đủ 65.536 byte; khớp từng byte/SHA-256 với bản gốc |

[`f1-validation.json`](../.cache/firmware-0.8.5/release-2026-12-12/f1-validation.json)
ghi `passed=true`, `same_binary_as_h503=true`, `production_changed=false` và
`probe_reflashed=false`. Hash các source firmware được đối chiếu gate 0.8.5 đã
đạt; catalog chỉ cập nhật bằng chứng F1 mới và được audit lại với cùng ELF.
`f1-inventory.json` giữ kết quả inventory của lượt này, không thay snapshot H503.

Cuối lượt: GDB/Live Watch idle, chương trình gốc được tiếp tục, `errors=0`,
`recoveries=0`, `fault=0`; heap free **174.200 byte**, minimum **148.324 byte**,
largest **131.072 byte**. Reset TCP, reject và timeout trong diagnostics được
tạo có chủ đích bởi bộ thử.

Ở hai mode standalone, S_SLEEP không được quan sát trong các mẫu DHCSR. Kết quả
xác nhận mode đã chọn, dữ liệu không sai, core không halt và counter thật vẫn
tiến; không dùng mode flag để khẳng định đã quan sát sleep ở thời điểm lấy mẫu.

## Bộ thử

Tái dùng harness F4 theo geometry, thêm `--family f1` và ảnh Cortex-M3/HSI 8 MHz.
`test_flash_ownership.py` chọn family tự động hoặc theo cờ, vẫn kiểm UID/CPUID/
signature và lấy page cuối từ map. Test sleep dùng chung F1/F4. Chỉ các công cụ
và fixture thử thay đổi; mã firmware, binary và ELF giữ nguyên.

```powershell
# Từ 01_source; dùng module đúng gói đã phát hành.
$env:MAGIC_EXTENSION_ROOT = "$PWD\.cache\extension-0.8.3\extension"
$env:MAGIC_EXTENSION_VERSION = '0.8.3'
$env:MAGIC_FIRMWARE_VERSION = '0.8.5'
node tools/test_extension_f4.cjs <probe-ip> --family f1 --expect-version 0.8.5 --output .cache/my-f1 --backup-only
node tools/test_extension_f4.cjs <probe-ip> --family f1 --expect-version 0.8.5 --output .cache/my-f1
```

Harness giữ backup đầu tiên, kiểm lại UID/size/SHA trước ghi, restore toàn bộ Flash
trong `finally` và backup độc lập để so từng byte. Chỉ
`acceptance-complete-original-restored` cùng `restored=true` xác nhận hoàn tất.
Bằng chứng nằm trong `.cache/firmware-0.8.5/release-2026-12-12/f1-acceptance/`.

Kết quả của board F1 này không đại diện nghiệm thu silicon cho mọi biến thể F1.
F401 trên binary 0.8.5 còn cần cắm lại. Cập nhật sau lượt F1:
[F411 đã hồi quy trên cùng 0.8.5](F4_0_8_5_REGRESSION.md); bằng chứng của
[H503](H503_0_8_5_ACCEPTANCE.md) và các phiên bản cũ được giữ riêng.
