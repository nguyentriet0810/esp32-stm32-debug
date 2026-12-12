# 04 · Chờ một việc hoàn thành

Khi hỏi probe qua mạng, thời điểm câu trả lời đến không cố định. Học cách chờ bằng đồng hồ giả trước sẽ dễ hơn.

## 1. Hàm có thể được truyền đi

Tạo `callback.js`.

```js
function run(action) {
    action('Bàn A');
}

function printName(name) {
    console.log(name);
}

run(printName);
run((name) => console.log('Xin chào ' + name));
```

Chạy `node .\callback.js`. Bạn thấy `Bàn A` rồi `Xin chào Bàn A`. `printName` là hàm để gọi sau, `printName('Bàn A')` gọi ngay. Dòng cuối dùng **hàm mũi tên**. Đọc `(name) => ...` là “nhận name rồi thực hiện phần sau mũi tên”. Bài 05 sẽ truyền hàm cho một lệnh của VS Code.

## 2. Thử giả lập độ trễ

Tạo `wait.js`.

```js
const { setTimeout: delay } = require('node:timers/promises');

async function askProbe(online) {
    await delay(300);
    if (!online) {
        throw new Error('Hết thời gian chờ');
    }
    return 'Bàn A trả lời';
}

async function main() {
    console.log('1. Bắt đầu');
    try {
        const answer = await askProbe(true);
        console.log('3.', answer);
    } catch (error) {
        console.log('3.', error.message);
    } finally {
        console.log('4. Dọn dẹp');
    }
}

main();
console.log('2. Vẫn làm được việc khác');
```

Chạy `node .\wait.js`. Kết quả có thứ tự **1 → 2 → 3 → 4**. Sau dòng 2 có khoảng nghỉ chừng 0,3 giây.

- `setTimeout: delay` lấy hàm `setTimeout` ra và đổi tên tại file này thành `delay`. Đơn vị là mili giây, 1000 ms = 1 giây.
- Hàm `async` trả về một **Promise**. Nó biểu diễn một việc sẽ có kết quả hoặc lỗi sau này.
- `await` tạm dừng phần còn lại của hàm hiện tại. Khi `main` chờ, dòng in số 2 vẫn chạy. Đây là lý do giao diện có thể tiếp tục làm việc lúc đợi Wi-Fi.
- `catch` xử lý lỗi từ lệnh đang chờ. `finally` chạy dù thành công hay lỗi. Trong MAGIC có thể phải nhả khóa hoặc đóng kết nối ở bước này.

**Tự thử.** Đổi `askProbe(true)` thành `askProbe(false)`. Dòng 3 đổi thành thông báo lỗi, dòng 4 vẫn xuất hiện. Khôi phục `true`. Thử bỏ `await` trước `askProbe(true)`. Lúc này bạn in ra một Promise đang chờ thay vì câu trả lời. Đặt lại `await` trước khi sang bài mới.

**Khi gặp** `await is only valid...`, kiểm tra hàm chứa nó có từ `async` không. Các bài này dùng CommonJS nên đặt `await` bên trong hàm `async`.

**Đọc MAGIC.** Tìm `async operationRun` trong [controller.js](../src/controller.js). Chỉ cần tìm `try` và `finally` rồi xem việc gì phải làm dù người dùng bấm hủy.

---

[Bài 03](03_tu_kiem_thu.md) · [Mục lục](README.md) · [Bài 05](05_extension_dau_tien.md)
