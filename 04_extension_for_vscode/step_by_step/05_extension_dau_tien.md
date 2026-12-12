# 05 · Tự làm một lệnh trong VS Code

**Đích đến** là nhấn Ctrl+Shift+P, chọn **MAGIC Lab: Xin chào** và thấy thông báo của chính bạn. Chưa cần kết nối mạng.

## Ba file, ba vai trò

Trong Explorer của `magic-lab`, giữ các file đã làm. Tạo thêm các file sau. Để tạo file nằm trong thư mục con, bấm New File rồi gõ cả tên như `src/extension.js`. VS Code sẽ tạo thư mục còn thiếu.

```text
magic-lab/
├── package.json          VS Code biết lệnh nào được cung cấp
├── src/
│   └── extension.js      việc cần làm khi người dùng chọn lệnh
└── .vscode/
    └── launch.json       cách chạy thử extension bằng F5
```

### 1. Tạo `package.json` ở thư mục gốc

```json
{
    "name": "magic-lab",
    "displayName": "MAGIC Lab",
    "version": "0.0.1",
    "publisher": "local-lab",
    "engines": { "vscode": "^1.90.0" },
    "main": "./src/extension.js",
    "contributes": {
        "commands": [
            { "command": "magicLab.hello", "title": "MAGIC Lab: Xin chào" }
        ]
    }
}
```

Đây là **JSON**, định dạng văn bản để chứa dữ liệu. Phải dùng nháy kép cho tên trường và chuỗi. Đừng thêm dấu phẩy sau phần tử cuối hoặc chèn comment vào `package.json`.

`name` và `publisher` tạo định danh extension. `version` là phiên bản của bạn. `engines.vscode` khai báo bản VS Code tương thích. `main` chỉ file cần nạp. `contributes.commands` là danh sách lệnh. Máy dùng `command`, con người thấy `title`.

### 2. Tạo `src/extension.js`

```js
'use strict';
const vscode = require('vscode');

function sayHello() {
    vscode.window.showInformationMessage('Bạn vừa chạy extension đầu tiên!');
}

function activate(context) {
    const command = vscode.commands.registerCommand('magicLab.hello', sayHello);
    context.subscriptions.push(command);
}

module.exports = { activate };
```

`vscode` là bộ hàm do VS Code cấp khi chạy extension. `window` là nhóm hàm giao diện. `commands` là nhóm hàm quản lý lệnh. `activate` là hàm VS Code gọi để khởi động extension. Với phiên bản đang dùng, lệnh đã khai báo trong `contributes.commands` đủ để kích hoạt khi người dùng gọi lệnh. Xem [hướng dẫn Commands của VS Code](https://code.visualstudio.com/api/extension-guides/command).

`registerCommand` nối mã lệnh với callback. Viết `sayHello`, không thêm `()`, vì ta muốn VS Code gọi nó lúc người dùng chọn lệnh. Hàm đăng ký trả một đối tượng có thể hủy đăng ký. Đưa nó vào danh sách `context.subscriptions` để VS Code dọn khi extension ngừng hoạt động.

### 3. Tạo `.vscode/launch.json`

```json
{
    "version": "0.2.0",
    "configurations": [
        {
            "name": "Chạy MAGIC Lab",
            "type": "extensionHost",
            "request": "launch",
            "runtimeExecutable": "${execPath}",
            "args": ["--extensionDevelopmentPath=${workspaceFolder}"]
        }
    ]
}
```

Giữ nguyên hai đoạn có dấu `$`. VS Code thay `${execPath}` bằng chương trình VS Code đang dùng và `${workspaceFolder}` bằng thư mục bạn mở. `0.2.0` là phiên bản định dạng cấu hình chạy thử, độc lập với phiên bản extension.

## Chạy thử và nhìn tận mắt

1. Cửa sổ **A** mở `magic-lab`. Chọn **File → Save All**, sau đó Ctrl+Shift+D, chọn **Chạy MAGIC Lab** rồi F5. Nếu hiện danh sách chọn debugger, kiểm tra bạn đã mở đúng thư mục chứa `.vscode`.
2. Cửa sổ **B** mới mở có chữ **Extension Development Host** trên tiêu đề. Đây là VS Code chạy thử. Ở **B**, nhấn Ctrl+Shift+P, nhập `MAGIC Lab`, chọn **MAGIC Lab: Xin chào**. Thông báo xuất hiện ở góc dưới. Nếu đã biến mất, mở chuông thông báo.
3. Ở **A**, bấm lề trái cạnh dòng `vscode.window.showInformationMessage(...)` để tạo một chấm đỏ gọi là **breakpoint**. Gọi lại lệnh ở **B**. **A** sẽ dừng ở dòng này trước khi hiển thị thông báo. Nhấn F5 ở **A** để chạy tiếp. Bấm lại chấm đỏ để xóa.
4. Muốn thử thay đổi, nhấn Shift+F5 ở **A** để dừng, sửa chữ trong thông báo, Ctrl+S rồi F5 lại. Các bài sau dùng cách này mỗi lần sửa extension.

**Tự kiểm.** Đổi `title` mà giữ nguyên `command`. Tên hiện trên menu thay đổi, hàm vẫn chạy. Nếu chỉ sửa ID trong một file thì VS Code không tìm được callback. Khôi phục ID `magicLab.hello` ở cả hai file.

**Lỗi hay gặp.** `node src/extension.js` báo thiếu `vscode` vì Node chạy độc lập không có API này. Không cần cài gói tên vscode. Dùng F5 như trên. Nếu chưa thấy lệnh, kiểm tra có đang tìm ở cửa sổ B hay không.

**Đối chiếu.** [Entry point thật](../src/extension.js) khởi tạo một `Controller`. Nó gom nhiều lệnh nên tách phần đăng ký sang [controller.js](../src/controller.js). Tham khảo thêm [vòng chạy thử chính thức](https://code.visualstudio.com/api/get-started/your-first-extension).

---

[Bài 04](04_bat_dong_bo.md) · [Mục lục](README.md) · [Bài 06](06_nhap_lieu_va_cau_hinh.md)
