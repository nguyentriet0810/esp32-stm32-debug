# Fixture nghiệm thu H503/C562

Ảnh Cortex-M33 tạm, Flash 128 KiB / SRAM 32 KiB. Không cấu hình GPIO, RCC,
option byte hay security. Counter SysTick là số tick quan sát, không cam kết
đơn vị mili giây. Một section nạp đủ Flash để `load`, `compare-sections` và
readback cùng kiểm chứng các byte ở cả hai bank, gồm các khoảng trống.
H503 là geometry mặc định. `--family c5` trong harness chọn C562: Flash 512 KiB /
RAM 128 KiB, stack `0x20020000`, magic `0xc562cafe`; marker được đặt theo hai
bank 256 KiB. Các macro/linker symbol chỉ tham số hóa ảnh thử, không thay firmware
ESP32. Tick không được coi là mili giây ở cả hai family.

| Địa chỉ | Nội dung |
|---|---|
| `0x20000000` | Magic `0x5030cafe` |
| `0x20000004` | Counter vòng lặp |
| `0x20000008` | Chọn `0` busy, `1` WFI, `2` WFE |
| `0x20000018`, `0x200001b8` | Counter SysTick |
| `0x0800e000` | 256 byte `a5`, sector cuối bank 1 |
| `0x08010000` | 256 byte `5a`, sector đầu bank 2 |
| `0x0801ff00` | 256 byte `3c`, cuối bank 2 |

Dùng probe GPIO4 → PA13, GPIO5 → PA14 và nguồn 3V3/GND. Không nối nRST;
`connectUnderReset=false`, reset qua SWD/AIRCR. Cấu hình nguồn Nucleo MB1814:
rút USB CN1/CN3, JP5 trống, JP1 cắm 1–2, JP2/JP6 giữ cắm.

Chỉ chạy qua `tools/test_extension_h503.cjs` với VSIX 0.8.3 đã giải nén trong
folder 01 và **manifest backup gốc đầy đủ đã xác minh của đúng chip**:

```powershell
$env:MAGIC_EXTENSION_ROOT = "$PWD\.cache\extension-0.8.3\extension"
$env:MAGIC_EXTENSION_VERSION = '0.8.3'
node tools/test_extension_h503.cjs <probe-ip> --backup-manifest <original-backup.json> --output .cache/my-h503 --expect-version 0.8.5
node tools/test_extension_h503.cjs <probe-ip> --family c5 --backup-manifest <original-backup.json> --output .cache/my-c562 --expect-version 0.8.5
```

Harness kiểm UID/SHA/dung lượng trước khi ghi và khôi phục toàn bộ Flash trong
`finally`, rồi backup độc lập để đối chiếu từng byte. Không dùng ảnh thử làm bản
gốc khi chạy lại. Chỉ `acceptance-complete-original-restored` cùng `restored=true`
xác nhận lượt nghiệm thu hoàn tất. `test_h503.py` là bài con có ghi Flash, không
tự khôi phục; không chạy riêng trên ứng dụng chưa được sao lưu.
