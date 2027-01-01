#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include "driver/gpio.h"
#include "esp_log.h"
#include "net.h"
#include "panel.h"
#include "ui.h"

#define PIN_KEY 18
#define PIN_BOOT 0
#define TICK_MS 25
#define HOLD_MS 3000
#define CLOCK_SET 1700000000

typedef struct {
    int pin, held;
} button_t;

static u8g2_t canvas;
static feed_t *feed;
static net_event_t state = NET_JOINING;
static view_t view;
static bool offline;
static forecast_t forecast[FORECAST_DAYS];
static int page, pages = 1;

static int released(button_t *button)
{
    if (!gpio_get_level(button->pin)) {
        button->held += TICK_MS;
        return 0;
    }
    int held = button->held;
    button->held = 0;
    return held >= TICK_MS * 2 ? held : 0;
}

static void draw(time_t now)
{
    if (state == NET_SETUP) {
        ui_setup(&canvas, net_info.ap_name, net_info.ap_password);
    } else if (state == NET_PAIR) {
        char address[160], code[5] = {0};
        snprintf(address, sizeof(address), "%s/?display=%s", CONFIG_TODOCAL_APP_URL, net_info.token);
        for (int i = 0; i < 4; i++) code[i] = toupper((unsigned char)net_info.token[i]);
        ui_pair(&canvas, address, code);
    } else if (!feed) {
        char line[64];
        snprintf(line, sizeof(line), offline ? "Can't reach Todocal through %s" : "Joining %s", net_info.ssid);
        ui_message(&canvas, "Todocal", line, offline ? "Hold BOOT for 3 seconds to change Wi-Fi" : "");
    } else if (now < CLOCK_SET) {
        ui_message(&canvas, "Todocal", "Setting the clock", "");
    } else {
        pages = ui_feed(&canvas, feed, forecast, view, page, now, offline);
        if (page >= pages) {
            page = 0;
            pages = ui_feed(&canvas, feed, forecast, view, page, now, offline);
        }
    }
    panel_show(&canvas);
}

static bool has(view_t which)
{
    return which == VIEW_DOC ? feed->title != NULL : which != VIEW_HABITS || feed->habit_count;
}

static void receive(const net_message_t *message)
{
    if (message->event == NET_WEATHER) {
        memcpy(forecast, message->forecast, sizeof(forecast));
        return;
    }
    offline = message->event == NET_OFFLINE;
    if (message->event == NET_FEED || message->event == NET_PAIR) {
        feed_free(feed);
        feed = message->feed;
    }
    if (message->event != NET_OFFLINE) state = message->event;
    if (feed && !has(view)) view = VIEW_TODAY;
}

void app_main(void)
{
    const gpio_config_t pins = {.pin_bit_mask = 1ULL << PIN_KEY | 1ULL << PIN_BOOT, .mode = GPIO_MODE_INPUT, .pull_up_en = GPIO_PULLUP_ENABLE};
    button_t key = {.pin = PIN_KEY}, boot = {.pin = PIN_BOOT};
    ESP_ERROR_CHECK(gpio_config(&pins));
    esp_log_level_set("QRCODE", ESP_LOG_WARN);
    panel_init();
    ui_init(&canvas);
    ui_message(&canvas, "Todocal", "Starting", "");
    panel_show(&canvas);
    QueueHandle_t messages = net_start();
    time_t minute = 0;
    for (;;) {
        net_message_t message;
        bool changed = false;
        if (xQueueReceive(messages, &message, pdMS_TO_TICKS(TICK_MS))) {
            receive(&message);
            changed = true;
        }
        if (released(&key) && feed) {
            do view = (view + 1) % VIEW_COUNT;
            while (!has(view));
            page = 0;
            changed = true;
        }
        int pressed = released(&boot);
        if (pressed >= HOLD_MS) net_reconfigure();
        if (pressed && feed && page + 1 < pages) {
            page++;
            changed = true;
        } else if (pressed) {
            page = 0;
            net_refresh();
            changed = true;
        }
        if (boot.held == HOLD_MS) {
            ui_message(&canvas, "Wi-Fi setup", "Let go of BOOT to continue", "");
            panel_show(&canvas);
            continue;
        }
        time_t now = time(NULL);
        if (now / 60 != minute) {
            minute = now / 60;
            changed = true;
        }
        if (changed) draw(now);
    }
}
