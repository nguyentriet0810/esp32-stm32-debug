# 01 · Dùng JavaScript mô tả một probe

Một probe là thiết bị trung gian giữa máy tính và chip cần debug. Tạm coi thông tin của probe là những số và chữ bạn tự viết. Mục tiêu là in tên và biết probe đang bận hay rảnh.

## Bước 1 — Chữ, số và đúng/sai

Tạo `values.js` trong `magic-lab`.

```js
const host = '127.0.0.1';
const port = 2022;
let busy = false;

console.log(host + ':' + port);
console.log(port + 1);
console.log('2022' + 1);
console.log(busy);
busy = true;
console.log(busy);
```

Chạy `node .\values.js`. Tự đoán hai dòng cộng trước khi nhìn kết quả.

```text
127.0.0.1:2022
2023
20221
false
true
```

`2022` là số. `'2022'` là chữ nên cộng với 1 thành chữ ghép. `false` và `true` là hai giá trị kiểu **boolean** (sai và đúng). Dùng `let` nếu sau này cần gán lại tên đó, còn `const` nếu không gán lại. `//` mở đầu chú thích đến hết dòng.

## Bước 2 — Gom các giá trị liên quan

Tạo `probes.js`. Mỗi cặp `{ }` trong danh sách dưới đây tạo một **object** (đối tượng). Mỗi trường có một tên và một giá trị. Cặp `[ ]` tạo **array** (danh sách có thứ tự).

```js
const probes = [
    { name: 'Bàn A', port: 2022, busy: false },
    { name: 'Bàn B', port: 3022, busy: true }
];

console.log(probes.length);
console.log(probes[0].name);

for (const probe of probes) {
    if (probe.busy === true) {
        console.log(probe.name + ' đang bận');
    } else {
        console.log(probe.name + ' rảnh ở cổng ' + probe.port);
    }
}
```

Chạy `node .\probes.js`.

```text
2
Bàn A
Bàn A rảnh ở cổng 2022
Bàn B đang bận
```

- `length` là số phần tử. JavaScript đếm vị trí từ 0. `probes[0].name` lấy trường tên của phần tử đầu.
- `for ... of` lần lượt đặt từng phần tử vào biến `probe`. Vòng đầu `probe` là Bàn A.
- `if` kiểm tra điều kiện trong ngoặc tròn. `===` so sánh cả kiểu và giá trị. `else` chạy khi điều kiện sai. Các dấu ngoặc nhọn ở đây bao quanh nhóm lệnh.
- `probe.busy === true` có thể viết ngắn là `probe.busy` khi bạn biết chắc trường đó là boolean. Chuỗi `'false'` lại được coi là đúng trong `if` vì nó không rỗng.

**Bài tập.** Thêm Bàn C ở cổng 4022, đang rảnh. Dòng đầu phải thành 3. Nhớ dấu phẩy giữa B và C. Sau khi thử, gõ `console.log(probes[0].id);` ở cuối file. Bạn sẽ thấy `undefined` vì chưa có trường `id`. Đây là giá trị đặc biệt cho biết chưa có dữ liệu. Đừng đổi nó thành số 0 vì số 0 có thể là kết quả đo thật.

**Gặp lỗi** `Cannot read properties of undefined` khi dùng `probes[3].name`? Ba phần tử chỉ có vị trí 0, 1, 2.

**Đọc MAGIC.** Mở [discovery.js](../src/probe/discovery.js), tìm `return {` trong `parseDiscoveryReply`. Thử chỉ ra ba trường vừa học. Chưa cần hiểu phần còn lại.

---

[Bài 00](00_chuan_bi.md) · [Mục lục](README.md) · [Bài 02](02_ham_va_module.md)
