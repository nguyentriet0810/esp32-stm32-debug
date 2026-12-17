/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_network.c
 * @brief Fallback Wi-Fi AP and station provisioning.
 *
 * Credentials are stored in NVS; event callbacks publish copied state snapshots. Connection and
 * DHCP completion happen asynchronously.
 */
#include "probe_network.h"
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "nvs.h"
#include "probe_state.h"

static const char network_tag[] = "probe_network";
static const char ap_name[] = "MAGIC-PROBE";
static const char ap_password[] = "1234567890";
static atomic_bool station_enabled;
static atomic_bool scan_active;
static esp_timer_handle_t reconnect_timer;
static ESP_EVENT_DEFINE_BASE(PROBE_RECONNECT);

/** @brief Coalesce disconnect events and give the setup AP time to serve the phone. */
static void network_retry_later(void)
{
    if (atomic_load(&station_enabled) && !atomic_load(&scan_active))
    {
        /* A pending one-shot already covers this request. */
        (void)esp_timer_start_once(reconnect_timer, 2000000U);
    }
}

/** @brief Do not call the Wi-Fi driver or block the shared timer task. */
static void network_retry_timer(void *context)
{
    (void)context;
    if (esp_event_post(PROBE_RECONNECT, 0, NULL, 0U, 0U) != ESP_OK)
    {
        network_retry_later();
    }
}

/** @brief Check association directly, including the interval before DHCP succeeds. */
static bool network_station_offline(void)
{
    wifi_ap_record_t router = {0};
    return esp_wifi_sta_get_ap_info(&router) == ESP_ERR_WIFI_NOT_CONNECT;
}

/**
 * @brief Reconnect an enabled station and publish network identity after DHCP.
 * @param[in] context Unused event-handler context.
 * @param[in] base ESP-IDF event family.
 * @param[in] id Event identifier within that family.
 * @param[in] data Borrowed event payload, valid only during this callback.
 * @note Runs in the event-loop task; publishes copied state without accessing the target.
 */
static void network_event(void *context, esp_event_base_t base, int32_t id, void *data)
{
    (void)context;
    if (((base == WIFI_EVENT) && (id == WIFI_EVENT_STA_START)) || (base == PROBE_RECONNECT))
    {
        if (atomic_load(&station_enabled) && !atomic_load(&scan_active) &&
            ((base == WIFI_EVENT) || network_station_offline()) && (esp_wifi_connect() != ESP_OK))
        {
            network_retry_later();
        }
    }
    else if ((base == WIFI_EVENT) && (id == WIFI_EVENT_STA_CONNECTED))
    {
        (void)esp_timer_stop(reconnect_timer);
    }
    else if ((base == WIFI_EVENT) && (id == WIFI_EVENT_STA_DISCONNECTED))
    {
        probe_state_t state = {0};
        probe_state_get(&state);
        probe_state_network(false, state.ssid, "192.168.4.1");
        network_retry_later();
    }
    else if ((base == IP_EVENT) && (id == IP_EVENT_STA_GOT_IP) && (data != NULL))
    {
        const ip_event_got_ip_t *event = (const ip_event_got_ip_t *)data;
        char ip[16] = {0};
        (void)snprintf(ip, sizeof(ip), IPSTR, IP2STR(&event->ip_info.ip));
        wifi_config_t station = {0};
        char name[33] = {0};
        if (esp_wifi_get_config(WIFI_IF_STA, &station) == ESP_OK)
        {
            (void)memcpy(name, station.sta.ssid, 32U);
        }
        probe_state_network(true, name, ip);
        ESP_LOGI(network_tag, "STA connected: ssid=%s ip=%s", name, ip);
    }
}

/** @brief Pause automatic joins while the worker owns a foreground or background scan. */
esp_err_t probe_network_scan_start(void)
{
    if (atomic_exchange(&scan_active, true))
    {
        return ESP_ERR_INVALID_STATE;
    }
    (void)esp_timer_stop(reconnect_timer);
    esp_err_t result = esp_wifi_scan_start(NULL, true);
    /* IDF gives an in-progress STA join priority over a scan. Only cancel an
     * unfinished join, never an associated station or the phone's SoftAP. */
    bool cancelled = false;
    for (unsigned int attempt = 0U; (result == ESP_ERR_WIFI_STATE) && (attempt < 10U); ++attempt)
    {
        if (!cancelled && atomic_load(&station_enabled) && network_station_offline())
        {
            cancelled = (esp_wifi_disconnect() == ESP_OK);
        }
        vTaskDelay(pdMS_TO_TICKS(150U));
        result = esp_wifi_scan_start(NULL, true);
    }
    atomic_store(&scan_active, false);
    /* A disconnect during a scan may have consumed the only reconnect event. */
    if (atomic_load(&station_enabled) && network_station_offline())
    {
        network_retry_later();
    }
    return result;
}
/**
 * @brief Load persisted station credentials without logging their contents.
 * @param[in,out] config Non-NULL station configuration initialized by the caller.
 * @return true only when both stored SSID and password were read successfully.
 */
static bool network_load_station(wifi_config_t *config)
{
    nvs_handle_t handle = 0U;
    bool found = false;
    if (nvs_open("probe_wifi", NVS_READONLY, &handle) == ESP_OK)
    {
        char name[33] = {0};
        size_t ssid_size = sizeof(name);
        size_t password_size = sizeof(config->sta.password);
        esp_err_t result = nvs_get_str(handle, "ssid", name, &ssid_size);
        if (result == ESP_OK)
        {
            (void)memcpy(config->sta.ssid, name, 32U);
        }
        if (result == ESP_OK)
        {
            result = nvs_get_str(handle, "password", (char *)config->sta.password, &password_size);
        }
        found = (result == ESP_OK);
        nvs_close(handle);
    }
    return found;
}
/**
 * @brief Start the fixed setup AP and any persisted station profile independently.
 */
esp_err_t probe_network_start(void)
{
    esp_err_t result = esp_netif_init();
    if (result == ESP_OK)
    {
        result = esp_event_loop_create_default();
    }
    if (result == ESP_OK)
    {
        if ((esp_netif_create_default_wifi_ap() == NULL) ||
            (esp_netif_create_default_wifi_sta() == NULL))
        {
            result = ESP_ERR_NO_MEM;
        }
    }
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    if (result == ESP_OK)
    {
        result = esp_wifi_init(&init);
    }
    if (result == ESP_OK)
    {
        result = esp_wifi_set_storage(WIFI_STORAGE_RAM);
    }
    if (result == ESP_OK)
    {
        const esp_timer_create_args_t retry = {.callback = network_retry_timer, .name = "sta_retry"};
        result = esp_timer_create(&retry, &reconnect_timer);
    }
    if (result == ESP_OK)
    {
        result = esp_event_handler_register(PROBE_RECONNECT, 0, network_event, NULL);
    }
    if (result == ESP_OK)
    {
        result = esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, network_event, NULL);
    }
    if (result == ESP_OK)
    {
        result = esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, network_event, NULL);
    }
    wifi_config_t ap = {0};
    wifi_config_t station = {0};
    station.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
    if (result == ESP_OK)
    {
        const size_t name_length = strlen(ap_name);
        (void)memcpy(ap.ap.ssid, ap_name, name_length);
        ap.ap.ssid_len = (uint8_t)name_length;
        (void)memcpy(ap.ap.password, ap_password, sizeof(ap_password));
        ap.ap.channel = 6U;
        ap.ap.max_connection = 2U;
        ap.ap.authmode = WIFI_AUTH_WPA2_PSK;
        atomic_store(&station_enabled, network_load_station(&station));
    }
    if (result == ESP_OK)
    {
        result = esp_wifi_set_mode(WIFI_MODE_APSTA);
    }
    if (result == ESP_OK)
    {
        result = esp_wifi_set_config(WIFI_IF_AP, &ap);
    }
    if ((result == ESP_OK) && atomic_load(&station_enabled))
    {
        result = esp_wifi_set_config(WIFI_IF_STA, &station);
    }
    if (result == ESP_OK)
    {
        probe_state_ap(ap_name);
        char name[33] = {0};
        (void)memcpy(name, station.sta.ssid, 32U);
        probe_state_network(false, name, "192.168.4.1");
        result = esp_wifi_start();
    }
    if (result == ESP_OK)
    {
        /* Keep the station awake to reduce interactive GDB packet latency. */
        (void)esp_wifi_set_ps(WIFI_PS_NONE);
        ESP_LOGI(network_tag, "AP ready: ssid=%s ip=192.168.4.1", ap_name);
        /* AP access data follows the board UI specification; router credentials stay in NVS. */
    }
    return result;
}
/**
 * @brief Copy active AP access data for explicit console or local UI display.
 */
esp_err_t probe_network_ap_credentials(char ssid[33], char password[64])
{
    esp_err_t result = ESP_ERR_INVALID_ARG;
    if ((ssid != NULL) && (password != NULL))
    {
        wifi_config_t config = {0};
        result = esp_wifi_get_config(WIFI_IF_AP, &config);
        if (result == ESP_OK)
        {
            (void)memcpy(ssid, config.ap.ssid, 32U);
            ssid[32] = '\0';
            (void)memcpy(password, config.ap.password, 63U);
            password[63] = '\0';
        }
    }
    return result;
}
/**
 * @brief Persist a validated station profile and request asynchronous reconnection.
 */
esp_err_t probe_network_provision(const char *ssid, const char *password)
{
    esp_err_t result = ESP_ERR_INVALID_ARG;
    if ((ssid != NULL) && (password != NULL))
    {
        const size_t ssid_length = strlen(ssid);
        const size_t password_length = strlen(password);
        if ((ssid_length > 0U) && (ssid_length <= 32U) && (password_length >= 8U) &&
            (password_length <= 63U))
        {
            nvs_handle_t handle = 0U;
            result = nvs_open("probe_wifi", NVS_READWRITE, &handle);
            if (result == ESP_OK)
            {
                result = nvs_set_str(handle, "ssid", ssid);
                if (result == ESP_OK)
                {
                    result = nvs_set_str(handle, "password", password);
                }
                if (result == ESP_OK)
                {
                    result = nvs_commit(handle);
                }
                nvs_close(handle);
            }
            if (result == ESP_OK)
            {
                wifi_config_t config = {0};
                (void)memcpy(config.sta.ssid, ssid, ssid_length);
                (void)memcpy(config.sta.password, password, password_length);
                config.sta.threshold.authmode = WIFI_AUTH_WPA2_PSK;
                /* Suppress automatic reconnect while replacing the active station profile. */
                atomic_store(&station_enabled, false);
                (void)esp_timer_stop(reconnect_timer);
                probe_state_network(false, ssid, "192.168.4.1");
                (void)esp_wifi_disconnect();
                result = esp_wifi_set_config(WIFI_IF_STA, &config);
                if (result == ESP_OK)
                {
                    atomic_store(&station_enabled, true);
                    result = esp_wifi_connect();
                    if (result != ESP_OK)
                    {
                        network_retry_later();
                    }
                }
            }
        }
    }
    return result;
}
