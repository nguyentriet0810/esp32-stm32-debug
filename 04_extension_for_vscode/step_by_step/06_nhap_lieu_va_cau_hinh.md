# 06 · Cho người dùng nhập dữ liệu và nhớ lựa chọn

Bài này thay lệnh chào bằng lệnh nhập cổng Discovery. Ta dùng lại `parsePort` đã viết ở bài 02. Vẫn chưa gửi gói tin nào.

## Thay toàn bộ `package.json`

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
            { "command": "magicLab.port", "title": "MAGIC Lab: Chọn cổng" }
        ],
        "configuration": {
            "title": "MAGIC Lab",
            "properties": {
                "magicLab.discoveryPort": {
                    "type": "integer",
                    "default": 22023,
                    "minimum": 1,
                    "maximum": 65535,
                    "description": "Cổng UDP của probe giả trên máy này."
                }
            }
        }
    }
}
```

`configuration.properties` khai báo mục trong Settings. Tên `magicLab.discoveryPort` có phần nhóm là `magicLab` và phần khóa là `discoveryPort`. Giá trị mặc định 22023 dành riêng cho bài tập.

## Thay toàn bộ `src/extension.js`

```js
'use strict';
const vscode = require('vscode');
const { parsePort } = require('../port');

async function choosePort() {
    const settings = vscode.workspace.getConfiguration('magicLab');
    const current = settings.get('discoveryPort', 22023);
    const input = await vscode.window.showInputBox({
        prompt: 'Cổng UDP của probe giả',
        value: String(current)
    });
    if (input === undefined) {
        return;
    }
    try {
        const port = parsePort(input);
        await settings.update('discoveryPort', port, vscode.ConfigurationTarget.Workspace);
        vscode.window.showInformationMessage('Đã lưu cổng ' + port);
    } catch (error) {
        vscode.window.showErrorMessage(error.message);
    }
}

function activate(context) {
    context.subscriptions.push(vscode.commands.registerCommand('magicLab.port', choosePort));
}

module.exports = { activate };
```

`../port` đi từ `src` lên một cấp để tìm `port.js`. `String(current)` biến số thành chữ điền sẵn trong ô. Nếu bấm Esc thì giá trị là `undefined`, lệnh kết thúc mà không ghi. Nếu bấm Enter với ô rỗng, bạn đã gửi chuỗi rỗng cho `parsePort` và sẽ thấy lỗi. Hai tình huống này khác nhau.

## Thử bằng một thư mục trống

1. Trong A tạo thư mục con trống `sandbox` bằng nút **New Folder**. Không cần tạo project STM32.
2. F5 ở A. Ở **B**, chọn **File → Open Folder…** và mở `D:\esp32_debug\magic-lab\sandbox` trong chính cửa sổ thử. Nếu VS Code mở cửa sổ thường, thêm đường dẫn `"${workspaceFolder}/sandbox"` làm phần tử thứ hai trong mảng `args` của `.vscode/launch.json` ở A rồi khởi chạy lại.
3. Trong B nhấn Ctrl+Shift+P, chạy **MAGIC Lab: Chọn cổng**, nhập `22025` rồi Enter. Mở lại lệnh, ô phải hiện 22025. Kiểm tra `sandbox/.vscode/settings.json` từ A. Bạn sẽ thấy khóa `"magicLab.discoveryPort": 22025`. `Workspace` chỉ lưu cho nơi đang mở ở B.
4. Thử `0`, rồi thử Esc. Giá trị đã lưu phải vẫn là 22025. **Đặt lại 22023** để các bài sau bắt được probe giả.

**Lỗi** “no workspace is opened” nghĩa là B chưa mở thư mục để lưu cấu hình. `.vscode/launch.json` ở A dùng để chạy extension. `sandbox/.vscode/settings.json` do B tạo để nhớ cổng. Đừng chép nội dung file này vào file kia.

**Đối chiếu.** Trong [package.json](../package.json) của MAGIC tìm `magicProbe.discoveryPort`. Trong [controller.js](../src/controller.js) tìm `rawSettings` và `updateSetting`. Khi nhiều thư mục cùng mở, MAGIC còn phải chọn đúng thư mục của phiên debug.

---

[Bài 05](05_extension_dau_tien.md) · [Mục lục](README.md) · [Bài 07](07_doc_goi_tin.md)
