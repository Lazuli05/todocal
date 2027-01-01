#include "net.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "cJSON.h"
#include "esp_crt_bundle.h"
#include "esp_event.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "esp_mac.h"
#include "esp_netif.h"
#include "esp_netif_sntp.h"
#include "esp_random.h"
#include "esp_system.h"
#include "esp_timer.h"
#include "esp_wifi.h"
#include "freertos/event_groups.h"
#include "freertos/task.h"
#include "nvs_flash.h"
#include "portal.h"

#define CONNECTED BIT0
#define MAX_BODY (256 * 1024)
#define PAIRED_SECONDS 60
#define PAIRING_SECONDS 10
#define WEATHER_SECONDS 3600
#define WEATHER_RETRY_SECONDS 600

static const char *TAG = "net";
net_info_t net_info;
static QueueHandle_t messages;
static EventGroupHandle_t link_state;
static TaskHandle_t poller;
static nvs_handle_t store;
static bool paired;
static char weather_url[256];

typedef struct {
    char *data;
    size_t length;
} body_t;

static void post(net_event_t event, feed_t *feed)
{
    const net_message_t message = {.event = event, .feed = feed};
    xQueueSend(messages, &message, portMAX_DELAY);
}

static void load(const char *key, char *out, size_t size)
{
    if (nvs_get_str(store, key, out, &size) != ESP_OK) out[0] = 0;
}

static void save_flag(const char *key, bool on)
{
    ESP_ERROR_CHECK(nvs_set_u8(store, key, on));
    ESP_ERROR_CHECK(nvs_commit(store));
}

static bool load_flag(const char *key)
{
    uint8_t on = 0;
    nvs_get_u8(store, key, &on);
    return on;
}

void net_save_wifi(const char *ssid, const char *password)
{
    ESP_ERROR_CHECK(nvs_set_str(store, "ssid", ssid));
    ESP_ERROR_CHECK(nvs_set_str(store, "password", password));
    ESP_ERROR_CHECK(nvs_commit(store));
}

void net_reconfigure(void)
{
    save_flag("setup", true);
    esp_restart();
}

void net_refresh(void)
{
    if (poller) xTaskNotifyGive(poller);
}

static void new_token(void)
{
    uint8_t random[16];
    esp_fill_random(random, sizeof(random));
    for (int i = 0; i < 16; i++) sprintf(net_info.token + i * 2, "%02x", random[i]);
    paired = false;
    ESP_ERROR_CHECK(nvs_set_str(store, "token", net_info.token));
    save_flag("paired", false);
}

static void on_network(void *context, esp_event_base_t base, int32_t id, void *data)
{
    if (base == IP_EVENT) {
        xEventGroupSetBits(link_state, CONNECTED);
    } else if (id == WIFI_EVENT_STA_START) {
        esp_wifi_connect();
    } else if (id == WIFI_EVENT_STA_DISCONNECTED) {
        ESP_LOGW(TAG, "Wi-Fi lost, reason %d", ((wifi_event_sta_disconnected_t *)data)->reason);
        xEventGroupClearBits(link_state, CONNECTED);
        esp_wifi_connect();
    }
}

static esp_err_t on_http(esp_http_client_event_t *event)
{
    body_t *body = event->user_data;
    if (event->event_id != HTTP_EVENT_ON_DATA) return ESP_OK;
    if (body->length + event->data_len > MAX_BODY) return ESP_FAIL;
    char *data = realloc(body->data, body->length + event->data_len + 1);
    if (!data) return ESP_ERR_NO_MEM;
    memcpy(data + body->length, event->data, event->data_len);
    body->data = data;
    body->length += event->data_len;
    data[body->length] = 0;
    return ESP_OK;
}

static int request(esp_http_client_handle_t *client, const char *url, body_t *body)
{
    for (int attempt = 0; attempt < 2; attempt++) {
        bool reused = *client;
        if (reused) {
            esp_http_client_set_url(*client, url);
        } else {
            const esp_http_client_config_t config = {
                .url = url,
                .event_handler = on_http,
                .crt_bundle_attach = esp_crt_bundle_attach,
                .keep_alive_enable = true,
                .timeout_ms = 15000,
                .buffer_size = 4096,
            };
            *client = esp_http_client_init(&config);
            if (!*client) return -1;
        }
        free(body->data);
        *body = (body_t){0};
        esp_http_client_set_user_data(*client, body);
        esp_err_t error = esp_http_client_perform(*client);
        if (error == ESP_OK) return esp_http_client_get_status_code(*client);
        ESP_LOGW(TAG, "Request failed: %s", esp_err_to_name(error));
        esp_http_client_cleanup(*client);
        *client = NULL;
        if (!reused) break;
    }
    return -1;
}

static int fetch(body_t *body)
{
    static esp_http_client_handle_t client;
    char url[256];
    snprintf(url, sizeof(url), "%s/%s?mask.fieldPaths=v", CONFIG_TODOCAL_FEED_URL, net_info.token);
    return request(&client, url, body);
}

static void locate(const feed_t *feed)
{
    weather_url[0] = 0;
    if (!feed->located) return;
    snprintf(weather_url, sizeof(weather_url),
             "https://api.open-meteo.com/v1/forecast?latitude=%.2f&longitude=%.2f&daily=temperature_2m_max,temperature_2m_min&timezone=auto&temperature_unit=celsius&forecast_days=%d",
             feed->latitude, feed->longitude, FORECAST_DAYS);
}

static void update_weather(void)
{
    static char asked[sizeof(weather_url)];
    static int64_t due;
    if (!*weather_url || (!strcmp(asked, weather_url) && esp_timer_get_time() < due)) return;
    strcpy(asked, weather_url);
    esp_http_client_handle_t client = NULL;
    body_t body = {0};
    net_message_t message = {.event = NET_WEATHER};
    int status = request(&client, weather_url, &body);
    bool parsed = status == 200 && body.data && forecast_parse(body.data, message.forecast);
    ESP_LOGI(TAG, "Weather status %d, %s", status, parsed ? "ok" : "no forecast");
    if (parsed) xQueueSend(messages, &message, portMAX_DELAY);
    due = esp_timer_get_time() + (parsed ? WEATHER_SECONDS : WEATHER_RETRY_SECONDS) * 1000000LL;
    if (client) esp_http_client_cleanup(client);
    free(body.data);
}

static void follow(void *unused)
{
    body_t shown = {0};
    bool online = false;
    for (;;) {
        bool linked = xEventGroupWaitBits(link_state, CONNECTED, false, true, pdMS_TO_TICKS(20000)) & CONNECTED;
        body_t body = {0};
        int status = linked ? fetch(&body) : -1;
        ESP_LOGI(TAG, "Feed status %d, %u bytes", status, (unsigned)body.length);
        if (status == 200 && shown.data && body.data && !strcmp(shown.data, body.data)) {
            if (!online) post(NET_ONLINE, NULL);
        } else if (status == 200) {
            feed_t *feed = body.data ? feed_parse(body.data) : NULL;
            if (feed) {
                locate(feed);
                post(NET_FEED, feed);
                free(shown.data);
                shown = body;
                body.data = NULL;
            }
            if (feed && !paired) save_flag("paired", paired = true);
        } else if (status == 404 || (status == 403 && !paired)) {
            if (paired) new_token();
            free(shown.data);
            shown = (body_t){0};
            post(NET_PAIR, NULL);
        } else if (online || !shown.data) {
            post(NET_OFFLINE, NULL);
        }
        online = status == 200;
        if (online) update_weather();
        free(body.data);
        if (linked) ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS((paired && status > 0 ? PAIRED_SECONDS : PAIRING_SECONDS) * 1000));
    }
}

static char *scan(void)
{
    wifi_ap_record_t *found = calloc(20, sizeof(*found));
    uint16_t count = 20;
    cJSON *names = cJSON_CreateArray();
    if (found && esp_wifi_scan_start(NULL, true) == ESP_OK && esp_wifi_scan_get_ap_records(&count, found) == ESP_OK) {
        for (int i = 0; i < count; i++) {
            const char *name = (const char *)found[i].ssid;
            bool listed = !*name;
            const cJSON *item;
            cJSON_ArrayForEach(item, names) listed |= !strcmp(item->valuestring, name);
            if (!listed) cJSON_AddItemToArray(names, cJSON_CreateString(name));
        }
    }
    free(found);
    char *out = cJSON_PrintUnformatted(names);
    cJSON_Delete(names);
    return out;
}

static void start_setup(void)
{
    static const char letters[] = "abcdefghjkmnpqrstuvwxyz23456789";
    esp_netif_create_default_wifi_ap();
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_start());
    char *networks = scan();
    for (int i = 0; i < 8; i++) net_info.ap_password[i] = letters[esp_random() % (sizeof(letters) - 1)];
    uint8_t mac[6];
    ESP_ERROR_CHECK(esp_read_mac(mac, ESP_MAC_WIFI_SOFTAP));
    snprintf(net_info.ap_name, sizeof(net_info.ap_name), "Todocal-%02X%02X", mac[4], mac[5]);
    wifi_config_t config = {.ap = {.max_connection = 2, .authmode = WIFI_AUTH_WPA2_PSK, .channel = 1}};
    strcpy((char *)config.ap.ssid, net_info.ap_name);
    strcpy((char *)config.ap.password, net_info.ap_password);
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP, &config));
    portal_start(networks);
    post(NET_SETUP, NULL);
}

static void start_station(void)
{
    wifi_config_t config = {.sta = {.threshold.authmode = *net_info.password ? WIFI_AUTH_WPA_PSK : WIFI_AUTH_OPEN}};
    memcpy(config.sta.ssid, net_info.ssid, strlen(net_info.ssid));
    memcpy(config.sta.password, net_info.password, strlen(net_info.password));
    ESP_ERROR_CHECK(esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, on_network, NULL));
    ESP_ERROR_CHECK(esp_event_handler_register(IP_EVENT, IP_EVENT_STA_GOT_IP, on_network, NULL));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &config));
    post(NET_JOINING, NULL);
    ESP_ERROR_CHECK(esp_wifi_start());
    if (strlen(net_info.token) != 32) new_token();
    const esp_sntp_config_t clock = ESP_NETIF_SNTP_DEFAULT_CONFIG("pool.ntp.org");
    ESP_ERROR_CHECK(esp_netif_sntp_init(&clock));
    xTaskCreate(follow, "follow", 10240, NULL, 5, &poller);
}

QueueHandle_t net_start(void)
{
    messages = xQueueCreate(8, sizeof(net_message_t));
    link_state = xEventGroupCreate();
    esp_err_t error = nvs_flash_init();
    if (error == ESP_ERR_NVS_NO_FREE_PAGES || error == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        error = nvs_flash_init();
    }
    ESP_ERROR_CHECK(error);
    ESP_ERROR_CHECK(nvs_open("todocal", NVS_READWRITE, &store));
    load("ssid", net_info.ssid, sizeof(net_info.ssid));
    load("password", net_info.password, sizeof(net_info.password));
    load("token", net_info.token, sizeof(net_info.token));
    paired = load_flag("paired");
    bool setup = load_flag("setup");
    if (setup) save_flag("setup", false);

    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_sta();
    const wifi_init_config_t config = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&config));
    ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));
    if (setup || !*net_info.ssid) start_setup();
    else start_station();
    return messages;
}
