# 00 · Chạy được dòng JavaScript đầu tiên

**Đích của hôm nay** là tự tạo một file, lưu lại, chạy nó và thay đổi kết quả. Chưa cần board, ESP32, tài khoản Marketplace hay kiến thức C.

## Ba thứ bạn sẽ dùng

- **VS Code** là nơi bạn gõ và lưu mã. Một **extension** là chương trình bổ sung chức năng cho VS Code, chẳng hạn thêm lệnh đọc bộ đếm.
- **JavaScript** là ngôn ngữ bạn sẽ viết. File thường có đuôi `.js`.
- **Node.js** chạy file JavaScript trên máy. **PowerShell** là nơi bạn gõ lệnh yêu cầu Node chạy file. **npm** đi cùng bộ cài Node, dùng để lấy thư viện hoặc chạy các việc được đặt tên sẵn.

Nếu VS Code đã mở, chọn **Terminal → New Terminal**. Chọn **PowerShell** ở mũi tên bên cạnh dấu `+` nếu cần. Gõ từng dòng, nhấn Enter sau mỗi dòng. Phần `PS D:\...>` trên màn hình là dấu nhắc, bạn không gõ phần đó.

```powershell
node --version
npm.cmd --version
```

Bạn cần thấy hai số phiên bản. Dự án MAGIC yêu cầu Node từ 22, ở đây dùng Node 24.12.0 và npm 11.6.2. Trong VS Code xem **Help → About**, dự án yêu cầu từ 1.90 trong nhánh 1.x. Nếu thiếu, tải [VS Code Desktop](https://code.visualstudio.com/download) và [Node.js LTS cho Windows](https://nodejs.org/en/download). Sau khi cài, đóng và mở lại VS Code rồi kiểm tra lần nữa. Dùng `npm.cmd` trên Windows để tránh vướng chính sách chạy file `.ps1`.

## Tạo nơi học riêng

1. Giữ cửa sổ đang đọc hướng dẫn. Nhấn **Ctrl+Shift+N** để mở cửa sổ VS Code khác.
2. Chọn **File → Open Folder…**. Trong `D:\esp32_debug` tạo thư mục mới tên `magic-lab` và mở **chính thư mục đó**. Chỉ xác nhận tin cậy nếu đây đúng là thư mục trống bạn vừa tạo.
3. Nhấn **Ctrl+Shift+E** mở Explorer, bấm biểu tượng **New File** cạnh tên thư mục, gõ `hello.js` rồi Enter. Khi bài nói “tạo file”, làm lại bước này. Gõ hai dòng bên dưới vào **file** rồi nhấn **Ctrl+S**.

```js
const name = 'MAGIC';
console.log('Xin chào ' + name);
```

4. Trong cửa sổ `magic-lab` chọn **Terminal → New Terminal**. Gõ vào **terminal**.

```powershell
Get-Location
node .\hello.js
```

Dòng đầu phải cho đường dẫn `D:\esp32_debug\magic-lab`. Nếu sai, chạy `Set-Location D:\esp32_debug\magic-lab` rồi thử lại dòng thứ hai. Kết quả mong đợi là `Xin chào MAGIC`.

## Tại sao lại có dòng chữ này?

`const name` đặt tên cho một giá trị. Dấu `=` gán giá trị bên phải cho tên bên trái. Hai dấu nháy đánh dấu một chuỗi chữ. Dấu `+` nối hai chuỗi. `console.log(...)` in kết quả ra terminal. Dấu `;` kết thúc câu lệnh trong cách viết của dự án.

**Tự thử.** Đổi `'MAGIC'` thành tên của bạn, lưu và nhấn ↑ trong terminal để gọi lại lệnh vừa chạy. Nếu vẫn hiện MAGIC, xem còn chấm tròn trên tab file hay không. Chấm tròn nghĩa là chưa lưu.

**Cố ý tạo lỗi một lần.** Xóa nháy cuối của `'MAGIC'`, lưu và chạy. Node sẽ báo `SyntaxError`, kèm tên file và dòng. Bấm Ctrl+Z trong trình soạn thảo, lưu và chạy lại. Đây là cách tập đọc lỗi.

Từ giờ mọi đường dẫn tương đối trong bài thực hành đều tính từ `magic-lab` trừ khi bài chỉ rõ thư mục khác. `.\` là thư mục hiện tại, `..\` là thư mục cha. Hai thư mục sau nằm cạnh nhau.

```text
D:\esp32_debug\
├── 04_extension_for_vscode\    mã MAGIC để đối chiếu
└── magic-lab\                  nơi tự gõ bài
    └── hello.js
```

---

[Mục lục](README.md) · [Bài 01](01_javascript.md)
