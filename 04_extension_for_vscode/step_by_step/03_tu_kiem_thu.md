# 03 · Tự kiểm tra mình viết đúng chưa

Chương trình tự kiểm tra gọi là **test**. Mỗi test đưa dữ liệu vào và so kết quả với điều mình kỳ vọng. Ta có thể chạy lại sau mỗi lần sửa, kể cả khi chưa mở extension.

Tạo `port.test.js` cạnh `port.js`.

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePort } = require('./port');

test('Nhận hai đầu giới hạn', function () {
    assert.equal(parsePort('1'), 1);
    assert.equal(parsePort('65535'), 65535);
});

test('Bỏ khoảng trắng và trả về số', function () {
    assert.equal(parsePort(' 2022 '), 2022);
});

test('Chặn dữ liệu không hợp lệ', function () {
    for (const input of ['0', '65536', '', '1.5', '1e3', 'abc']) {
        assert.throws(function () {
            parsePort(input);
        }, /65535/);
    }
});
```

Chạy `node --test .\port.test.js`. Tìm tổng số **3 test đạt, 0 lỗi**. Dấu tích, ngôn ngữ và định dạng thay đổi tùy bản Node.

- `node:` là thư viện có sẵn. Bạn chưa cần tải gì bằng npm.
- `test(tên, hàm)` nhận hai đối số. Ta chuyển cả hàm cho bộ kiểm thử để nó gọi sau. Hàm không có tên ở đây là một **callback**.
- `assert.equal(thực_tế, mong_đợi)` trong bản strict cũng kiểm kiểu. Nếu trả chữ `'2022'` thay vì số `2022` thì test lỗi.
- `assert.throws` nhận một hàm để tự gọi và bắt lỗi. `/65535/` kiểm tra thông báo có chứa 65535. Nếu gọi ngay `assert.throws(parsePort('0'))` thì lỗi đã xảy ra trước khi `assert.throws` bắt đầu.

## Thử làm một test thất bại

Trong `port.js` đổi `port > 65535` thành `port >= 65535`, lưu và chạy lại. Test đầu tiên báo lỗi vì đã vô tình loại cả 65535. Khôi phục `>` và chạy lại đến khi cả ba đạt. Khi đọc lỗi, tìm tên test thất bại và dòng có tên file của mình trước.

**Bài tập.** Muốn giữ quy tắc chỉ nhập số thập phân, hãy thêm `'0x10'` vào danh sách giá trị xấu. Nếu bỏ phần kiểm tra mẫu ở bài 02, test có phát hiện được không? Có, vì `Number('0x10')` cho 16. Giữ lại bước kiểm tra mẫu.

**Đọc MAGIC.** Mở [discovery.test.js](../test/discovery.test.js). Tìm `test(`, đọc tiêu đề và dự đoán dữ liệu bị từ chối trước khi đọc các lệnh bên trong.

---

[Bài 02](02_ham_va_module.md) · [Mục lục](README.md) · [Bài 04](04_bat_dong_bo.md)
