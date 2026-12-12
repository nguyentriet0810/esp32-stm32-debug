# 12 · Tự thêm tính năng báo trạng thái phiên GDB

[Trước](11_integration.md) · [Danh mục](README.md)

**Đề bài**. Sau khi build bài 11, hãy viết thêm một task cho bản học tập. Mỗi giây đọc
trạng thái, chỉ in log khi trạng thái thay đổi. Không được gọi hàm SWD. Hãy thử tự làm
từ bảng dưới đây, sau đó mới mở lời giải.

| Có phiên GDB | Có tên driver | Đang chạy | Nhãn mong muốn |
| --- | --- | --- | --- |
| Không | Bất kỳ | Bất kỳ | `NO_SESSION` |
| Có | Không | Bất kỳ | `NO_DRIVER` |
| Có | Có | Có | `RUNNING` |
| Có | Có | Không | `NOT_RUNNING` |

Nguồn dữ liệu duy nhất là [probe_state_t](../components/probe_state/include/probe_state.h).
Cờ `target_running` là lần cập nhật gần nhất từ backend. Vì thế ta tránh kết luận
rằng chip chắc chắn đang dừng tại breakpoint. `NO_SESSION` cũng không cho biết có
client Live Watch độc lập hay không.

## Bước 1. Viết phép thử trước

Tạo `practice/status_test.c`. Bạn sẽ tự viết header mà file này dùng trong bước 2.

```c
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include "lab_status.h"

int main(void)
{
    probe_state_t state = {0};
    assert(strcmp(lab_status(&state), "NO_SESSION") == 0);
    state.gdb_connected = true;
    assert(strcmp(lab_status(&state), "NO_DRIVER") == 0);
    strcpy(state.target, "STM32C5");
    assert(strcmp(lab_status(&state), "NOT_RUNNING") == 0);
    state.target_running = true;
    assert(strcmp(lab_status(&state), "RUNNING") == 0);
    state.gdb_connected = false;
    assert(strcmp(lab_status(&state), "NO_SESSION") == 0);
    puts("PASS session labels");
    return 0;
}
```

Phép thử cuối cố ý giữ tên chip và cờ chạy cũ để buộc bạn ưu tiên kiểm tra phiên.

## Bước 2. Viết hàm thuần C

Tạo `main/lab_status.h`. Đầu vào là con trỏ chỉ đọc tới một bản sao trạng thái.
Đầu ra là con trỏ tới chuỗi hằng. Nếu chưa biết viết từ đâu, dùng ba câu hỏi theo
thứ tự các cột trong bảng. Kiểm tra tên rỗng bằng `state->target[0] == '\0'`.

<details><summary>Lời giải phần phân loại</summary>

```c
/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file lab_status.h @brief Convert a service snapshot to a stable log label. */
#ifndef LAB_STATUS_H
#define LAB_STATUS_H
#include "probe_state.h"

/**
 * @brief Classify the last published GDB state without touching SWD.
 * @param[in] state Borrowed caller snapshot.
 * @return A static label that the caller must leave unchanged.
 * @pre Pass a non-NULL snapshot.
 */
static inline const char *lab_status(const probe_state_t *state)
{
    if (!state->gdb_connected)
    {
        return "NO_SESSION";
    }
    if (state->target[0] == '\0')
    {
        return "NO_DRIVER";
    }
    return state->target_running ? "RUNNING" : "NOT_RUNNING";
}
#endif
```

`static inline` cho phép đặt một hàm nhỏ trong header để cả PC và ESP32 dùng.
Khi hàm lớn hơn, hãy chuyển phần thực hiện sang file C như bài 02.

</details>

```powershell
& $cc -std=c11 -Wall -Wextra -Werror "-I$lab\main" -I.\components\probe_state\include "$lab\status_test.c" -o "$labBuild\status.exe"
if ($LASTEXITCODE -eq 0) { & "$labBuild\status.exe" }
```

**Dấu hiệu đạt** là `PASS session labels`. Mã kiểm thử chỉ cần khai báo kiểu dữ liệu.
Nó không gọi `probe_state_get`, nên chạy được trên PC mà không cần khóa FreeRTOS.

## Bước 3. Viết task cập nhật

Trong `main/CMakeLists.txt` bài 11, thêm `probe_state freertos` vào cuối danh sách
`PRIV_REQUIRES`, trước dấu ngoặc đóng. Sau đó tự viết hàm `lab_report_task`.

<details><summary>Lời giải phần task</summary>

Chèn khối này trước comment của `report_service` trong `main/main.c` bài 11.

```c
#include <string.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lab_status.h"

/** @brief Log transitions observed at one-second intervals. */
static void lab_report_task(void *context)
{
    (void)context;
    const char *previous = "";
    for (;;)
    {
        probe_state_t snapshot = {0};
        probe_state_get(&snapshot);
        const char *current = lab_status(&snapshot);
        if (strcmp(previous, current) != 0)
        {
            ESP_LOGI("lesson", "GDB %s", current);
            previous = current;
        }
        vTaskDelay(pdMS_TO_TICKS(1000U));
    }
}
```

Chèn khối sau ngay trước dòng `ESP_LOGI("lab", "Startup sequence complete");`.

```c
    if (xTaskCreatePinnedToCore(lab_report_task, "lab_report", 4096U, NULL, 1U, NULL, 0) != pdPASS)
    {
        ESP_LOGW("lab", "Status task unavailable");
    }
```

`previous` được phép giữ con trỏ vì `lab_status` trả chuỗi hằng có thời gian sống
suốt chương trình. Nếu trả về một mảng cục bộ của hàm, con trỏ đó sẽ không còn hợp lệ.

</details>

Chạy `Build-MagicLesson`. Build thành công chỉ xác nhận task liên kết được với ứng dụng.
Khi chạy trên board riêng, dự kiến lúc đầu có một dòng `GDB NO_SESSION` nếu chưa có client.
Giữ nguyên trạng thái thì không in lặp. Một phiên mở và đóng giữa hai lần lấy mẫu có thể
bị bỏ qua. Muốn đếm mọi phiên, hãy xem nơi ghi bộ đếm trong
[probe_diagnostics.c](../components/probe_diagnostics/probe_diagnostics.c).

## Tự đánh giá

- [ ] Viết lại được hàm phân loại khi đã gấp phần lời giải.
- [ ] Nói rõ vì sao dùng `strcmp` thay vì so sánh hai địa chỉ chuỗi.
- [ ] Thêm được một phép thử do mình tự nghĩ ra và làm nó thất bại có chủ đích.
- [ ] Phân biệt build, kiểm thử trên PC và nghiệm thu trên mạch.
- [ ] Có thể chỉ ra task nào sở hữu SWD và vì sao task vừa viết không cần quyền đó.

Nếu muốn học tiếp về driver Flash, hãy làm [bài thực hành bổ sung](13_flash.md).
