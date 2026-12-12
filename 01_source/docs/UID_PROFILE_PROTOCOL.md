# Bàn giao extension: UID và managed Flash của firmware 0.8.3

Cập nhật 11/12/2026. Toàn bộ thay đổi firmware, test và tài liệu nằm trong folder 01;
folder 04 không được sửa. Extension đã bàn giao **gói VSIX 0.8.3**, SHA-256
`98bcfe8f584a67d4751afb9308455e3dacae7d904e1fbcb680002f53a5934804`.
Host gate đã chạy parser/guard/manifest của đúng gói: 506 kiểm tra guard và
38 backup manifest v2 lưu rồi mở lại đạt. Bằng chứng client cũ 0.8.2 vẫn được giữ
trong `.cache/firmware-0.8.3/regression/`.

**Hợp đồng extension:** nhập descriptor `target.identity` do probe trả về,
hỗ trợ UID 64/96-bit, tạo guard từ descriptor trước mọi backup/erase/flash/restore
và lưu đủ geometry trong backup. Chỉ thêm tên family hoặc nới regex UID chưa đủ.
N6 được bỏ qua theo yêu cầu. Firmware 0.8.4 đã thêm native Flash WBA/WL3; xem
[phạm vi controller và giới hạn RAM/security](CONTROLLERS.md). Descriptor schema 1
vẫn giữ nguyên, không yêu cầu đổi giao thức extension cho hai driver này;
MP15 ở đây chỉ là miền Cortex-M4, không có bộ nạp NAND/eMMC.

## 1. Các dòng mới cần extension cập nhật

Các địa chỉ dưới đây là kết quả firmware chọn theo driver/part đã nhận diện.
Extension dùng descriptor thực của phiên; bảng phục vụ review và test,
không phải bảng địa chỉ cố định thay cho descriptor.

| Dòng/layout | UID base / số word 32-bit | Địa chỉ dung lượng / bytes đọc / encoding | Device register | Flash base | Việc còn thiếu |
|---|---|---|---|---|---|
| U031 | `0x1fff3e50` / 3 | `0x1fff3ea0` / 2 / `kib` | `0x40015800` | `0x08000000` | Import metadata và guard; backend part `0x4590`/`0x459` |
| U073, U083 | `0x1fff6e50` / 3 | `0x1fff6ea0` / 2 / `kib` | `0x40015800` | `0x08000000` | Import metadata và guard; backend part `0x4890`/`0x489` |
| U3 | `0x0bfa0700` / 3 | `0x0bfa07a0` / 2 / `kib` | `0xe0044000` | `0x08000000` | Import metadata và guard |
| L552, L562 | `0x0bfa0590` / 3 | `0x0bfa05e0` / 2 / `kib` | `0xe0044000` | `0x08000000` | Import metadata và guard; lỗi quyền TrustZone phải chặn thao tác |
| H7R3/R7/S3/S7 | `0x08fff800` / 3 | `null` / 0 / `fixed-64k` | `0x5c001000` | `0x08000000` | Internal Flash cố định 64 KiB, kiểm live DEV_ID `0x485`; external Flash là năng lực riêng |
| WB0 | `0x10001ef0` / **2** | `0x40001014` / **4** / `words-minus-one` | `0x40000000` | **`0x10040000`** | Parser/backup UID64, signature packed và guard; backend hiện nhận AP part `0x01e`, chủ yếu WB06/07 |
| WBA20/23/25 | `0x0bf8d700` / 3 | `0x0bf8d7a0` / 2 / `kib` | `0xe0044000` | `0x08000000` | Metadata có; **native WBA Flash driver chưa có** |
| WBA50/52/54/55/5M | `0x0bf90700` / 3 | `0x0bf907a0` / 2 / `kib` | `0xe0044000` | `0x08000000` | Metadata có; **native WBA Flash driver chưa có** |
| WBA62/63/64/65/6M | `0x0bfa0700` / 3 | `0x0bfa07a0` / 2 / `kib` | `0xe0044000` | `0x08000000` | Metadata có; **native WBA Flash driver chưa có** |
| WL3 | `0x10001ef0` / **2** | `0x40001014` / **4** / `words-minus-one` | `0x40000000` | **`0x10040000`** | Parser/backup UID64; **native WL3 Flash driver chưa có**, không dùng nhầm WLxx |
| MP15 Cortex-M4 | `0x5c005234` / 3 | `null` / 0 / `none` | `0x50081000` | `0x00000000` (không có internal Flash) | Hiển thị UID/debug; `can_flash=false`, `no_internal_flash` |

UID/layout mới được kiểm từ **39 header ST đã ghim commit và SHA-256**, gồm:

- U0: U031/U073/U083; L5: L552/L562; H7R/S: H7R3/H7R7/H7S3/H7S7.
- U3: U335/U345/U356/U366/U375/U385/U396/U3A6/U3B5/U3C5.
- WB0: WB05/WB06/WB07/WB09; WL3: `stm32wl3rx.h`, `stm32wl3xx.h`.
- WBA: 13 header của các layout 2/5/6 trong bảng.
- MP15: `stm32mp157cxx_cm4.h`; bằng chứng này không xác nhận mọi MPU/core.

Xem [dữ kiện và nguồn chính thức](uid_sources.json),
[ma trận driver/UID/HIL](STM32_SUPPORT.md). Số header chứng minh địa chỉ/thể hiện UID,
không chứng minh Flash driver đã chạy được trên mọi SKU. WB05/WB09 có profile UID
nhưng không được suy thành đã có đầy đủ nhánh probe/Flash chỉ từ profile này.

## 2. Các biến thể cũ cũng cần dùng descriptor

| Biến thể | UID base | Size address / encoding | Lý do |
|---|---|---|---|
| F72x/F73x, part `0x452` | `0x1ff07a10` | `0x1ff07a22` / `kib` | Khác layout F7 thông thường |
| H7A3/B3/B0, part `0x480` | `0x08fff800` | `0x08fff80c` / `kib` | Khác H74x/H75x |
| L1 part `0x427`, `0x437` | `0x1ff800d0` | `0x1ff800cc` / `kib` | Khác địa chỉ L1 mặc định |
| L1 part `0x436` | `0x1ff800d0` | `0x1ff800cc` / `l1-category4` | Raw 0 = 384 KiB, raw 1 = 256 KiB; giá trị khác không hợp lệ |
| L1 part `0x429` | `0x1ff80050` | `0x1ff8004c` / `low-byte-kib` | Chỉ low byte biểu diễn KiB |

Các biến thể này và các profile mới yêu cầu client metadata. F1/F4 thông thường
giữ đường legacy tương thích VSIX 0.8.2. Nên dùng descriptor cho tất cả profile
khi probe cung cấp, tránh hai thuật toán guard khác nhau theo family.

## 3. Lệnh và schema

Trong cùng phiên đã SWD scan và attach, đọc `qXfer:memory-map:read`, sau đó:

```text
monitor magic_info
monitor magic_info identity-v1
monitor uid
```

RSP `qRcmd` gửi phần sau chữ `monitor`, ví dụ `magic_info identity-v1`.
`probe.caps` của JSON có `identity-metadata`; UDP discovery không bắt buộc có cap này.
Client có thể đọc câu trả lời mặc định để phát hiện cap, rồi yêu cầu `identity-v1`.
Parser mới phải đọc được UID64 ngay cả khi phản hồi đầu có `can_flash=false`.
Firmware cũ không có cap tiếp tục theo hợp đồng legacy đã hỗ trợ; malformed JSON,
schema lạ hay lỗi UID không được tự hạ xuống generic để bỏ guard.

`identity-v1` xác nhận client hiểu descriptor và thực sự tạo guard tương ứng.
Firmware mặc định vẫn trả UID/descriptor nhưng hạ `can_flash=false`,
`error="identity_metadata_client_required"` cho profile cần client mới nếu các
điều kiện phần cứng còn lại đã hợp lệ. Tham số không bật Flash khi map/callback,
UID, quyền truy cập hoặc signature đang lỗi. Nó không phải cơ chế xác thực.
Mỗi lần attach lại phải lấy metadata mới; không giữ trạng thái bật theo socket cũ.

Ví dụ **dữ liệu host giả lập** cho WB0, không phải mẫu đo trên silicon:

```json
{
  "uid_status": "ok",
  "uid_format": "stm32-u32-words64-hex",
  "uid": "1312111017161514",
  "identity": {
    "schema": 1,
    "device_addr": "0x40000000",
    "flash_size_addr": "0x40001014",
    "flash_size_width": 4,
    "flash_size_encoding": "words-minus-one",
    "uid_addr": "0x10001ef0",
    "uid_words": 2,
    "flash_start": "0x10040000"
  }
}
```

Đây là các trường trong `target` của dòng `MAGIC_INFO_V1 {...}`; `proto` vẫn là 1.
Các trường map/capability/CPUID/device ID và `error` cũ vẫn được giữ.
`device_id` là raw 32-bit register, có thể gồm revision; không chỉ DEV_ID 12-bit.
`flash_size_width` tính bằng **byte**, `uid_words` tính bằng **word 32-bit**.
Địa chỉ là uint32 dạng hex; `flash_size_addr=null,width=0` nghĩa là **không đọc**.
Descriptor thiếu/sai schema/encoding phải chặn managed Flash cho profile cần nó.

Toàn dòng firmware tối đa 1024 byte. Một dòng có thể trải qua nhiều gói RSP `O`;
client nối bytes console theo thứ tự tới newline trước khi parse, không tự chèn
newline giữa các gói. Backend giới hạn 511 ký tự/gói console nên firmware phải
chia gói; JSON không được rút ngắn hoặc bỏ guard để vừa một gói.

## 4. UID, signature và guard bắt buộc

UID có đúng hai định dạng:

| uid_format | uid_words | Chuỗi |
|---|---|---|
| `stm32-u32-words-hex` | 3 | 24 hex lowercase, `%08x(W0)||%08x(W1)||%08x(W2)` |
| `stm32-u32-words64-hex` | 2 | 16 hex lowercase, `%08x(W0)||%08x(W1)` |

Đọc mỗi word bằng giao dịch aligned 32-bit; word trong bộ nhớ little-endian.
Không đảo toàn chuỗi byte, thêm zero, hash UID hoặc đọc word thứ ba của UID64.
Từ chối toàn 0/toàn FF, sai độ dài/format/word count và mọi lỗi AP.
UI, backup, restore, so danh tính và guard đều phải giữ `uid_format` thực.

Trước thao tác đọc backup hoặc xóa/ghi, trong **chính phiên vừa attach**:

1. Kiểm tra map và năng lực hiện tại: `attached && map_valid && can_flash`,
   `uid_status=ok`, `error=null`. Lấy geometry từ memory-map và giới hạn theo
   `flash_usable_kib`/signature; không ép Flash base `0x08000000` hoặc chọn model
   theo DEV_ID chung rồi ghi đè dung lượng factory.
2. So CPUID tại `0xe000ed00`, raw device register tại `identity.device_addr`
   và đúng `uid_words` tại `identity.uid_addr + 4*i` với kết quả đã chuẩn bị.
3. So signature theo bảng dưới. Bất kỳ mismatch/read fault nào đều dừng
   **trước `load`, erase, write hoặc dump**; không dùng metadata cache thay đọc lại.
4. Giữ checksum, compare-sections/readback, offset/bank bounds và quy tắc
   không reset-run backup không bootable của 0.8.2.

| Encoding | Phép đọc/giải mã và guard |
|---|---|
| `kib` | Halfword; raw bằng `flash_signature_kib` |
| `low-byte-kib` | Halfword; `(raw & 0xff)` bằng số KiB |
| `l1-category4` | Halfword; raw phải đúng 0 cho 384 KiB hoặc 1 cho 256 KiB |
| `words-minus-one` | Word 32-bit; bytes = `((raw & 0xffff)+1)*4`, chia hết 1024; `(raw & 0xffff) == KiB*256-1`. Đồng thời `(raw & 0x180000)==0` để chặn Flash secure/SWD-disable |
| `fixed-64k` | Không đọc signature register; phải 64 KiB và `(live_device_id & 0xfff)==0x485`, kèm raw device/CPUID/UID guard và map hợp lệ |
| `none` | Không có internal Flash; có thể hiện UID, luôn từ chối managed Flash |

Raw `0xffff` của `words-minus-one` là **256 KiB hợp lệ**; không áp dụng quy tắc
sentinel halfword KiB vào encoding này. H7R/S chỉ xác nhận internal Flash 64 KiB,
không cộng dung lượng bộ nhớ ngoài vào capacity đó.

## 5. Ánh xạ thay đổi extension từ 0.8.2 lên 0.8.3

| Thành phần | Thay đổi cần thiết |
|---|---|
| `src/probe/target-info.js` | Nhận 2 UID format; validate và giữ `identity`; kiểm schema/uint32/alignment/width/count/encoding; parse được target bị chặn để hiển thị lý do |
| `src/probe/rsp.js` | Nhận cap và gọi `magic_info identity-v1`; giữ descriptor khi normalize target; ưu tiên địa chỉ từ phiên thay `familyMeta`; nối nhiều gói console |
| `src/probe/workflows.js` | Mọi script backup/flash/restore dùng lệnh metadata đúng chế độ và guard theo descriptor. Không hardcode ba UID word/halfword KiB; H7R/S không dereference null |
| `src/core/backup.js` | Nhận UID64, lưu `uidFormat`, driver/family, dynamic mode, `flashStart`, `flashBytes`, regions cần thiết và descriptor. Không chỉ lưu `{cpuid,deviceId,flashKiB,uid}` vì sẽ mất geometry và không restore được dòng ngoài registry |
| `src/core/targets.js`, `src/core/elf.js` và validation liên quan | Dynamic map + UID vẫn là target STM32 có UID; không cần model cố định. Kiểm ELF/vector/RAM theo map, không ép Flash base; giữ kiểm tra ảnh và bounds |
| UI/lịch sử/backup store | Hiển thị UID đúng 16/24 hex; thông báo lỗi client/profile/controller rõ; không báo WBA/WL3 đã nạp được chỉ vì đọc được UID |

Manifest mới cần schema/version hoặc trường mở rộng được kiểm chặt; tiếp tục đọc
backup 96-bit cũ mà không đổi UID/checksum. Khi restore phải inspect chip thật lại,
so UID **cùng format**, CPUID/device và toàn geometry liên quan; descriptor lưu
trong file không được ghi đè descriptor vừa đọc từ chip. Kiểm checksum/length và
phạm vi trước bất kỳ erase nào. Giữ địa chỉ/độ dài trong manifest nhất quán với map.

Mã tham chiếu [uid_guard_reference.cjs](../tools/uid_guard_reference.cjs) đã được
chạy với phản hồi production, gồm parser, read plan, kiểm guard và sinh lệnh GDB.
Đây là mẫu tích hợp cơ chế, chưa phải bản vá extension hoặc bộ validate manifest/UI
hoàn chỉnh. Không copy rồi bỏ các kiểm tra geometry/ELF/backup đang có.

## 6. Kiểm thử và điều kiện nhận bàn giao

Host gate offline gồm **468 ca monitor** (39 header × 12 trạng thái),
**39 phản hồi legacy bị chặn đúng**, **500 kiểm tra guard/mismatch/read fault tham chiếu**,
**506 kiểm tra guard thực của VSIX 0.8.3**, **38 manifest v2 mở lại từ đĩa**,
20 tổ hợp WB0 geometry/controller và các bộ MEM-AP/session hiện có.
Các ca UID64 không đọc word thứ ba; WBA2/5/6 không dùng chung layout; H7R/S kiểm
DEV_ID trước capacity cố định; MP15 không tạo Flash giả. Test console mô phỏng
đúng giới hạn 511 ký tự/gói và parser nhận JSON sau ghép gói.

Các tiêu chí kiểm thử extension cần duy trì khi nâng cấp:

- Chạy fixture trên cả hai lệnh metadata; nhận lỗi `identity_metadata_client_required`
  ở legacy và dùng descriptor khi opt-in; không bật capability từ tên family.
- Hai format UID: format/count/length sai, all-zero/FF, lỗi word cuối; UID64 không
  đọc `base+8`. Đổi UID, CPUID/device hoặc signature đều abort trước thao tác.
- WBA2/5/6, U031/U073, F72/H7A-B/L1: guard dùng đúng địa chỉ/encoding, bỏ registry
  vẫn chạy với dynamic target hợp lệ. WBA/WL3 chưa có native driver vẫn bị chặn.
- Packed size/protection, H7R/S không size register, MP15 UID-only; unknown schema,
  fault, map nhỏ hơn signature, wrap/overlap hoặc thiếu callback phải từ chối.
- Backup → đóng/mở lại extension → restore theo manifest, cả UID64/96, Flash base
  `0x10040000`, ảnh toàn FF/nonbootable, offset giữ bootloader; checksum/UID/geometry
  sai abort trước erase; backup cũ 96-bit vẫn đọc được.
- Chia JSON ở mọi vị trí giữa các gói RSP `O`, gồm giữa một hex address/UID và
  trước newline; chỉ parse khi nhận đủ dòng, malformed/truncated JSON báo lỗi.

Chạy từ folder 01, không truy cập phần cứng:

```powershell
.\.tooling\python-env\Scripts\python.exe .\tools\run_regression.py --cc C:/MinGW/bin/gcc.exe --build --output .cache/firmware-0.8.3/regression
```

Nguồn dữ kiện: [uid_sources.json](uid_sources.json); tái kiểm SHA của ST headers bằng
`tools/update_uid_sources.py --refresh`. Gate thường chỉ đọc dữ kiện đã ghim,
không cần mạng. Phản hồi và audit client:
`.cache/uid_profile_tests/responses.log`, `client-compatibility.json`.

## 7. Lịch sử tạm dừng và tiếp tục nghiệm thu

Ở lần bàn giao đầu, người dùng yêu cầu **tạm dừng nghiệm thu**. ESP32-S3 COM9 đã nhận một candidate
0.8.3 và esptool xác minh hash. Bài F401 vừa khởi chạy dừng ở bước đọc metadata
trước khi tạo backup: console backend cắt JSON ở giới hạn 511 ký tự. **Chưa erase,
load hoặc ghi Flash F401 trong lần này.** Bản backup gốc đầy đủ từ 0.8.2 vẫn được giữ.

Source đã sửa chia gói và bổ sung kiểm thử offline tái hiện lỗi cắt JSON.
Sau khi nhận VSIX 0.8.3 có hash ở đầu tài liệu, người dùng đã yêu cầu tiếp tục.
Bản sửa đã nạp COM9, hash `610c78b2fdc06de77f0fb70b634a19abc3e79ec5092d34b21741b8d280ff2bae`;
F401 nhận đủ JSON và thương lượng `identity-v1`. Xem [README](../README.md) và
`.cache/firmware-0.8.3/extension-0.8.3-acceptance/` cho kết quả nghiệm thu hiện tại.
Các profile mới ngoài F1/F4 vẫn chưa có HIL; không suy nghiệm thu silicon từ host tests.
