# 03 · Tách việc nhận lệnh và thực hiện lệnh bằng FreeRTOS

[Trước](02_board.md) · [Danh mục](README.md) · [Tiếp](04_wifi.md)

**Bài toán**. Nếu hai task cùng đổi mức SWCLK, chuỗi xung có thể xen nhau. Ta cho một
task trên lõi 1 sở hữu thao tác đó. Task khác gửi yêu cầu qua hàng đợi. Trong bài này
owner chỉ in xung yêu cầu, chưa đụng đến GPIO.

## Bước 1. Xác định dữ liệu cần chuyển

Một yêu cầu chỉ chứa tần số Hz. Chọn `uint32_t` cho giá trị dương tới vài triệu.
Hàng đợi sâu 4 nghĩa là chứa được bốn **yêu cầu**. Mỗi phần tử dài `sizeof(clock_job_t)` byte.

Thay toàn bộ `main/main.c`. Giữ hai file `lab_pins` từ bài 02.

```c
#include <inttypes.h>
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "lab_pins.h"
#include "probe_board.h"
#include "sdkconfig.h"

typedef struct
{
    uint32_t hz;
} clock_job_t;

static void lab_owner(void *context)
{
    QueueHandle_t jobs = context;
    clock_job_t job = {0};
    for (;;)
    {
        if (xQueueReceive(jobs, &job, portMAX_DELAY) == pdTRUE)
        {
            ESP_LOGI("owner", "Requested %" PRIu32 " Hz", job.hz);
        }
    }
}

void app_main(void)
{
    if (!lab_pins_valid(CONFIG_PROBE_SWDIO_GPIO, CONFIG_PROBE_SWCLK_GPIO))
    {
        ESP_LOGE("lab", "Invalid pins");
        return;
    }
    ESP_ERROR_CHECK(probe_board_check());
    QueueHandle_t jobs = xQueueCreate(4U, sizeof(clock_job_t));
    if (jobs == NULL)
    {
        ESP_LOGE("lab", "Queue allocation failed");
        return;
    }
    if (xTaskCreatePinnedToCore(lab_owner, "lab_owner", 4096U, jobs, 4U, NULL, 1) != pdPASS)
    {
        vQueueDelete(jobs);
        ESP_LOGE("lab", "Task creation failed");
        return;
    }
    clock_job_t job = {.hz = 400000U};
    if (xQueueSend(jobs, &job, pdMS_TO_TICKS(20U)) != pdTRUE)
    {
        ESP_LOGW("lab", "Queue full");
    }
}
```

Trong `main/CMakeLists.txt` đổi dòng phụ thuộc thành `PRIV_REQUIRES log probe_board freertos`.
Chạy `Build-MagicLesson`. Khi chạy thực tế, owner dự kiến in `Requested 400000 Hz` một lần.

## Bước 2. Theo dõi vòng đời

| Thời điểm | Điều đang xảy ra |
| --- | --- |
| Tạo queue | FreeRTOS cấp vùng nhớ cho hàng đợi. Biến `jobs` chỉ giữ handle. |
| Tạo task | Tham số cuối chọn lõi 1. `4096U` là kích thước stack tính bằng byte trong ESP-IDF. |
| Owner nhận khi chưa có việc | Task bị chặn ở `xQueueReceive`, CPU có thể chạy việc khác. |
| Gửi thành công | FreeRTOS đã sao chép nội dung `job` vào queue. |
| `app_main` kết thúc | Biến cục bộ mất đi. Queue và task owner vẫn tồn tại. |

**Tự thử**. Ngay sau `xQueueSend`, đặt `job.hz = 1000000U` nhưng chưa gửi lần hai.
Owner in số nào? Sau đó thêm lần gửi thứ hai, nhớ kiểm tra giá trị trả về.

<details><summary>Giải thích</summary>

Lần đầu vẫn là 400000. Nếu gửi tiếp thành công, lần hai là 1000000. Nếu đổi phần tử queue
thành con trỏ, chỉ địa chỉ được sao chép. Một con trỏ đến biến cục bộ của `app_main`
có thể hết hiệu lực trước khi owner đọc nó.

</details>

## Bước 3. So với firmware thật

Tìm `debug_command_t`, `debug_listener` và `debug_owner` trong
[probe_debug.c](../components/probe_debug/probe_debug.c). Đối chiếu ba trường hợp của `socket`.

- Từ 0 trở lên là kết nối GDB đã được bàn giao.
- `-1` là đổi xung khi rảnh. Hãy tìm nơi đọc `clock_hz`.
- `-2` là đánh thức owner để kiểm tra yêu cầu đọc đang chờ.

Trong [probe_swd.c](../components/probe_debug/port/probe_swd.c), `probe_swd_set_frequency`
còn giới hạn xung theo kết quả hiệu chuẩn. Gửi thành công chỉ xác nhận lệnh đã vào queue.

**Điều kiện qua bài**. Bạn giải thích được vì sao ta chỉ gọi `vQueueDelete` nếu tạo task
thất bại và vì sao không được chạy owner thử nghiệm song song với owner SWD thật.
