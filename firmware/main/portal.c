#include "portal.h"
#include <string.h>
#include "cJSON.h"
#include "esp_http_server.h"
#include "esp_system.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "lwip/sockets.h"
#include "net.h"

#define HOME "http://192.168.4.1/"

extern const char page[] asm("_binary_portal_html_start");

static esp_err_t get_page(httpd_req_t *request)
{
    return httpd_resp_sendstr(request, page);
}

static esp_err_t get_networks(httpd_req_t *request)
{
    httpd_resp_set_type(request, "application/json");
    return httpd_resp_sendstr(request, request->user_ctx);
}

static esp_err_t post_save(httpd_req_t *request)
{
    char body[512];
    size_t length = 0;
    while (length < request->content_len && length < sizeof(body) - 1) {
        int got = httpd_req_recv(request, body + length, sizeof(body) - 1 - length);
        if (got <= 0) return ESP_FAIL;
        length += got;
    }
    body[length] = 0;
    cJSON *root = cJSON_Parse(body);
    const char *ssid = cJSON_GetStringValue(cJSON_GetObjectItem(root, "ssid"));
    const char *password = cJSON_GetStringValue(cJSON_GetObjectItem(root, "password"));
    size_t name = ssid ? strlen(ssid) : 0, secret = password ? strlen(password) : 0;
    bool valid = name && name <= 32 && password && (!secret || (secret >= 8 && secret <= 63));
    if (valid) net_save_wifi(ssid, password);
    cJSON_Delete(root);
    if (!valid) return httpd_resp_send_err(request, HTTPD_400_BAD_REQUEST, "Invalid network");
    httpd_resp_sendstr(request, "ok");
    vTaskDelay(pdMS_TO_TICKS(1000));
    esp_restart();
}

static esp_err_t redirect(httpd_req_t *request, httpd_err_code_t error)
{
    httpd_resp_set_status(request, "302 Found");
    httpd_resp_set_hdr(request, "Location", HOME);
    return httpd_resp_sendstr(request, "Todocal display");
}

static void answer_names(void *unused)
{
    static const uint8_t answer[] = {0xC0, 0x0C, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, 192, 168, 4, 1};
    uint8_t packet[512];
    int server = socket(AF_INET, SOCK_DGRAM, 0);
    struct sockaddr_in address = {.sin_family = AF_INET, .sin_port = htons(53), .sin_addr.s_addr = htonl(INADDR_ANY)};
    if (server < 0 || bind(server, (struct sockaddr *)&address, sizeof(address))) {
        vTaskDelete(NULL);
        return;
    }
    for (;;) {
        struct sockaddr_in from;
        socklen_t from_size = sizeof(from);
        int length = recvfrom(server, packet, sizeof(packet) - sizeof(answer), 0, (struct sockaddr *)&from, &from_size);
        if (length < 17 || packet[2] & 0x80) continue;
        int end = 12;
        while (end < length && packet[end]) end += packet[end] + 1;
        end += 5;
        if (end > length) continue;
        bool ipv4 = packet[end - 3] == 1;
        packet[2] = 0x81;
        packet[3] = 0x80;
        memset(packet + 4, 0, 8);
        packet[5] = 1;
        packet[7] = ipv4;
        if (ipv4) {
            memcpy(packet + end, answer, sizeof(answer));
            end += sizeof(answer);
        }
        sendto(server, packet, end, 0, (struct sockaddr *)&from, from_size);
    }
}

void portal_start(char *networks)
{
    httpd_handle_t server;
    httpd_config_t config = HTTPD_DEFAULT_CONFIG();
    config.lru_purge_enable = true;
    ESP_ERROR_CHECK(httpd_start(&server, &config));
    const httpd_uri_t routes[] = {
        {.uri = "/", .method = HTTP_GET, .handler = get_page},
        {.uri = "/networks", .method = HTTP_GET, .handler = get_networks, .user_ctx = networks},
        {.uri = "/save", .method = HTTP_POST, .handler = post_save},
    };
    for (size_t i = 0; i < sizeof(routes) / sizeof(*routes); i++) ESP_ERROR_CHECK(httpd_register_uri_handler(server, &routes[i]));
    ESP_ERROR_CHECK(httpd_register_err_handler(server, HTTPD_404_NOT_FOUND, redirect));
    xTaskCreate(answer_names, "names", 4096, NULL, 4, NULL);
}
