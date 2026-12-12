# 04 · Tự khởi động Wi-Fi và hiểu lúc nào đã có IP

[Trước](03_queue.md) · [Danh mục](README.md) · [Tiếp](05_udp.md)

**Đích đến** là viết một điểm truy cập để máy tính có thể tìm ESP32. Bài 03 đã hoàn thành
vai trò mô phỏng owner. Lưu lại bản nháp nếu muốn rồi thay `main/main.c` và
`main/CMakeLists.txt`. Hai file `lab_pins` có thể giữ lại, lần này không đưa vào `SRCS`.

## Bước 1. Vẽ hai vai trò của cùng một ESP32

```text
Điện thoại  -->  ESP32 ở vai trò AP      (điện thoại nhận IP từ ESP32)
                 ESP32 ở vai trò STA --> Router (ESP32 nhận IP từ router)
```

DHCP là cơ chế cấp cấu hình IP tự động. Bài này chỉ viết nhánh AP. Firmware thật chạy
cả hai nhánh để vẫn cấu hình được khi quên mật khẩu router.

## Bước 2. Chọn thư viện

Nội dung `main/CMakeLists.txt` cho cả bài này và bài 05.

```cmake
idf_component_register(
    SRCS "main.c"
    INCLUDE_DIRS "."
    PRIV_REQUIRES log probe_board esp_wifi esp_event esp_netif nvs_flash lwip freertos
)
```

## Bước 3. Viết theo thứ tự khởi tạo

Tự viết khung `app_main` gồm kiểm tra board, mở NVS rồi gọi `lab_start_ap`.
Sau đó viết hàm này **trước** `app_main` để compiler đã biết kiểu trả về.
Bản hoàn chỉnh của `main/main.c` như sau.

```c
#include "esp_check.h"
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "nvs_flash.h"
#include "probe_board.h"

static esp_err_t lab_start_ap(void)
{
    ESP_RETURN_ON_ERROR(esp_netif_init(), "lab", "network stack");
    ESP_RETURN_ON_ERROR(esp_event_loop_create_default(), "lab", "event loop");
    if (esp_netif_create_default_wifi_ap() == NULL)
    {
        return ESP_ERR_NO_MEM;
    }
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_RETURN_ON_ERROR(esp_wifi_init(&init), "lab", "Wi-Fi init");
    ESP_RETURN_ON_ERROR(esp_wifi_set_storage(WIFI_STORAGE_RAM), "lab", "storage");

    wifi_config_t config = {
        .ap = {
            .ssid = "MAGIC-LAB",
            .password = "", // Điền mật khẩu riêng trên máy thực hành trước khi build.
            .channel = 6,
            .max_connection = 1,
            .authmode = WIFI_AUTH_WPA2_PSK
        }
    };
    ESP_RETURN_ON_ERROR(esp_wifi_set_mode(WIFI_MODE_AP), "lab", "AP mode");
    ESP_RETURN_ON_ERROR(esp_wifi_set_config(WIFI_IF_AP, &config), "lab", "AP config");
    return esp_wifi_start();
}

void app_main(void)
{
    ESP_ERROR_CHECK(probe_board_check());
    ESP_ERROR_CHECK(nvs_flash_init());
    ESP_ERROR_CHECK(lab_start_ap());
    ESP_LOGI("lab", "AP start requested");
}
```

Trong bản sao thực hành, điền mật khẩu riêng cho AP vào trường `.password` đang
để trống. Giữ mật khẩu trên máy của bạn rồi chạy `Build-MagicLesson`.

- `esp_netif_init` khởi tạo ngăn xếp mạng. Event loop nhận các sự kiện bất đồng bộ.
- `esp_netif_create_default_wifi_ap` tạo giao diện mạng cho AP với cấu hình mặc định.
- `wifi_config_t` có nhiều trường. Các trường không chỉ định được khởi tạo bằng 0.
- `&config` truyền địa chỉ của cấu trúc. `ESP_RETURN_ON_ERROR` trả lỗi lên nơi gọi.
  Tại `app_main`, `ESP_ERROR_CHECK` áp dụng chính sách dừng khi khởi động thất bại.
- `WIFI_STORAGE_RAM` để driver giữ cấu hình trong RAM. Bài này không xóa NVS khi gặp lỗi.

## Bước 4. Tự suy luận nhánh STA

Mở [probe_network.c](../components/probe_network/probe_network.c). Tìm `network_event`.
Dùng bút ghi lại trạng thái `station_connected` sau mỗi sự kiện sau.

| Sự kiện | Firmware thực hiện |
| --- | --- |
| `WIFI_EVENT_STA_START` | Nếu có cấu hình, yêu cầu kết nối. |
| `IP_EVENT_STA_GOT_IP` | Sao chép địa chỉ nhận được vào trạng thái dùng chung. |
| `WIFI_EVENT_STA_DISCONNECTED` | Quay về địa chỉ AP trong bản trạng thái và thử nối lại nếu STA được bật. |

**Câu hỏi**. Vì sao không đặt `station_connected = true` ngay sau `esp_wifi_start`?

<details><summary>Đáp án</summary>

Khi đó mới yêu cầu driver khởi động. Thiết bị có thể chưa kết nối router hoặc chưa nhận
được IP. Bài thực hành chỉ dùng AP nên không bao giờ có sự kiện STA nhận IP.
Xem thêm [probe_state.c](../components/probe_state/probe_state.c) để biết vì sao ta sao chép
chuỗi IP và SSID trong cùng một vùng khóa.

</details>

**Tự kiểm tra**. Trong terminal đã build, chạy `Get-Item "$labBuild\probe_lab.bin"`.
Build chỉ chứng minh mã biên dịch và liên kết được. Việc thấy AP cần chạy trên phần cứng.
