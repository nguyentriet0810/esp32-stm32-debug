/* SPDX-License-Identifier: GPL-3.0-or-later */
/** @file wifi_network_test.c @brief Run the real STA/scan event logic with a deterministic radio. */
#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

/* Only the ESP-IDF surface used by probe_network.c is needed by this host test. */
typedef int esp_err_t;
typedef int esp_event_base_t;
typedef int esp_timer_handle_t;
typedef int nvs_handle_t;
typedef int wifi_init_config_t;
typedef int wifi_ap_record_t;
typedef struct { void (*callback)(void *); const char *name; } esp_timer_create_args_t;
typedef struct { char ssid[33]; } probe_state_t;
typedef struct { struct { int ip; } ip_info; } ip_event_got_ip_t;
typedef struct {
    struct { uint8_t ssid[32], password[64]; struct { int authmode; } threshold; } sta;
    struct { uint8_t ssid[32], password[64], ssid_len, channel, max_connection, authmode; } ap;
} wifi_config_t;
enum {
    ESP_OK, ESP_ERR_WIFI_STATE, ESP_ERR_WIFI_NOT_CONNECT, ESP_ERR_INVALID_STATE,
    ESP_ERR_NO_MEM, ESP_ERR_INVALID_ARG, ESP_ERR_WIFI_TIMEOUT, WIFI_EVENT, IP_EVENT,
    WIFI_EVENT_STA_START, WIFI_EVENT_STA_DISCONNECTED, WIFI_EVENT_STA_CONNECTED,
    IP_EVENT_STA_GOT_IP, WIFI_IF_STA, WIFI_IF_AP, WIFI_AUTH_WPA2_PSK
};
#define ESP_EVENT_DEFINE_BASE(name) const esp_event_base_t name = 100
#define ESP_LOGI(tag, ...) ((void)(tag))
#define IPSTR "%d"
#define IP2STR(ip) (*(ip))
#define WIFI_INIT_CONFIG_DEFAULT() 0
#define esp_netif_init() ESP_OK
#define esp_event_loop_create_default() ESP_OK
#define esp_netif_create_default_wifi_ap() ((void *)1)
#define esp_netif_create_default_wifi_sta() ((void *)1)
#define esp_wifi_init(config) ((void)(config), ESP_OK)
#define esp_wifi_set_storage(...) ESP_OK
#define esp_wifi_set_mode(...) ESP_OK
#define esp_wifi_set_ps(...) ESP_OK
#define esp_wifi_set_config(...) ESP_OK
#define esp_wifi_get_config(...) ESP_OK
#define esp_wifi_start() ESP_OK
#define esp_event_handler_register(...) ESP_OK
#define esp_timer_create(args,handle) ((void)(args), *(handle) = 1, ESP_OK)
#define nvs_open(...) ESP_OK
#define nvs_get_str(h,k,s,len) ((void)(len), ESP_OK)
#define nvs_set_str(...) ESP_OK
#define nvs_commit(...) ESP_OK
#define nvs_close(h) ((void)(h))
#define probe_state_ap(...) ((void)0)
#define probe_state_get(s) ((void)(s))
#define probe_state_network(c,s,i) ((void)(s))
#define pdMS_TO_TICKS(ms) (ms)
#define vTaskDelay(ms) assert((ms) > 0U)

static bool associated, timer_pending, drop_during_scan;
static unsigned int joins, disconnects, scans, conflicts;
static esp_err_t scan_result;
#define esp_wifi_sta_get_ap_info(ap) ((void)(ap), associated ? ESP_OK : ESP_ERR_WIFI_NOT_CONNECT)
#define esp_wifi_connect() (++joins, ESP_OK)
#define esp_timer_stop(timer) (timer_pending = false, ESP_OK)
#define esp_timer_start_once(timer,us) (assert((us) > 0U), timer_pending = true, ESP_OK)
#define esp_event_post(base,id,data,size,ticks) (network_event(NULL,base,id,NULL), ESP_OK)
static esp_err_t esp_wifi_scan_start(const void *config, bool block);
static esp_err_t esp_wifi_disconnect(void);
static void network_event(void *context, esp_event_base_t base, int32_t id, void *data);
#include "../components/probe_network/probe_network.c"

static esp_err_t esp_wifi_disconnect(void)
{
    assert(!associated);
    ++disconnects;
    network_event(NULL, WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, NULL);
    return ESP_OK;
}

static esp_err_t esp_wifi_scan_start(const void *config, bool block)
{
    assert(!config && block);
    ++scans;
    if (drop_during_scan)
    {
        associated = false;
        network_event(NULL, WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, NULL);
        network_retry_timer(NULL); /* Simulate a timer event already queued before the scan. */
        assert(!timer_pending && joins == 1U);
        drop_during_scan = false;
    }
    if (conflicts > 0U)
    {
        --conflicts;
        return ESP_ERR_WIFI_STATE;
    }
    return scan_result;
}

int main(void)
{
    assert(probe_network_start() == ESP_OK);
    network_event(NULL, WIFI_EVENT, WIFI_EVENT_STA_START, NULL);
    assert(joins == 1U);
    network_event(NULL, WIFI_EVENT, WIFI_EVENT_STA_DISCONNECTED, NULL);
    assert(timer_pending && joins == 1U);
    conflicts = 2U;
    assert(probe_network_scan_start() == ESP_OK);
    assert(disconnects == 1U && scans == 3U && timer_pending);

    /* An associated router, even before DHCP, must survive a busy scan. */
    associated = true;
    network_event(NULL, WIFI_EVENT, WIFI_EVENT_STA_CONNECTED, NULL);
    conflicts = 1U;
    assert(probe_network_scan_start() == ESP_OK);
    assert(disconnects == 1U && !timer_pending);
    drop_during_scan = true;
    assert(probe_network_scan_start() == ESP_OK);
    assert(timer_pending && disconnects == 1U);
    timer_pending = false;
    network_retry_timer(NULL);
    assert(joins == 2U);

    /* A stuck driver must return control to the portal and release the retry gate. */
    conflicts = 100U;
    scans = 0U;
    assert(probe_network_scan_start() == ESP_ERR_WIFI_STATE);
    assert(scans == 11U && timer_pending && disconnects == 2U);
    conflicts = 0U;
    scan_result = ESP_ERR_WIFI_TIMEOUT;
    assert(probe_network_scan_start() == ESP_ERR_WIFI_TIMEOUT);
    assert(scans == 12U && timer_pending);
    atomic_store(&station_enabled, false);
    scan_result = ESP_OK;
    assert(probe_network_scan_start() == ESP_OK);
    assert(!timer_pending && joins == 2U);
    puts("PASS: scan vs reconnect, associated STA, dropped router, bounded retries and AP-only mode");
    return 0;
}
