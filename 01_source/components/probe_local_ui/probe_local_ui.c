/*
 * SPDX-FileCopyrightText: 2026 Nguyen Hoang Minh Triet
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

/**
 * @file probe_local_ui.c
 * @brief Local OLED and encoder menu.
 *
 * The UI task owns display operations and the provisional settings model.
 * Optional display failures are reported without stopping the debug service.
 */
#include "probe_local_ui.h"
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#include "esp_log.h"
#include "esp_timer.h"
#include "nvs.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "sdkconfig.h"
#include "probe_encoder.h"
#include "probe_oled.h"
#include "probe_state.h"
#include "probe_ui_settings.h"
#include "probe_ui_preferences.h"
#include "probe_debug.h"
#include "probe_network.h"
#include "probe_wifi_setup.h"

_Static_assert(PROBE_UI_SETTINGS_ROWS == PROBE_OLED_TEXT_ROWS &&
                   PROBE_UI_SETTINGS_COLUMNS == PROBE_OLED_TEXT_COLUMNS,
               "Settings rows must match the OLED character grid");
static QueueHandle_t ui_events;

/**
 * @brief Discard startup-time input until a monotonic deadline without busy waiting.
 * @param[in] deadline_us Absolute ESP timer deadline in microseconds.
 * @note The input task remains responsive; queued actions are never replayed after startup.
 */
static void ui_startup_wait(int64_t deadline_us)
{
    int64_t remaining_us = deadline_us - esp_timer_get_time();
    while (remaining_us > 0)
    {
        const uint32_t wait_ms = (uint32_t)((remaining_us + INT64_C(999)) / INT64_C(1000));
        probe_encoder_event_t ignored;
        (void)xQueueReceive(ui_events, &ignored, pdMS_TO_TICKS(wait_ms));
        remaining_us = deadline_us - esp_timer_get_time();
    }
}

/**
 * @brief Run the bounded startup sequence before the settings screen.
 * @return ESP_OK when complete or the first OLED error; optional failures leave debug usable.
 * @note Only the core-0 UI task waits here. Network, console and the SWD owner keep running.
 */
static esp_err_t ui_startup(void)
{
    esp_err_t result = probe_oled_startup_frame(PROBE_OLED_STARTUP_FILL, 0U);
    if (result == ESP_OK)
    {
        ui_startup_wait(esp_timer_get_time() + INT64_C(250000));
    }
    for (unsigned int stage = 0U; (stage < 2U) && (result == ESP_OK); ++stage)
    {
        const probe_oled_startup_phase_t phase =
            (stage == 0U) ? PROBE_OLED_STARTUP_FILL : PROBE_OLED_STARTUP_REVEAL;
        for (uint32_t step = 1U; (step <= 16U) && (result == ESP_OK); ++step)
        {
            const int64_t next_frame_us = esp_timer_get_time() + INT64_C(120000);
            result = probe_oled_startup_frame(phase, (uint8_t)((step * 255U) / 16U));
            if (result == ESP_OK)
            {
                ui_startup_wait(next_frame_us);
            }
        }
        if ((stage == 0U) && (result == ESP_OK))
        {
            ui_startup_wait(esp_timer_get_time() + INT64_C(150000));
        }
    }
    if (result == ESP_OK)
    {
        ui_startup_wait(esp_timer_get_time() + INT64_C(1200000));
    }
    (void)xQueueReset(ui_events);
    return result;
}

/**
 * @brief Translate one hardware event into a platform-independent settings action.
 * @param[in,out] settings Initialized model owned by the UI task.
 * @param[in] event Debounced event copied from the encoder queue.
 * @return True when the menu needs to be redrawn; unknown events are ignored.
 */
static bool ui_settings_event(probe_ui_settings_t *settings, probe_encoder_event_t event)
{
    bool changed = false;
    switch (event)
    {
    case PROBE_ENCODER_LEFT:
        changed = probe_ui_settings_input(settings, PROBE_UI_SETTINGS_PREVIOUS);
        break;
    case PROBE_ENCODER_RIGHT:
        changed = probe_ui_settings_input(settings, PROBE_UI_SETTINGS_NEXT);
        break;
    case PROBE_ENCODER_CLICK:
        changed = probe_ui_settings_input(settings, PROBE_UI_SETTINGS_SELECT);
        break;
    case PROBE_ENCODER_BACK:
        changed = probe_ui_settings_input(settings, PROBE_UI_SETTINGS_CANCEL);
        break;
    default:
        break;
    }
    return changed;
}

/** @brief Refresh only the explicitly opened Wi-Fi page from AP and diagnostic snapshots. */
static bool ui_wifi_refresh(probe_ui_settings_t *settings)
{
    probe_ui_wifi_view_t view = {0};
    probe_state_t network = {0};
    probe_state_get(&network);
    probe_wifi_setup_status_t status;
    probe_wifi_setup_get_status(&status);
    (void)probe_network_ap_credentials(view.ap_ssid, view.ap_password);
    view.portal_ready = status.ready;
    view.setup_enabled = status.enabled;
    (void)memcpy(view.station_ssid, network.ssid, sizeof(view.station_ssid));
    view.station_connected = network.station_connected;
    view.busy = status.busy;
    const bool changed = probe_ui_settings_wifi_update(settings, &view);
    (void)memset(&view, 0, sizeof(view));
    return changed;
}

/** @brief Restore a valid NVS preset; missing/invalid data keeps the initialized 50% default. */
static uint8_t ui_oled_restore(probe_ui_settings_t *settings)
{
    uint8_t percent = 0U;
    const esp_err_t result = probe_ui_preferences_oled_load(&percent);
    const bool restored = (result == ESP_OK) && probe_ui_settings_oled_restore(settings, percent);
    if ((result != ESP_OK) && (result != ESP_ERR_NVS_NOT_FOUND))
    {
        ESP_LOGW("probe_ui", "OLED preference read failed: %s", esp_err_to_name(result));
    }
    else if ((result == ESP_OK) && !restored)
    {
        ESP_LOGW("probe_ui", "Ignoring unsupported OLED preference: %u", (unsigned int)percent);
    }
    const uint8_t committed = probe_ui_settings_oled_committed_percent(settings);
    ESP_LOGI("probe_ui", "OLED level: %u%% (%s)", (unsigned int)committed,
             restored ? "NVS" : "default");
    return committed;
}

/**
 * @brief Own OLED rendering and consume queued menu events on core 0.
 * @param[in] context Unused FreeRTOS task argument.
 * @note Runs startup first, then draws changed settings at most once per 200 ms. Mode choices
 *       stay in RAM; OLED previews apply immediately and cancel restores the committed value.
 *       Changed OLED commits are saved to NVS only when debug is idle; failed saves retry later.
 *       While Wi-Fi is open, refresh snapshots every 500 ms and dispatch web-mode changes.
 *       An OLED error disables rendering for the remaining task lifetime.
 */
static void ui_task(void *context)
{
    (void)context;
    probe_ui_settings_t settings;
    probe_ui_settings_init(&settings);
    uint8_t stored_oled_percent = ui_oled_restore(&settings);
    bool dirty = true;
    unsigned int applied_contrast = 128U;
    int64_t last_render_us = 0;
    int64_t last_wifi_refresh_us = 0;
    int64_t next_oled_save_us = 0;
    bool oled_ok = (probe_oled_init() == ESP_OK);
    probe_state_oled(oled_ok);
#if CONFIG_PROBE_ENCODER_ENABLE
    const char *input_status = "encoder input task active";
#else
    const char *input_status = "encoder disabled";
#endif
    ESP_LOGI("probe_ui", "OLED %s; %s", oled_ok ? "online" : "not attached (nonfatal)",
             input_status);
    if (oled_ok)
    {
        const esp_err_t startup = ui_startup();
        if (startup != ESP_OK)
        {
            oled_ok = false;
            probe_state_oled(false);
            ESP_LOGW("probe_ui", "Startup display failed: %s", esp_err_to_name(startup));
        }
        else
        {
            ESP_LOGI("probe_ui", "Startup complete: MAGIC DEBUGGER TOOL");
        }
    }
    for (;;)
    {
        probe_encoder_event_t event = PROBE_ENCODER_BACK;
        if (xQueueReceive(ui_events, &event, pdMS_TO_TICKS(50U)) == pdTRUE)
        {
            dirty = ui_settings_event(&settings, event) || dirty;
        }
        const int64_t now_us = esp_timer_get_time();
        const uint8_t committed_oled = probe_ui_settings_oled_committed_percent(&settings);
        if ((committed_oled != stored_oled_percent) && (now_us >= next_oled_save_us))
        {
            /* Retry contention after one second and storage errors after five. Keep the last
             * saved value unchanged until commit succeeds so the latest choice stays pending. */
            next_oled_save_us = now_us + INT64_C(1000000);
            if (probe_debug_configuration_lock())
            {
                const esp_err_t saved = probe_ui_preferences_oled_save(committed_oled);
                probe_debug_configuration_unlock();
                if (saved == ESP_OK)
                {
                    stored_oled_percent = committed_oled;
                    next_oled_save_us = 0;
                    ESP_LOGI("probe_ui", "OLED level saved: %u%%", (unsigned int)committed_oled);
                }
                else
                {
                    next_oled_save_us = now_us + INT64_C(5000000);
                    ESP_LOGW("probe_ui", "OLED save failed, will retry: %s",
                             esp_err_to_name(saved));
                }
            }
        }
        bool setup_enabled = false;
        if (probe_ui_settings_wifi_setup_take(&settings, &setup_enabled))
        {
            (void)probe_wifi_setup_set_enabled(setup_enabled);
            dirty = true;
        }
        if ((settings.page == PROBE_UI_SETTINGS_WIFI) &&
            (dirty || (now_us - last_wifi_refresh_us >= INT64_C(500000))))
        {
            dirty = ui_wifi_refresh(&settings) || dirty;
            last_wifi_refresh_us = now_us;
        }
        if (oled_ok && dirty && ((now_us - last_render_us) >= INT64_C(200000)))
        {
            last_render_us = now_us;
            char lines[PROBE_UI_SETTINGS_ROWS][PROBE_UI_SETTINGS_COLUMNS + 1U];
            probe_ui_settings_render(&settings, lines);
            const unsigned int contrast =
                ((unsigned int)probe_ui_settings_oled_percent(&settings) * 255U + 50U) / 100U;
            esp_err_t display_result = ESP_OK;
            if (contrast != applied_contrast)
            {
                display_result = probe_oled_contrast(contrast);
                if (display_result == ESP_OK)
                {
                    applied_contrast = contrast;
                }
            }
            if (display_result == ESP_OK)
            {
                display_result = probe_oled_draw(lines, PROBE_UI_SETTINGS_ROWS);
            }
            if (display_result != ESP_OK)
            {
                oled_ok = false;
                probe_state_oled(false);
                ESP_LOGW("probe_ui", "OLED went offline; debug remains available");
            }
            dirty = false;
        }
    }
}
/**
 * @brief Create the UI event queue, optional input task and display-owning UI task.
 */
esp_err_t probe_local_ui_start(void)
{
    ui_events = xQueueCreate(32U, sizeof(probe_encoder_event_t));
    esp_err_t result = (ui_events == NULL) ? ESP_ERR_NO_MEM : ESP_OK;
    if (result == ESP_OK)
    {
        const esp_err_t encoder = probe_encoder_start(ui_events);
        if ((encoder != ESP_OK) && (encoder != ESP_ERR_NOT_SUPPORTED))
        {
            result = encoder;
        }
    }
    if (result == ESP_OK)
    {
        result = (xTaskCreatePinnedToCore(ui_task, "local_ui", 4096U, NULL, 1U, NULL, 0) == pdPASS)
                     ? ESP_OK
                     : ESP_ERR_NO_MEM;
    }
    return result;
}
