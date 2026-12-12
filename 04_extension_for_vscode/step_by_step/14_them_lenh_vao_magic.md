# 14 · Tự thêm một lệnh vào bản sao của MAGIC

**Đề bài.** Khi người dùng chọn **MAGIC Probe: Show Configured Ports**, hiển thị các cổng UDP, GDB và Live Watch đang cấu hình. Không mở kết nối. Một kết quả mẫu là `UDP 2023 | GDB 2022 | Live 2024`.

Bài này là lần đầu bạn sửa cấu trúc của extension lớn. Ta dùng bản sao riêng để thử. Các đường dẫn từ bước 2 tính từ **magic-practice**, không còn là magic-lab.

## 1. Chuẩn bị bản sao

Dừng phiên F5 cũ. Mở PowerShell và chạy đoạn dưới **một lần**. Đoạn lệnh chỉ sao chép danh sách cần thiết sang thư mục mới. Nếu thư mục đã tồn tại, nó dừng để bạn tránh ghi đè công sức lần trước.

```powershell
$source = 'D:\esp32_debug\04_extension_for_vscode'
$dest = 'D:\esp32_debug\magic-practice'
if (Test-Path -LiteralPath $dest) { throw 'Bản thực hành đã tồn tại. Hãy mở lại thư mục đó.' }
New-Item -ItemType Directory -Path $dest | Out-Null
foreach ($item in @('src','tools','test','media','.vscode','.vscodeignore','package.json','package-lock.json','LICENSE','README.md','CHANGELOG.md')) {
    Copy-Item -LiteralPath (Join-Path $source $item) -Destination $dest -Recurse -ErrorAction Stop
}
```

Mở cửa sổ VS Code mới, **File → Open Folder…** và chọn `magic-practice`. Mở Terminal tại đó. Kiểm tra `Get-Location` trước khi chạy.

```powershell
npm.cmd ci
npm.cmd run verify
```

`npm ci` cài đúng các phiên bản trong `package-lock.json`, có thể cần Internet. Nó thay cây thư viện `node_modules` tại nơi chạy nên chỉ dùng ở bản sao mới. `npm run verify` tìm khóa `scripts.verify` trong `package.json` rồi chạy kiểm tra và các test. Đợi chạy thành công trước khi tiếp tục. Nếu một test đã lỗi trước khi sửa, ghi lại tên test để tránh nhầm với lỗi của bạn.

## 2. Tách phần xử lý dữ liệu

Tạo **`src/core/port-summary.js`**. Hàm này chỉ tạo chuỗi, dùng lại kiểm tra cổng của MAGIC.

```js
/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file port-summary.js @brief Format the configured LAN ports for display. */
const { validateSettings } = require('./config');

/**
 * @brief Describe the configured ports without contacting the probe.
 * @param raw Workspace settings before validation.
 * @returns A single line for the notification.
 * @throws If a setting fails validation.
 */
function portSummary(raw) {
    const settings = validateSettings(raw);
    return 'UDP ' + settings.discoveryPort +
        ' | GDB ' + settings.port +
        ' | Live ' + settings.liveWatchPort;
}

module.exports = { portSummary };
```

Comment tiếng Anh theo [quy chuẩn dự án](../../02_document/06_coding_standard.md). `@param` giải thích dữ liệu vào, `@returns` giải thích kết quả, `@throws` ghi trường hợp lỗi. Bạn không cần viết chú thích nhắc lại từng dấu cộng. Điều quan trọng là người đọc biết hàm chỉ hiển thị cấu hình, không xác nhận probe đang online.

## 3. Kiểm tra trước khi đưa lên giao diện

Tạo **`test/port-summary.test.js`**.

```js
/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { portSummary } = require('../src/core/port-summary');

test('shows default ports', () => {
    assert.equal(portSummary({}), 'UDP 2023 | GDB 2022 | Live 2024');
});

test('keeps discovery, GDB and live ports separate', () => {
    const input = { discoveryPort: 31003, port: 31002, liveWatchPort: 31004 };
    assert.equal(portSummary(input), 'UDP 31003 | GDB 31002 | Live 31004');
});

test('rejects a port outside the TCP range', () => {
    assert.throws(() => portSummary({ port: 70000 }), /TCP port/);
});
```

Chạy `node --test .\test\port-summary.test.js`. Nếu cả 3 đạt, ta đã tự tin về nội dung thông báo trước khi mở VS Code thử nghiệm.

## 4. Đăng ký lệnh ở hai nơi

Đây là **ba đoạn chèn**, giữ nguyên phần còn lại. Dùng Ctrl+F để tìm mốc.

**A.** Trong `package.json` tìm `"commands": [` ở trong `contributes`. Chèn dòng sau ngay bên dưới dấu `[`, trước lệnh đầu tiên. Giữ dấu phẩy cuối vì còn phần tử sau.

```text
            { "command": "magicProbe.showConfiguredPorts", "title": "Show Configured Ports", "category": "MAGIC Probe" },
```

**B.** Trong `src/controller.js` tìm dòng chứa `require('./core/config')`. Thêm ngay dưới nó.

```js
const { portSummary } = require('./core/port-summary');
```

**C.** Trong cùng file tìm `registerCommands() {` rồi tìm `const commands = {` trong hàm đó. Chèn ngay dưới dấu `{`.

```js
            showConfiguredPorts: () => vscode.window.showInformationMessage(portSummary(this.rawSettings())),
```

Ở đây chỉ dùng `showConfiguredPorts` vì vòng lặp `Object.entries(commands)` có sẵn đã thêm tiền tố `magicProbe.`. `this` là controller hiện tại. Hàm mũi tên giữ `this` từ phương thức bên ngoài. Nếu viết đầy đủ tiền tố ở cả hai nơi thì ID sẽ bị lặp. Không thêm `require('vscode')` ở `src/core`, vì khi đó bạn mất khả năng kiểm thử module bằng Node độc lập.

## 5. Thử như người dùng

1. **File → Save All**, chạy `npm.cmd run verify` ở `magic-practice`. Với mã 0.9.0 có sẵn 89 test, thêm 3 thì dự kiến 92 test.
2. Tại bản sao chọn **MAGIC Probe: Extension Development Host** rồi F5. File `.vscode/launch.json` có `preLaunchTask` gọi kiểm tra trước khi mở cửa sổ mới. Nếu lỗi, xem terminal của task.
3. Trong cửa sổ thử, mở thư mục `magic-lab\sandbox` do bạn tạo. Chỉ xác nhận tin cậy cho thư mục mẫu của mình. Tìm **MAGIC Probe: Show Configured Ports**. Nếu bản cài cũ trùng ID, dùng một profile VS Code trống cho bài này.
4. Nếu chưa có cấu hình MAGIC riêng, thông báo hiển thị ba cổng mặc định. Đổi `magicProbe.liveWatchPort` trong **Workspace Settings** của sandbox thành 31004. Chạy lệnh lại. Chỉ số sau chữ Live thay đổi. Dùng **Reset Setting** sau khi thử.

**Bài tự làm.** Thêm tốc độ đọc ở cuối chuỗi dưới dạng ` | 5 Hz`. Trước tiên đổi kết quả kỳ vọng của hai test đầu rồi chạy để thấy chúng thất bại. Sau đó nối thêm `' | ' + settings.liveWatchRateHz + ' Hz'` trước dấu chấm phẩy ở cuối `return`. Test phải đạt trở lại mà không sửa controller.

Bạn vừa hoàn thành một thay đổi theo đúng cách MAGIC chia trách nhiệm. Khi muốn thêm chức năng khác, hãy tự hỏi dữ liệu lấy từ đâu, phần nào kiểm thử được bằng Node, và phần nào thực sự cần VS Code.

---

[Bài 13](13_bao_ve_flash.md) · [Mục lục](README.md) · [Bài 15](15_kiem_tra_va_dong_goi.md)
