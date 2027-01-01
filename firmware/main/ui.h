#pragma once
#include <stdbool.h>
#include <time.h>
#include "feed.h"
#include "u8g2.h"

#define WIDTH 400
#define HEIGHT 300

typedef enum { VIEW_TODAY, VIEW_DOC, VIEW_MONTH, VIEW_HABITS, VIEW_COUNT } view_t;

void ui_init(u8g2_t *g);
void ui_message(u8g2_t *g, const char *title, const char *first, const char *second);
void ui_setup(u8g2_t *g, const char *network, const char *password);
void ui_pair(u8g2_t *g, const char *address, const char *code);
int ui_feed(u8g2_t *g, const feed_t *feed, const forecast_t *forecast, view_t view, int page, time_t now, bool offline);
