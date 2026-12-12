# 02 · Viết hàm rồi dùng lại ở file khác

**Bài toán.** Một người nhập cổng vào ô chữ, chương trình mạng cần cổng dạng số nguyên từ 1 đến 65535. Ta chỉ chấp nhận chữ số thập phân, cho phép khoảng trắng ở hai đầu.

## Tạo file `port.js`

```js
'use strict';

function parsePort(input) {
    const text = input.trim();
    const port = Number(text);
    if (!/^[0-9]+$/.test(text) || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Cổng phải là số nguyên từ 1 đến 65535');
    }
    return port;
}

module.exports = { parsePort };
```

Đọc từ ngoài vào trong.

1. `'use strict'` giúp phát hiện một số lỗi, ví dụ gán cho tên chưa khai báo.
2. `function` tạo một hàm. `input` là tên tạm của dữ liệu đầu vào, ở đây là chuỗi. Hàm chỉ chạy khi được gọi.
3. `trim()` bỏ khoảng trắng hai đầu. `Number(...)` chuyển sang số. Nếu không chuyển được, kết quả là `NaN`.
4. `/^[0-9]+$/` là một mẫu tìm chữ, còn gọi là biểu thức chính quy. `^` là đầu chuỗi, `[0-9]` là một chữ số, `+` là ít nhất một lần, `$` là cuối chuỗi. `.test(text)` trả đúng hoặc sai. Nhờ vậy `'1e3'` và `'0x10'` bị loại dù Node có thể chuyển chúng thành số.
5. `!` đảo đúng thành sai và ngược lại. `||` nghĩa là “hoặc”. Chỉ cần một điều kiện sai định dạng hoặc ngoài giới hạn là `throw new Error(...)` ngừng hàm và báo lỗi cho nơi gọi.
6. `return` gửi kết quả về chỗ gọi. `module.exports` công khai hàm cho file khác sử dụng. Cách tách file này có tên CommonJS.

## Tạo file `use-port.js` cùng cấp

```js
const ports = require('./port');

for (const input of [' 2022 ', '0', 'abc']) {
    try {
        const result = ports.parsePort(input);
        console.log(result, typeof result);
    } catch (error) {
        console.log('Từ chối', input, error.message);
    }
}
```

Chạy `node .\use-port.js`.

```text
2022 number
Từ chối 0 Cổng phải là số nguyên từ 1 đến 65535
Từ chối abc Cổng phải là số nguyên từ 1 đến 65535
```

`require('./port')` tìm file `port.js` cạnh file gọi. `typeof` hỏi kiểu dữ liệu. Nếu trong `try` có lỗi, JavaScript đi đến `catch`. Nhờ vậy vòng lặp vẫn thử được `'abc'` sau khi từ chối `'0'`. Chạy riêng `node .\port.js` không in gì vì file đó chỉ định nghĩa hàm.

**Một cách viết tương đương** để nhận thẳng hàm từ object xuất ra là `const { parsePort } = require('./port');`. Khi dùng kiểu này, gọi `parsePort(input)`. Dấu ngoặc nhọn ở vế trái lấy trường cùng tên ra thành biến.

**Bài tập.** Thử thêm `'65535'`, `'65536'`, `'1.5'` và chuỗi rỗng. Chỉ giá trị đầu được nhận. Nếu báo `parsePort is not a function`, đối chiếu tên trong `module.exports` và tên ở nơi gọi.

**Đọc MAGIC.** [config.js](../src/core/config.js) có hàm `integer`. Hàm đó kiểm tra số đã được chuyển kiểu. Hàm của bạn xử lý thêm bước nhận chuỗi từ người dùng.

---

[Bài 01](01_javascript.md) · [Mục lục](README.md) · [Bài 03](03_tu_kiem_thu.md)
