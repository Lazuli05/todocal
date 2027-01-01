#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <time.h>
#include "cJSON.h"

#define MAX_LINES 200
#define MAX_RANGES 8
#define MAX_HABITS 12
#define MAX_BLOCKS 300
#define FORECAST_DAYS 3

typedef struct {
    const char *text;
    bool task, done;
    int ranges;
    int from[MAX_RANGES], to[MAX_RANGES];
} line_t;

typedef struct {
    const char *name, *days;
} habit_t;

typedef enum { BLOCK_TEXT, BLOCK_H1, BLOCK_H2, BLOCK_H3, BLOCK_BULLET, BLOCK_OPEN, BLOCK_DONE, BLOCK_RULE } block_kind_t;

typedef struct {
    block_kind_t kind;
    int depth;
    const char *text;
} block_t;

typedef struct {
    char date[11];
    int low, high;
} forecast_t;

typedef struct {
    cJSON *root;
    const cJSON *zone;
    bool sunday, h12, located;
    double latitude, longitude;
    int day;
    const char *title;
    int line_count, habit_count, block_count;
    line_t lines[MAX_LINES];
    habit_t habits[MAX_HABITS];
    block_t blocks[MAX_BLOCKS];
} feed_t;

feed_t *feed_parse(const char *body);
void feed_free(feed_t *feed);
bool forecast_parse(const char *body, forecast_t *days);
time_t feed_local(const feed_t *feed, time_t now);
bool line_on(const line_t *line, int day);
bool line_starts(const line_t *line, int day);
int line_end(const line_t *line);
bool habit_done(const feed_t *feed, const habit_t *habit, int day);
int habit_streak(const feed_t *feed, const habit_t *habit, int today);
