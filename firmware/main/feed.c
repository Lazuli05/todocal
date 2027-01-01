#include "feed.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static const char *string(const cJSON *parent, const char *key)
{
    const char *value = cJSON_GetStringValue(cJSON_GetObjectItem(parent, key));
    return value ? value : "";
}

static int number(const cJSON *item)
{
    return cJSON_IsNumber(item) ? item->valueint : 0;
}

static void read_line(feed_t *feed, const cJSON *item)
{
    line_t *line = &feed->lines[feed->line_count];
    const cJSON *days = cJSON_GetObjectItem(item, "d");
    int state = number(cJSON_GetObjectItem(item, "s"));
    line->text = string(item, "t");
    line->task = state & 1;
    line->done = state & 2;
    for (const cJSON *from = days ? days->child : NULL; from && from->next && line->ranges < MAX_RANGES; from = from->next->next) {
        line->from[line->ranges] = number(from);
        line->to[line->ranges++] = number(from->next);
    }
    if (line->ranges) feed->line_count++;
}

feed_t *feed_parse(const char *body)
{
    cJSON *document = cJSON_Parse(body);
    const cJSON *value = cJSON_GetObjectItem(cJSON_GetObjectItem(document, "fields"), "v");
    cJSON *root = cJSON_Parse(string(value, "stringValue"));
    cJSON_Delete(document);
    feed_t *feed = cJSON_IsObject(root) ? calloc(1, sizeof(*feed)) : NULL;
    if (!feed) {
        cJSON_Delete(root);
        return NULL;
    }
    feed->root = root;
    feed->zone = cJSON_GetObjectItem(root, "zone");
    feed->sunday = cJSON_IsTrue(cJSON_GetObjectItem(root, "sunday"));
    feed->h12 = cJSON_IsTrue(cJSON_GetObjectItem(root, "h12"));
    feed->day = number(cJSON_GetObjectItem(root, "day"));
    const cJSON *item;
    cJSON_ArrayForEach(item, cJSON_GetObjectItem(root, "lines")) {
        if (feed->line_count < MAX_LINES) read_line(feed, item);
    }
    cJSON_ArrayForEach(item, cJSON_GetObjectItem(root, "habits")) {
        if (feed->habit_count == MAX_HABITS) break;
        feed->habits[feed->habit_count++] = (habit_t){string(item, "n"), string(item, "s")};
    }
    const cJSON *place = cJSON_GetObjectItem(root, "place"), *doc = cJSON_GetObjectItem(root, "doc");
    feed->located = cJSON_GetArraySize(place) == 2;
    if (feed->located) {
        feed->latitude = cJSON_GetNumberValue(cJSON_GetArrayItem(place, 0));
        feed->longitude = cJSON_GetNumberValue(cJSON_GetArrayItem(place, 1));
    }
    feed->title = cJSON_GetStringValue(cJSON_GetObjectItem(doc, "n"));
    cJSON_ArrayForEach(item, cJSON_GetObjectItem(doc, "b")) {
        const char *text = cJSON_GetStringValue(cJSON_GetArrayItem(item, 2));
        if (feed->block_count < MAX_BLOCKS && text) {
            feed->blocks[feed->block_count++] = (block_t){number(cJSON_GetArrayItem(item, 0)), number(cJSON_GetArrayItem(item, 1)), text};
        }
    }
    return feed;
}

bool forecast_parse(const char *body, forecast_t *days)
{
    cJSON *root = cJSON_Parse(body);
    const cJSON *daily = cJSON_GetObjectItem(root, "daily");
    int count = 0;
    for (; count < FORECAST_DAYS; count++) {
        const char *date = cJSON_GetStringValue(cJSON_GetArrayItem(cJSON_GetObjectItem(daily, "time"), count));
        const cJSON *low = cJSON_GetArrayItem(cJSON_GetObjectItem(daily, "temperature_2m_min"), count);
        const cJSON *high = cJSON_GetArrayItem(cJSON_GetObjectItem(daily, "temperature_2m_max"), count);
        if (!date || !cJSON_IsNumber(low) || !cJSON_IsNumber(high)) break;
        snprintf(days[count].date, sizeof(days[count].date), "%s", date);
        days[count].low = lround(low->valuedouble);
        days[count].high = lround(high->valuedouble);
    }
    cJSON_Delete(root);
    return count == FORECAST_DAYS;
}

void feed_free(feed_t *feed)
{
    if (!feed) return;
    cJSON_Delete(feed->root);
    free(feed);
}

time_t feed_local(const feed_t *feed, time_t now)
{
    int offset = 0;
    const cJSON *change;
    cJSON_ArrayForEach(change, feed->zone) {
        const cJSON *from = cJSON_GetArrayItem(change, 0);
        if (cJSON_IsNumber(from) && from->valuedouble <= now) offset = number(cJSON_GetArrayItem(change, 1));
    }
    return now + offset * 60;
}

bool line_on(const line_t *line, int day)
{
    for (int i = 0; i < line->ranges; i++) {
        if (line->from[i] <= day && line->to[i] >= day) return true;
    }
    return false;
}

bool line_starts(const line_t *line, int day)
{
    for (int i = 0; i < line->ranges; i++) {
        if (line->from[i] == day) return true;
    }
    return false;
}

int line_end(const line_t *line)
{
    int end = line->to[0];
    for (int i = 1; i < line->ranges; i++) {
        if (line->to[i] > end) end = line->to[i];
    }
    return end;
}

bool habit_done(const feed_t *feed, const habit_t *habit, int day)
{
    int length = strlen(habit->days), at = length - 1 - (feed->day - day);
    return at >= 0 && at < length && habit->days[at] == '1';
}

int habit_streak(const feed_t *feed, const habit_t *habit, int today)
{
    int day = habit_done(feed, habit, today) ? today : today - 1, count = 0;
    while (habit_done(feed, habit, day - count)) count++;
    return count;
}
