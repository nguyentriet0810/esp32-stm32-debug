# 13 · Hiểu cách MAGIC bảo vệ Flash và backup

Bài này dùng dữ liệu tự tạo trong RAM của máy tính. Không chạy lệnh nạp, xóa hoặc khôi phục trên board. Bạn sẽ tự viết test chứng minh vì sao một ảnh có thể bị từ chối.

## 1. Sáu thông tin dễ lẫn

| Thông tin | Câu hỏi nó trả lời |
|---|---|
| `probeId` | Đang nói chuyện với ESP32 nào? |
| UID của chip | Probe đang nối tới con STM32 nào? |
| Memory map | Driver liệt kê những vùng địa chỉ Flash/RAM nào? |
| Flash signature | Chip báo dung lượng Flash bao nhiêu? Đây là giá trị dung lượng, không phải chữ ký số. |
| `blocksize` | Phần cứng xóa tối thiểu bao nhiêu byte một lần trong vùng này? |
| SHA-256 | Dữ liệu có thay đổi so với lúc tính mã băm hay không? |

**1 KiB = 1024 byte.** Ví dụ F103 có map 128 KiB và thanh ghi báo 64 KiB. Nếu chỉ xem map thì ta có thể chạm 64 KiB vượt dung lượng xác nhận. Khi signature vượt map, phần mềm cũng phải dừng để kiểm tra sự bất nhất.

## 2. Tự kiểm tra hai rủi ro bằng code thật

Tạo `flash.test.js` ở gốc `magic-lab`.

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { reconcileFlashBounds } = require('../04_extension_for_vscode/src/probe/target-info');
const { validateTargetImage, verifyReadback } = require('../04_extension_for_vscode/src/core/elf');

test('Giới hạn dung lượng theo thanh ghi', () => {
    const input = { mapFlashBytes: 128 * 1024, signatureKiB: 64, flashSizeEncoding: 'kib' };
    const bounds = reconcileFlashBounds(input);
    assert.equal(bounds.flashBytes, 65536);
    assert.throws(() => reconcileFlashBounds({ ...input, signatureKiB: 256 }), /exceeds/);
});

test('Ứng dụng không được dùng chung sector xóa với bootloader', () => {
    const base = 0x08000000;
    const target = {
        mode: 'memory-map',
        flashStart: base,
        flashBytes: 65536,
        ramRegions: [{ start: 0x20000000, end: 0x20010000 }],
        eraseRegions: [{ start: base, end: base + 65536, blockSize: 0x4000 }]
    };
    function image(offset) {
        return { start: base + offset, end: base + offset + 512, stack: 0x20001000 };
    }
    assert.throws(() => validateTargetImage(image(0x400), target), /erase block/);
    assert.doesNotThrow(() => validateTargetImage(image(0x4000), target));
});

test('Phát hiện byte đọc lại khác ảnh ban đầu', () => {
    const image = {
        start: 100, end: 103, buffer: Buffer.from([1, 2, 3]),
        segments: [{ address: 100, fileOffset: 0, size: 3 }]
    };
    verifyReadback(image, Buffer.from([1, 2, 3]));
    assert.throws(() => verifyReadback(image, Buffer.from([1, 2, 4])), /mismatch/);
});
```

Chạy `node --test .\flash.test.js`. Cần thấy **3 test đạt**. `assert.doesNotThrow` xác nhận thao tác không báo lỗi. Dữ liệu test thứ hai chỉ đủ để kiểm tra phạm vi và stack, chưa phải một ELF hợp lệ để nạp.

## 3. Vẽ thử sector đầu

Bootloader là chương trình chạy trước ứng dụng. Trong ví dụ, ta muốn giữ vùng đầu Flash cho nó. Một sector có kích thước `0x4000` = 16 KiB.

```text
0x08000000       0x08000400                    0x08004000
| đầu sector 0   | vẫn trong sector 0          | đầu sector 1
|<--------------- 16 KiB --------------------->|
```

Ứng dụng bắt đầu ở offset `0x400` đã căn 1 KiB. Nhưng xóa sector chứa địa chỉ này vẫn xóa cả đầu Flash. Ở `0x4000` thì sector bắt đầu đúng tại ranh giới ứng dụng. Con số này chỉ đúng cho ví dụ đã cho. Khi thiếu kích thước sector và offset khác 0, MAGIC phải từ chối. Đặt `magicProbe.flashOffset` không tự dịch chuyển chương trình trong ELF.

**Bài tập.** Trong test thứ hai, ngay sau `assert.doesNotThrow` thêm hai dòng sau. Chạy lại, số test vẫn là 3 vì chỉ thêm phép kiểm vào một test đã có.

```js
delete target.eraseRegions;
assert.throws(() => validateTargetImage(image(0x4000), target), /blocksize/);
```

## 4. Từ xác định chip đến đọc lại

1. [rsp.js](../src/probe/rsp.js) → `probeInspectTarget` lấy XML sau khi attach, hỏi `magic_info` và thương lượng `identity-v1` nếu firmware công bố khả năng đó. [memory-map.js](../src/probe/memory-map.js) giữ riêng hình học sector.
2. [target-info.js](../src/probe/target-info.js) → `buildDescriptorGuardPlan`. Descriptor là dữ liệu firmware mô tả địa chỉ, độ rộng và cách giải mã thanh ghi. UID64 có hai word 32 bit, UID96 có ba. Không đoán địa chỉ của chip mới từ tên gần giống. Chỉ thêm profile đúng schema là đủ khi các quy tắc hiện tại đã hiểu đầy đủ phần cứng đó.
3. [probe-service.js](../src/probe/probe-service.js) → `prepareFlash`, `flash`, `programInternal`. So lại hash ELF sau bước xem xét. Lưu bản sao trước thao tác ghi. Mỗi phiên GDB kiểm tra lại danh tính vì có thể ai đó đã rút chip.
4. [backup.js](../src/core/backup.js) → `saveManifest` và `readBackup`. `backup.bin` là dữ liệu gốc, `backup.json` là phiếu mô tả danh tính, phạm vi và hash. [backup-store.js](../src/core/backup-store.js) quản lý danh sách bản sao.
5. [workflows.js](../src/probe/workflows.js) tạo lệnh GDB, [gdb.js](../src/probe/gdb.js) chạy tiến trình có thời hạn, [elf.js](../src/core/elf.js) → `verifyReadback` so các byte thực sự thuộc ảnh. Khoảng trống giữa các section không đại diện dữ liệu phải ghi.
6. `prepareRestore` so bản sao với chip đang kết nối. Restore toàn bank có thể ghi cả bootloader. Backup toàn `0xFF` có thể hợp lệ nhưng không có chương trình để chạy. Không tự động chạy một ảnh như vậy.

**Câu hỏi.** Nếu ESP32 vẫn giữ ID nhưng thay chip cùng loại thì nên kiểm gì? So lại UID của chip và hình học Flash từ phiên hiện tại. Cùng loại và cùng probe chưa chứng minh đây là chip đã sao lưu.

Xem thêm [các test bootloader](../test/bootloader-offset.test.js) và [test metadata](../test/identity-v1.test.js). Khi test bảo vệ báo lỗi, hãy tìm nguyên nhân trước khi sửa điều kiện kiểm tra.

---

[Bài 12](12_f5_va_attach.md) · [Mục lục](README.md) · [Bài 14](14_them_lenh_vao_magic.md)
