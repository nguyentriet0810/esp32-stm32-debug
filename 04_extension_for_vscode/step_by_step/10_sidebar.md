# 10 · Đưa kết quả lên thanh bên VS Code

Bạn đã có chương trình chạy từ terminal. Giờ nối nó vào VS Code bằng một **view**, tức một vùng giao diện. Mục tiêu là hình dung được đường đi của một cú bấm.

```text
Người dùng chọn lệnh → tìm probe → đọc bộ đếm
           ↓ khi có kết quả hoặc lỗi
     thay đổi dữ liệu → báo cho VS Code → VS Code vẽ lại các dòng
```

## Kiểm tra trước khi ghép

Trong A chạy `node .\read.js`. Nếu chưa thấy số, xử lý bài 08 và 09 trước. Dừng phiên F5 cũ bằng Shift+F5. Giữ mock chạy.

**Giữ lại lệnh chọn cổng** bằng cách chuyển nó sang file riêng. Tạo `src/settings.js`.

```js
const vscode = require('vscode');
const { parsePort } = require('../port');

function getPort() {
    return vscode.workspace.getConfiguration('magicLab').get('discoveryPort', 22023);
}

async function choosePort() {
    const input = await vscode.window.showInputBox({
        prompt: 'Cổng UDP của probe giả',
        value: String(getPort())
    });
    if (input === undefined) { return; }
    try {
        const settings = vscode.workspace.getConfiguration('magicLab');
        await settings.update('discoveryPort', parsePort(input), vscode.ConfigurationTarget.Workspace);
        vscode.window.showInformationMessage('Đã lưu. Chọn Đọc bộ đếm để thử.');
    } catch (error) {
        vscode.window.showErrorMessage(error.message);
    }
}

module.exports = { getPort, choosePort };
```

## Thay toàn bộ `package.json`

```json
{
    "name": "magic-lab",
    "displayName": "MAGIC Lab",
    "description": "Đọc bộ đếm từ probe giả trên máy tính.",
    "version": "0.0.1",
    "publisher": "local-lab",
    "engines": { "vscode": "^1.90.0" },
    "main": "./src/extension.js",
    "contributes": {
        "commands": [
            { "command": "magicLab.port", "title": "MAGIC Lab: Chọn cổng" },
            { "command": "magicLab.read", "title": "MAGIC Lab: Đọc bộ đếm", "icon": "$(refresh)" }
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
        },
        "views": {
            "explorer": [{ "id": "magicLab.counter", "name": "MAGIC Lab" }]
        },
        "menus": {
            "view/title": [
                { "command": "magicLab.read", "when": "view == magicLab.counter", "group": "navigation" }
            ]
        }
    }
}
```

`views.explorer` đặt vùng mới trong Explorer. `view/title` đặt nút ở tiêu đề của vùng. Điều kiện `when` giới hạn nút ở đúng view. Nút và Command Palette dùng chung một lệnh. Lưu ý `magicLab.counter` là ID giao diện còn `magicLab.read` là ID hành động.

## Thay toàn bộ `src/extension.js`

```js
'use strict';
const vscode = require('vscode');
const { choosePort, getPort } = require('./settings');
const { findProbe } = require('./find');
const { readCounter } = require('./counter');

function activate(context) {
    const changed = new vscode.EventEmitter();
    let rows = ['Bấm nút làm mới để đọc'];
    let reading = false;

    const provider = {
        onDidChangeTreeData: changed.event,
        getChildren(element) {
            if (element) { return []; }
            return rows;
        },
        getTreeItem(text) {
            return new vscode.TreeItem(text);
        }
    };

    async function refresh() {
        if (reading) { return; }
        reading = true;
        rows = ['Đang đọc...'];
        changed.fire();
        try {
            const probe = await findProbe(getPort());
            const count = await readCounter(probe);
            rows = [probe.name, 'Live Watch: ' + probe.liveWatchPort, 'Bộ đếm: ' + count];
            return count;
        } catch (error) {
            rows = ['Lỗi: ' + error.message];
        } finally {
            reading = false;
            changed.fire();
        }
    }

    context.subscriptions.push(
        changed,
        vscode.window.registerTreeDataProvider('magicLab.counter', provider),
        vscode.commands.registerCommand('magicLab.port', choosePort),
        vscode.commands.registerCommand('magicLab.read', refresh)
    );
}

module.exports = { activate };
```

### Tách mã ra làm ba việc

- `rows` là dữ liệu hiện tại. `reading` ngăn hai lần bấm mở hai kết nối cùng lúc. `refresh` giữ được hai biến này sau khi `activate` đã chạy xong vì nằm trong cùng phạm vi. Cơ chế đó gọi là **closure**.
- `provider` là đối tượng trả lời VS Code. `getChildren` trả danh sách gốc khi không có phần tử cha, còn một dòng không có con thì trả mảng rỗng. `getTreeItem` biến chữ thành đối tượng để hiển thị. Đây là cú pháp viết hàm bên trong object.
- `changed.fire()` phát tín hiệu dữ liệu đã đổi. VS Code có thể gọi lại `getChildren` nhiều lần. Do đó chỉ đặt lệnh mạng trong `refresh`. Nếu đặt trong `getChildren`, mỗi lần giao diện cần vẽ lại có thể phát thêm gói tin.

## Chạy và tự kiểm

Ở A nhấn F5. Trong B mở `sandbox` như bài 06, Ctrl+Shift+E. Mở rộng **MAGIC LAB** trong Explorer. Nếu bị ẩn, dùng **View: Open View…** và chọn **MAGIC Lab**. Rê chuột lên tiêu đề, nhấn biểu tượng làm mới. Cũng có thể gọi **MAGIC Lab: Đọc bộ đếm**.

```text
Ban A
Live Watch: 22024
Bộ đếm: 123
```

Số cuối tùy thời điểm. Dừng mock rồi bấm lại. Sau khoảng 1,5 giây, dòng lỗi thay thế số cũ. Bật mock và bấm lần nữa. Bạn đã có một extension xử lý được cả mất kết nối và thử lại thủ công.

**Bài tập có đáp án.** Thêm dòng hiển thị IP. Ở dòng gán `rows` sau `await readCounter`, chèn `'IP: ' + probe.host,` ngay sau `probe.name,`. Dừng và chạy lại F5. Kết quả có thêm `IP: 127.0.0.1`.

**Đọc MAGIC.** [probe-controls.js](../src/ui/probe-controls.js) và [live-watch-view.js](../src/ui/live-watch-view.js) tách view ra thành file riêng. Tìm `onDidChangeTreeData` rồi lần ngược về `registerTreeDataProvider` ở controller. Xem thêm [Tree View API](https://code.visualstudio.com/api/extension-guides/tree-view).

---

[Bài 09](09_doc_ram_tcp.md) · [Mục lục](README.md) · [Bài 11](11_live_watch_va_plotter.md)
