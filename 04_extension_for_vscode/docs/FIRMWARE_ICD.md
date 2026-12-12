# MAGIC Probe ↔ VS Code · ICD v1.4

Bản đối chiếu ngày 12/12/2026 cho VSIX **0.9.0** và firmware tham chiếu **0.8.5**.
Giữ giao thức của thế hệ 0.8.3. Áp dụng trên LAN cho Cortex-Debug (`cortex-debug`)
và STM32CubeIDE for VS Code (`stgdbtarget`). Xem [BB-01](PROBE_HANDOFF_0_9_0.md)
và [BB-02](PROBE_ACCEPTANCE_0_9_0.md) để thực hiện và ghi kết quả.

## Bốn nguyên tắc của ICD v1.4

1. **Lấy Memory Map sau `vAttach` và đối chiếu Flash Signature thực tế**:
   * Driver Black Magic Debug có thể trả `<memory-map>` rộng hơn flash thực (ví dụ **STM32F103C8T6**: map báo `128 KiB`, trong khi thanh ghi `F_SIZE` báo `64 KiB`).
   * Dung lượng sử dụng an toàn (`flash_usable_kib`) luôn bị chặn theo chữ ký phần cứng thực tế (`min(flash_map_kib, flash_signature_kib)`). Với `kib`, giá trị 0, `0xffff`, lỗi đọc hoặc vượt map đều chặn nạp. Áp dụng quy tắc theo đúng encoding trong bảng dưới, đặc biệt với `words-minus-one` và `l1-category4`.
2. **Chuẩn hóa UID về hai định dạng duy nhất (UID96 và UID64)**:
   * `stm32-u32-words-hex`: **UID96** (3 word 32-bit `W0 || W1 || W2`, đúng **24 hex chữ thường** `^[0-9a-f]{24}$`).
   * `stm32-u32-words64-hex`: **UID64** (2 word 32-bit `W0 || W1`, đúng **16 hex chữ thường** `^[0-9a-f]{16}$`, dùng cho **WB0/WL3**).
   * Tuyệt đối không đệm UID64 thành UID96, không đọc word thứ ba của UID64, và luôn từ chối UID toàn `0` hoặc toàn `f`.
   * **Phạm vi sử dụng UID**: UID **chỉ dùng** để nhận diện đúng thiết bị vật lý khi Backup/Restore và guard trước khi xóa/ghi; **không dùng UID để suy đoán mã chip hay dung lượng Flash**.
3. **Trả trạng thái rõ ràng & descriptor `target.identity` schema 1 (`monitor magic_info identity-v1`)**:
   * Phản hồi mặc định `monitor magic_info` công bố cap `"identity-metadata"` (và chặn profile mới bằng `can_flash: false`, `error: "identity_metadata_client_required"` đối với client cũ).
   * Trong **cùng phiên đã attach**, Extension `v0.8.3+` thấy cap `"identity-metadata"` sẽ gửi `monitor magic_info identity-v1` để nhận đầy đủ `target.identity` schema 1 (`device_addr`, `flash_size_addr`, `flash_size_width`, `flash_size_encoding`, `uid_addr`, `uid_words`, `flash_start`).
   * Toàn dòng `MAGIC_INFO_V1 {...}\n` tối đa **1024 bytes**, có thể chia qua nhiều gói console RSP `O` (giới hạn 511 ký tự/gói phía firmware); Extension ghép nguyên chuỗi byte theo thứ tự tới newline trước khi parse và fail-closed nếu bị cắt cụt hoặc sai schema.
   * Chip chưa có native driver (WBA và WL3 tại mốc 0.8.3, đã có driver từ 0.8.4) hoặc không có internal Flash (**MP15** `no_internal_flash`) vẫn hiển thị UID, nhưng `can_flash` luôn là `false`.
4. **Thông tin gắn chặt với đúng phiên đang nạp — Guard sinh từ descriptor**:
   * Đọc lại metadata khi kiểm tra target mới. Không dùng lại UID hay trạng thái cho phép ghi của target cũ.
   * Extension sinh các phép so sánh từ descriptor đã kiểm tra ở bước inspect. Trong mỗi phiên GDB backup, erase, flash hoặc restore, script gọi lại lệnh metadata tương ứng và đọc lại CPUID `0xE000ED00`, raw device ID, UID và signature theo descriptor trước `dump`, `erase_mass` hoặc `load`. Script GDB không phân tích lại JSON để tạo descriptor mới. Driver vẫn phải kiểm tra điều kiện ghi tại thời điểm thực hiện.
   * Backup manifest **version 2** lưu đủ `uidFormat`, `mode`, `driver`/`family`, `flashStart`/`flashBytes`, vùng Flash/RAM và `identity` để restore target ngoài static registry sau khi đóng/mở lại VS Code, vẫn đọc được manifest v1 UID96 cũ và hỗ trợ restore backup trống `0xFF`/không bootable. Khi restore, metadata live đọc từ chip thật luôn được đối chiếu lại và không bao giờ bị ghi đè bởi descriptor lưu trong file backup.

---

## Tổng quan 3 kênh giao tiếp trên mạng LAN

| Kênh | Giao thức | Cổng mặc định | Mức độ | Vai trò |
|---|---|---|---|---|
| 1. Debug, Memory-Map & `magic_info` | TCP (RSP) | `2022` | **Bắt buộc** | Black Magic Debug GDB RSP (`swd_scan`, `vAttach`, `qXfer:memory-map:read`, `monitor magic_info`, `m/M`, `vFlash*`, `vRun`) |
| 2. LAN Discovery | UDP | `2023` | **Bắt buộc khi lưu `probeId`** | Tự phát hiện probe trên LAN, định danh `probeId`, tự phục hồi IP DHCP, báo `busy` & `caps` |
| 3. Live Watch MEM-AP | TCP (NDJSON) | `2024` | **Tùy chọn (`caps`)** | Đọc batch RAM qua SWD AHB-AP/MEM-AP **không dừng CPU** |

---

## Kênh 1 — TCP GDB RSP (Cổng `2022`, Bắt buộc)

### 1. Danh sách lệnh RSP tiêu chuẩn
1. **Extended remote**: `$!#21` → `$OK#9a`.
2. **Monitor commands qua `qRcmd,<hex>`** (output qua `O<hex>`, kết thúc `OK`):
   * `version` → output **phải chứa `Black Magic Probe`**.
   * `connect_rst enable` / `connect_rst disable` → `OK`.
   * `frequency <Hz>` (`1000..8000000`) → `OK`.
   * `swd_scan` → bảng `Available Targets:` có số thứ tự thập phân 1–16, giữ tiền tố driver chuẩn BMD (`STM32C0/C5/F0..F7/G0/G4/H5/H7/L0..L4/U5/WB/WL`, `nRF52`, `RP2040`...), kết thúc `OK`.
   * `magic_info` và `magic_info identity-v1` theo mục 2 cho firmware tham chiếu.
3. **Attach, Memory Map & Reset**:
   * `vAttach;<hex-target-index>` → stop reply `T05...` hoặc `S05...` (lỗi `E..`).
   * `qXfer:memory-map:read::<offsetHex>,<lenHex>` → trả `m<xml>` (còn tiếp) / `l<xml>` (gói cuối), client hỏi từng đoạn tối đa `0x3ff` byte, XML ASCII tối đa 65536 byte. Không gửi `m` rỗng. Trả gói rỗng ngay lần đầu chỉ dành cho firmware cũ thiếu map. Client có thể chuyển sang inspect GDB tĩnh, thiếu hình học thì không nạp với offset khác 0.
   * `vRun;` → reset-halt target, trả `T05...` / `S05...`.
4. **Memory & Flash**:
   * `m<addr>,<len>` / `M<addr>,<len>:<hex>` (hỗ trợ đọc 2, 4, 12 bytes little-endian cho CPUID, DBGMCU, FLASH_SIZE, UID).
   * `vFlashErase`, `vFlashWrite`, `vFlashDone`, `g`/`G`, `p`/`P`, `Z`/`z`, `c`, `s`, `Ctrl-C (0x03)`, `D` (detach).

### 2. Đặc tả lệnh `monitor magic_info` (Phản hồi Identity/Capability có cấu trúc trong cùng phiên GDB)

Sau khi `vAttach;<index>`, Extension gửi `qRcmd` cho chuỗi `magic_info` ngay trên **chính socket GDB đó**.
Mỗi lệnh trả về một dòng console output (gói `O<hex>`) bắt đầu bằng tiền tố **`MAGIC_INFO_V1 `** theo sau là JSON hợp lệ (tối đa **1024 bytes**), rồi kết thúc bằng `OK`.

Ví dụ minh họa sau khi đã gọi `magic_info identity-v1` trên WB06

```text
MAGIC_INFO_V1 {"proto":1,"probe":{"fw":"0.8.5","caps":["swd","connect-rst","memory-map","magic-info","identity-metadata","live-watch"]},"target":{"attached":true,"driver":"STM32WB06 M0+","family":"STM32WB0","cpuid":"0x410cc601","device_id":"0x00000021","flash_map_kib":256,"flash_signature_kib":256,"flash_usable_kib":256,"map_valid":true,"can_flash":true,"uid_status":"ok","uid_format":"stm32-u32-words64-hex","uid":"1312111017161514","identity":{"schema":1,"device_addr":"0x40000000","flash_size_addr":"0x40001014","flash_size_width":4,"flash_size_encoding":"words-minus-one","uid_addr":"0x10001ef0","uid_words":2,"flash_start":"0x10040000"},"error":null}}
```

#### Quy ước 6 `flash_size_encoding` trong `target.identity` (schema `1`)

| `flash_size_encoding` | `flash_size_width` | `flash_size_addr` | Phép giải mã & Guard bắt buộc |
|---|---|---|---|
| `kib` | `2` | uint32 (căn 2B) | Halfword = `flash_signature_kib` (U0, U3, L5, F1/F4/F72/H7A-B/WBA...) |
| `low-byte-kib` | `2` | uint32 (căn 2B) | `(halfword & 0xff) == flash_signature_kib` (L1 part `0x429`) |
| `l1-category4` | `2` | uint32 (căn 2B) | `raw == 0` (384 KiB) hoặc `raw == 1` (256 KiB); giá trị khác lỗi (L1 part `0x436`) |
| `words-minus-one` | `4` | uint32 (căn 4B) | `((raw & 0xffff)+1)*4 / 1024 == KiB` (raw `0xffff` = 256 KiB hợp lệ) **và** `(raw & 0x180000) == 0` (WB0/WL3, `flash_start=0x10040000`) |
| `fixed-64k` | `0` | `null` | Không đọc thanh ghi size; bắt buộc 64 KiB và live `(device_id & 0xfff) == 0x485` (H7R/S) |
| `none` | `0` | `null` | Không có internal Flash; hiển thị UID, luôn chặn managed Flash (MP15 CM4) |

#### Schema chuẩn của `MAGIC_INFO_V1`

| Trường | Kiểu | Bắt buộc | Quy ước & Ý nghĩa |
|---|---|---|---|
| `proto` | integer | Có | Phiên bản cấu trúc `magic_info`; hiện tại là `1` |
| `probe.fw` | string | Tùy chọn | Phiên bản firmware ESP32-S3 |
| `probe.caps` | `string[]` | Có | Các khả năng probe công bố (`"swd"`, `"connect-rst"`, `"memory-map"`, `"magic-info"`, `"live-watch"`) |
| `target.attached` | boolean | Có | `true` nếu đang attach hợp lệ trong phiên GDB hiện tại |
| `target.driver` | string | Có | Tên driver target thực tế của Black Magic Debug |
| `target.family` | string \| null | Tùy chọn | Họ chip chuẩn hóa (ví dụ `"STM32F1"`, `"STM32F4"`, `"STM32H7"`, hoặc `null`) |
| `target.cpuid` | hex string / int | Có | Giá trị `CPUID` (`0xE000ED00`) của phiên hiện tại |
| `target.device_id` | hex string / int \| null | Tùy chọn | Giá trị `DBGMCU_IDCODE` nếu chip có |
| `target.flash_map_kib` | integer \| null | Có | Tổng dung lượng Flash (KiB) theo `<memory-map>` của driver |
| `target.flash_signature_kib` | integer \| null | Tùy chọn | Dung lượng Flash (KiB) đọc từ thanh ghi chữ ký phần cứng (ví dụ `64` cho F103C8 dù map báo `128`) |
| `target.flash_usable_kib` | integer \| null | Có | Dung lượng Flash được phép nạp/backup an toàn (`<= min(flash_map_kib, flash_signature_kib)`) |
| `target.map_valid` | boolean | Có | `true` nếu `<memory-map>` hợp lệ cho target hiện tại; `false` sẽ chặn nạp |
| `target.can_flash` | boolean | Có | `true` nếu driver có khả năng xóa/nạp flash cho target này; `false` chỉ cho Attach debug |
| `target.uid_status` | string | Có | `"ok"` (đọc được UID chuẩn), `"unsupported"` (chip không có UID ST), hoặc `"read_error"` (lỗi đọc/RDP → chặn nạp) |
| `target.uid_format` | string \| null | Khi `uid_status == "ok"` | UID96 dùng `stm32-u32-words-hex`, UID64 dùng `stm32-u32-words64-hex` |
| `target.uid` | string \| null | Khi `uid_status == "ok"` | Chuỗi 24 hoặc 16 hex chữ thường đúng định dạng UID (không được toàn `0` hoặc toàn `f`) |
| `target.identity` | object | Khi thương lượng profile STM32 cho phép ghi | `schema: 1`, `device_addr`, `flash_size_addr`, `flash_size_width`, `flash_size_encoding`, `uid_addr`, `uid_words`, `flash_start`. Địa chỉ dạng hex hoặc uint32. |
| `target.error` | string \| null | Có | Thông báo lỗi cụ thể khi `map_valid`, `can_flash` hoặc `uid_status` bất thường; `null` khi bình thường |

> **Tương thích ngược khi firmware chưa cài `monitor magic_info`**: Chỉ khi phản hồi RSP trống báo không hỗ trợ lệnh, extension mới dùng `<memory-map>` qua `qXfer:memory-map:read::` rồi tự đọc trực tiếp `CPUID`, `DBGMCU_IDCODE`, `FLASH_SIZE` (2 bytes) và `UID` (12 bytes theo chuẩn `stm32-u32-words-hex`) qua lệnh RSP `m<addr>,<len>` và tự đối chiếu `min(map, signature)`. Phản hồi lệnh thành công nhưng thiếu metadata, lỗi giao thức hoặc signature STM32 legacy không hợp lệ sẽ dừng thao tác.

### 3. Bảng tham khảo một số layout STM32 cũ

Chỉ dùng khi xác nhận đúng biến thể. Ưu tiên `target.identity` do firmware cung cấp.
Không dùng bảng chung để thay descriptor của các biến thể có layout riêng.

| Họ STM32 | `DBGMCU_IDCODE` | `FLASH_SIZE` (16-bit KiB) | `UID_BASE` (3 × uint32 LE) |
|---|---|---|---|
| STM32C0 | `0x40015800` | `0x1FFF75A0` | `0x1FFF7550` |
| STM32C5 / H5 *(AHB3)* | `0x44024000` | `0x08FFF80C` | `0x08FFF800` |
| STM32F1 | `0xE0042000` | `0x1FFFF7E0` | `0x1FFFF7E8` |
| STM32F0 | `0x40015800` | `0x1FFFF7CC` | `0x1FFFF7AC` |
| STM32F3 | `0xE0042000` | `0x1FFFF7CC` | `0x1FFFF7AC` |
| STM32F2 / F4 | `0xE0042000` | `0x1FFF7A22` | `0x1FFF7A10` |
| STM32F7 | `0xE0042000` | `0x1FF0F442` | `0x1FF0F420` |
| STM32G0 | `0x40015800` | `0x1FFF75E0` | `0x1FFF7590` |
| STM32G4 / L4 / WB / WL | `0xE0042000` | `0x1FFF75E0` | `0x1FFF7590` |
| STM32H7 | `0x5C001000` | `0x1FF1E880` | `0x1FF1E800` |
| STM32L0 | `0x40015800` | `0x1FF8007C` | `0x1FF80050` |
| STM32L1 | `0xE0042000` | `0x1FF8004C` | `0x1FF80050` |
| STM32U5 | `0xE0044000` | `0x0BFA07A0` | `0x0BFA0700` |

> **Lưu ý phần cứng cho STM32H5 & STM32C5** *(RM0481/RM0492/RM0522)*: `DBGMCU` trên bus AHB3 của CPU (đọc qua AHB-AP / GDB RSP) nằm tại **`0x44024000`** (`0xE0044000` chỉ là alias Debug-APB AP0). Vùng RO Flash chứa `UID_BASE` (`0x08FFF800`) và `FLASHSIZE_BASE` (`0x08FFF80C`) phải đọc đúng độ rộng căn hàng (**32-bit word** cho UID, **16-bit halfword** cho `FLASH_SIZE`) — không đọc từng byte riêng lẻ để tránh BusFault.

### 4. Ví dụ XML `<memory-map>` chuẩn (giữ nguyên chuẩn GDB)
```xml
<memory-map>
  <memory type="ram" start="0x20000000" length="0x20000"/>
  <memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x4000</property></memory>
  <memory type="flash" start="0x08010000" length="0x10000"><property name="blocksize">0x10000</property></memory>
  <memory type="flash" start="0x08020000" length="0x60000"><property name="blocksize">0x20000</property></memory>
</memory-map>
```

**Bảo vệ bootloader.** Vùng RAM và Flash phải có độ dài dương, không chồng lấn và không vượt không gian địa chỉ 32 bit. Xuất `blocksize` bằng số byte của sector xóa, là lũy thừa hai. Địa chỉ đầu và độ dài vùng đều phải là bội của `blocksize`. Tách vùng khi sector thay đổi như XML trên. Trường `magicProbe.flashOffset` là độ lệch tính từ Flash base, bội `0x400` từ 0 đến `0x100000`. Khi khác 0, địa chỉ đầu ảnh phải trùng biên sector theo XML đang đọc. Với ví dụ trên, `0x400` bị từ chối và `0x4000` phù hợp nếu ELF link tại `0x08004000`. Không suy ra ranh giới xóa từ tổng dung lượng Flash.

### 5. Hành vi socket & tương thích 2 Debugger (Cortex-Debug & STM32CubeIDE for VS Code)
* Chỉ một chủ GDB. Khi có chủ, công bố `busy=true`. Hoàn tất cleanup sau detach hoặc lỗi socket trước khi nhả quyền. Firmware 0.8.5 có cửa sổ chờ chuyển giao tối đa 200 ms khi phiên trước đang detach hoặc chưa giữ target. Từ chối client cạnh tranh nếu vẫn bận. Cửa sổ này không phải thời hạn phát hiện mọi lỗi mạng.
* Nên bật `TCP_NODELAY`. Hỗ trợ `vRun;` trả `Txx` hoặc `Sxx` để adapter thực hiện reset. Không tự reset khi chỉ nhận kết nối TCP.

---

## Kênh 2 — UDP LAN Discovery (Cổng `2023`, Protocol v1)

Kế thừa [docs/DISCOVERY_PROTOCOL.md](DISCOVERY_PROTOCOL.md):
* **Request**: `MAGIC_DISCOVER_V1` (17 bytes UTF-8) gửi UDP unicast hoặc broadcast cổng `2023`.
* **Response** (Unicast về `rinfo.address:rinfo.port`, tối đa 512 bytes):
```json
{
    "proto": 1,
    "id": "magic-001122334455",
    "name": "MAGIC S3 Probe",
    "port": 2022,
    "fw": "0.8.5",
    "mode": "sta",
    "busy": false,
    "rssi": -52,
    "caps": ["swd", "connect-rst", "memory-map", "magic-info", "live-watch"],
    "liveWatchPort": 2024
}
```
* **Lưu ý bảo mật**: Extension luôn lấy địa chỉ kết nối từ `rinfo.address`, không tin trường IP trong JSON.

---

## Kênh 3 — TCP Live Watch Non-Intrusive MEM-AP (Cổng `2024`, Tùy chọn)

Chỉ đọc RAM qua MEM-AP, không halt CPU. Chuyển yêu cầu đến luồng sở hữu SWD, tránh truy cập đồng thời với GDB. Một JSON UTF-8 mỗi dòng, kết thúc bằng LF. Giữ trong giới hạn firmware 4096 byte kể cả LF. Giới hạn bộ đệm phía client 16384 byte không tăng giới hạn firmware.

```ndjson
{"op":"ping"}
{"ok":true,"proto":1,"maxItems":32,"maxBytes":1024}
{"op":"read","items":[{"addr":536870912,"len":4}]}
{"ok":true,"ts":123456,"data":["01000000"]}
```

Trên đây là hai cặp hỏi/đáp theo thứ tự. Mỗi batch 1–32 mục, 1–256 byte/mục, tối đa 1024 byte tổng. Giữ thứ tự và số phần tử. Mỗi phần tử là hex theo thứ tự byte bộ nhớ (ví dụ trên là uint32 LE bằng 1) hoặc `null` khi đọc lỗi. Khi bận có thể trả `{"ok":false,"code":"SWD_BUSY","error":"SWD_BUSY"}`. Client chờ lần poll kế, kể cả trường hợp sleep. Lỗi toàn yêu cầu khác gồm `NO_TARGET`, `MEM_FAULT` và `BAD_REQUEST`.

Client dùng 1–20 Hz, mặc định 5 Hz và timeout yêu cầu 3 giây. Khi mất socket đang chạy có ID, client thử lại sau 500, 1000, 2000 ms. Mỗi lần xác minh UDP và ping lại. Phản hồi đọc thành công đủ số phần tử đặt lại bộ đếm. Stop hủy thử lại.

---

## Kiểm chứng đồng bộ giữa Firmware ESP32-S3 và Extension

```powershell
# Tại 04_extension_for_vscode, thay IP ví dụ bằng địa chỉ probe thử đã xác minh
npm.cmd run compliance -- 192.0.2.10 2022 2023

# Từ 04_extension_for_vscode, chạy một mock, rồi mở terminal khác chạy
# npm.cmd run compliance -- 127.0.0.1 2022 2023
npm.cmd run mock -- --host 127.0.0.1 --chip wb06            # STM32WB06 UID64 + packed words-minus-one @ 0x10040000
npm.cmd run mock -- --host 127.0.0.1 --chip u031            # STM32U031 64 KiB (identity-v1)
npm.cmd run mock -- --host 127.0.0.1 --chip h7rs            # STM32H7RS fixed-64k (no size reg, DEV_ID 0x485)
npm.cmd run mock -- --host 127.0.0.1 --chip mp15            # STM32MP15 CM4 UID-only (no_internal_flash)
npm.cmd run mock -- --host 127.0.0.1 --chip f103c8-128map   # F103C8: map 128 KiB nhưng signature 64 KiB
npm.cmd run mock -- --host 127.0.0.1 --chip c031            # STM32C031 32 KiB (RM0490)
npm.cmd run mock -- --host 127.0.0.1 --chip h563            # STM32H563 2 MiB (RM0481)
npm.cmd run mock -- --host 127.0.0.1 --chip c5a3            # STM32C5A3 1 MiB (RM0522)
npm.cmd run mock -- --host 127.0.0.1 --chip readonly        # Chip chưa hỗ trợ nạp (can_flash=false)
npm.cmd run mock -- --host 127.0.0.1 --chip h743            # STM32H7 2 MiB + UID
npm.cmd run mock -- --host 127.0.0.1 --chip nrf52           # Chip hãng khác @ 0x00000000
```

### Checklist nghiệm thu bàn giao Firmware ESP32-S3

Compliance có thể halt target. Kết quả tổng hợp cho phép WARN/SKIP. Cần kiểm tra thủ công mẫu RAM khác `null` và hoàn thành [BB-02](PROBE_ACCEPTANCE_0_9_0.md) cho cấu hình muốn công bố.

- [ ] **Kênh 1 (Bắt buộc)**: `npm.cmd run compliance -- <ip>` đạt PASS cho TCP RSP, `monitor version`, `monitor swd_scan`, `<memory-map>` XML sau `vAttach` và `monitor magic_info` (`MAGIC_INFO_V1`).
- [ ] **Hợp đồng 4 điểm**: F103C8 báo đúng `flash_signature_kib: 64` / `flash_usable_kib: 64` dù map 128 KiB; UID đúng chuẩn `stm32-u32-words-hex` 24 hex; chip chưa hỗ trợ nạp trả `can_flash: false` + `error` rõ ràng; đọc lại đúng thông tin phiên hiện tại sau reconnect/đổi mạch.
- [ ] **Kênh 2 (khi lưu ID)**: UDP Discovery `:2023` trả đúng `id`, `name`, `port`, `busy`, thêm `rssi` khi có và `liveWatchPort` khi quảng bá `live-watch` và tự cập nhật `busy: true` khi cổng `2022` đang có phiên GDB.
- [ ] **Kênh 3 (Tùy chọn)**: TCP Live Watch `:2024` đọc MEM-AP không halt CPU, trả `SWD_BUSY` khi đang nạp flash và không làm rớt phiên debug trên `:2022`.
- [ ] **Kiểm thử 2 Debugger trên mạch thật**: F5 Launch/Attach/Breakpoint/Step/Restart ổn định trên cả **Cortex-Debug** và **STM32CubeIDE for VS Code (`stgdbtarget`)**.
