#pragma once
#include "feed.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"

typedef enum { NET_JOINING, NET_SETUP, NET_PAIR, NET_ONLINE, NET_OFFLINE, NET_FEED, NET_WEATHER } net_event_t;

typedef struct {
    net_event_t event;
    feed_t *feed;
    forecast_t forecast[FORECAST_DAYS];
} net_message_t;

typedef struct {
    char ssid[33], password[65], token[33];
    char ap_name[16], ap_password[9];
} net_info_t;

extern net_info_t net_info;

QueueHandle_t net_start(void);
void net_refresh(void);
void net_reconfigure(void);
void net_save_wifi(const char *ssid, const char *password);
