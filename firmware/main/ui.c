#include "ui.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "qrcode.h"

#define SIDE 138
#define SMALL u8g2_font_helvR08_te
#define SMALL_BOLD u8g2_font_helvB08_te
#define BODY u8g2_font_helvR12_te
#define BODY_BOLD u8g2_font_helvB12_te
#define TITLE u8g2_font_helvB18_te
#define LARGE u8g2_font_helvB24_te
#define CLOCK u8g2_font_logisoso42_tn

static const char *const days[] = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
static const char *const months[] = {"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"};
static const struct { uint16_t code; const char *text; } swaps[] = {
    {0x00A0, " "}, {0x2010, "-"}, {0x2011, "-"}, {0x2012, "-"}, {0x2013, "-"}, {0x2014, "-"}, {0x2018, "'"}, {0x2019, "'"}, {0x201C, "\""}, {0x201D, "\""},
    {0x2022, "\xC2\xB7"}, {0x2026, "..."}, {0x2190, "<-"}, {0x2192, "->"}, {0x2197, ""}, {0x2212, "-"}, {0x2264, "<="}, {0x2265, ">="},
};

static int current_day;

enum { BOLD = 1, ITALIC = 2, UNDERLINE = 4, STRIKE = 8, HIGHLIGHT = 16 };

static int weekday(int day)
{
    return ((day + 4) % 7 + 7) % 7;
}

static struct tm date(int day)
{
    time_t seconds = (time_t)day * 86400;
    struct tm out;
#ifdef _WIN32
    gmtime_s(&out, &seconds);
#else
    gmtime_r(&seconds, &out);
#endif
    return out;
}

static const char *decode(const char *at, uint32_t *code)
{
    uint8_t lead = *at++;
    int more = lead >= 0xF0 ? 3 : lead >= 0xE0 ? 2 : lead >= 0xC0 ? 1 : 0;
    *code = more ? lead & (0x3F >> more) : lead;
    while (more-- && (*at & 0xC0) == 0x80) *code = *code << 6 | (*at++ & 0x3F);
    return at;
}

static const char *countdown(const char *at, char *out, size_t size)
{
    char *end;
    int away = strtol(at, &end, 10) - current_day;
    if (away == 0) snprintf(out, size, "today");
    else if (away == 1) snprintf(out, size, "tomorrow");
    else if (away == -1) snprintf(out, size, "yesterday");
    else snprintf(out, size, away > 0 ? "in %d days" : "%d days ago", abs(away));
    return *end == 1 ? end + 1 : end;
}

static unsigned sign(uint32_t code)
{
    return code >= 2 && code <= 6 ? 1 << (code - 2) : 0;
}

static void clean(u8g2_t *g, const char *text, char *out, size_t size)
{
    size_t length = 0;
    bool begun = false;
    while (*text) {
        uint32_t code;
        char away[24];
        const char *next = decode(text, &code), *piece = text;
        size_t bytes = next - text;
        if (code == 1) {
            next = countdown(next, away, sizeof(away));
            piece = away;
            bytes = strlen(away);
        } else if (code == '\n' || sign(code)) {
            bytes = 1;
        } else if (code > 0xFFFF || !u8g2_IsGlyph(g, code)) {
            piece = "";
            for (size_t i = 0; i < sizeof(swaps) / sizeof(*swaps); i++) {
                if (swaps[i].code == code) piece = swaps[i].text;
            }
            bytes = strlen(piece);
        }
        if (length + bytes >= size) break;
        if (begun || *piece != ' ') {
            memcpy(out + length, piece, bytes);
            length += bytes;
            begun |= bytes && !sign(code);
        }
        text = next;
    }
    out[length] = 0;
}

static void set_style(u8g2_t *g, const uint8_t *font, unsigned style)
{
    bool bold = style & BOLD;
    u8g2_SetFont(g, bold && font == BODY ? BODY_BOLD : bold && font == SMALL ? SMALL_BOLD : font);
}

static void draw_slanted(u8g2_t *g, int x, int y, const char *value)
{
    enum { BAND = 4 };
    for (int shift = -2; shift * BAND < u8g2_GetAscent(g); shift++) {
        int bottom = y + 1 - (shift + 1) * BAND, top = bottom - BAND;
        if (bottom <= 0) break;
        u8g2_SetClipWindow(g, 0, top < 0 ? 0 : top, WIDTH, bottom > HEIGHT ? HEIGHT : bottom);
        u8g2_DrawUTF8(g, x + shift, y, value);
    }
    u8g2_SetMaxClipWindow(g);
}

static int rich(u8g2_t *g, int x, int y, const char *line, unsigned *style, unsigned always, bool draw)
{
    const uint8_t *font = g->font;
    char part[240];
    int start = x;
    while (*line) {
        size_t length = 0;
        int width = 0;
        set_style(g, font, *style);
        while (line[length] && !sign(line[length]) && length < sizeof(part) - 4) {
            uint32_t code;
            const char *next = decode(line + length, &code);
            width += u8g2_GetGlyphWidth(g, code);
            length = next - line;
        }
        if (!length) {
            *style ^= sign(*line++);
            continue;
        }
        if (draw) {
            unsigned look = *style | always;
            int ascent = u8g2_GetAscent(g);
            memcpy(part, line, length);
            part[length] = 0;
            if (look & HIGHLIGHT) {
                u8g2_DrawBox(g, x - 1, y - ascent - 1, width + 1, ascent - u8g2_GetDescent(g) + 2);
                u8g2_SetDrawColor(g, 0);
            }
            if (look & ITALIC) draw_slanted(g, x, y, part);
            else u8g2_DrawUTF8(g, x, y, part);
            if (look & UNDERLINE) u8g2_DrawHLine(g, x, y + 2, width);
            if (look & STRIKE) u8g2_DrawHLine(g, x, y - (ascent + 1) * 2 / 5, width);
            if (look & HIGHLIGHT) u8g2_SetDrawColor(g, 1);
        }
        x += width;
        line += length;
    }
    u8g2_SetFont(g, font);
    return x - start;
}

static int measure(u8g2_t *g, const char *line)
{
    unsigned style = 0;
    return rich(g, 0, 0, line, &style, 0, false);
}

static int text(u8g2_t *g, int x, int y, int room, const char *value, unsigned always)
{
    unsigned style = 0;
    char line[200];
    clean(g, value, line, sizeof(line) - 3);
    for (char *at = line; *at; at++) {
        if (*at == '\n') *at = ' ';
    }
    int width = measure(g, line), length = strlen(line);
    while (width > room && length) {
        while (length && (line[--length] & 0xC0) == 0x80) {}
        while (length && line[length - 1] == ' ') length--;
        strcpy(line + length, "...");
        width = measure(g, line);
    }
    return rich(g, x, y, line, &style, always, true);
}

static void centered(u8g2_t *g, int x, int width, int y, const char *value)
{
    u8g2_DrawUTF8(g, x + (width - u8g2_GetUTF8Width(g, value)) / 2, y, value);
}

static void ending(u8g2_t *g, int right, int y, const char *value)
{
    u8g2_DrawUTF8(g, right - u8g2_GetUTF8Width(g, value), y, value);
}

static void clock_text(char *out, size_t size, const feed_t *feed, const struct tm *at)
{
    int hour = feed->h12 ? (at->tm_hour + 11) % 12 + 1 : at->tm_hour;
    snprintf(out, size, feed->h12 ? "%d:%02d" : "%02d:%02d", hour, at->tm_min);
}

static bool overdue(const line_t *line, int today)
{
    return line->task && !line->done && line_end(line) < today;
}

void ui_init(u8g2_t *g)
{
    static const u8x8_display_info_t info = {.tile_width = WIDTH / 8, .tile_height = (HEIGHT + 7) / 8, .pixel_width = WIDTH, .pixel_height = HEIGHT};
    static uint8_t buffer[WIDTH * ((HEIGHT + 7) / 8)];
    u8x8_SetupDefaults(u8g2_GetU8x8(g));
    u8g2_GetU8x8(g)->display_info = &info;
    u8g2_SetupBuffer(g, buffer, info.tile_height, u8g2_ll_hvline_vertical_top_lsb, U8G2_R0);
    u8g2_SetFontMode(g, 1);
}

static u8g2_t *canvas;
static int qr_x, qr_y, qr_size;

static void draw_qr(esp_qrcode_handle_t code)
{
    int count = esp_qrcode_get_size(code), scale = qr_size / count, edge = (qr_size - count * scale) / 2;
    for (int y = 0; y < count; y++) {
        for (int x = 0; x < count; x++) {
            if (esp_qrcode_get_module(code, x, y)) u8g2_DrawBox(canvas, qr_x + edge + x * scale, qr_y + edge + y * scale, scale, scale);
        }
    }
}

static void qr(u8g2_t *g, int x, int y, int size, const char *value)
{
    canvas = g;
    qr_x = x;
    qr_y = y;
    qr_size = size;
    esp_qrcode_config_t config = ESP_QRCODE_CONFIG_DEFAULT();
    config.display_func = draw_qr;
    esp_qrcode_generate(&config, value);
}

void ui_message(u8g2_t *g, const char *title, const char *first, const char *second)
{
    u8g2_ClearBuffer(g);
    u8g2_SetFont(g, TITLE);
    centered(g, 0, WIDTH, 138, title);
    u8g2_SetFont(g, BODY);
    centered(g, 0, WIDTH, 168, first);
    centered(g, 0, WIDTH, 188, second);
}

void ui_setup(u8g2_t *g, const char *network, const char *password)
{
    char value[96];
    snprintf(value, sizeof(value), "WIFI:T:WPA;S:%s;P:%s;;", network, password);
    u8g2_ClearBuffer(g);
    qr(g, 16, 62, 176, value);
    u8g2_SetFont(g, TITLE);
    u8g2_DrawUTF8(g, 16, 36, "Set up Wi-Fi");
    u8g2_SetFont(g, BODY_BOLD);
    u8g2_DrawUTF8(g, 212, 80, "1. Join this display");
    u8g2_DrawUTF8(g, 212, 178, "2. Pick your Wi-Fi");
    u8g2_SetFont(g, BODY);
    u8g2_DrawUTF8(g, 212, 100, "Scan the code, or join");
    u8g2_DrawUTF8(g, 212, 120, network);
    snprintf(value, sizeof(value), "Password %s", password);
    u8g2_DrawUTF8(g, 212, 140, value);
    u8g2_DrawUTF8(g, 212, 198, "on the page that opens,");
    u8g2_DrawUTF8(g, 212, 218, "or go to 192.168.4.1");
}

void ui_pair(u8g2_t *g, const char *address, const char *code)
{
    u8g2_ClearBuffer(g);
    qr(g, 10, 48, 204, address);
    u8g2_SetFont(g, TITLE);
    u8g2_DrawUTF8(g, 232, 84, "Connect");
    u8g2_DrawUTF8(g, 232, 108, "Todocal");
    u8g2_SetFont(g, BODY);
    u8g2_DrawUTF8(g, 232, 142, "Scan the code, sign in");
    u8g2_DrawUTF8(g, 232, 162, "and press Connect.");
    u8g2_SetFont(g, BODY);
    u8g2_DrawUTF8(g, 232, 204, "This is display");
    u8g2_SetFont(g, LARGE);
    u8g2_DrawUTF8(g, 232, 236, code);
}

static int week_start(const feed_t *feed, int day)
{
    return day - (weekday(day) - (feed->sunday ? 0 : 1) + 7) % 7;
}

static int lines_on(const feed_t *feed, int day)
{
    int count = 0;
    for (int i = 0; i < feed->line_count; i++) count += line_on(&feed->lines[i], day) && !feed->lines[i].done;
    return count;
}

static void temperature(u8g2_t *g, int x, const char *name, int degrees)
{
    enum { GAP = 4 };
    char value[16];
    snprintf(value, sizeof(value), "%d\xC2\xB0", degrees);
    u8g2_SetFont(g, SMALL);
    int label = u8g2_GetUTF8Width(g, name);
    u8g2_SetFont(g, BODY_BOLD);
    x += (SIDE / 2 - label - GAP - u8g2_GetUTF8Width(g, value)) / 2;
    u8g2_DrawUTF8(g, x + label + GAP, 291, value);
    u8g2_SetFont(g, SMALL);
    u8g2_DrawUTF8(g, x, 291, name);
}

static void side(u8g2_t *g, const feed_t *feed, const forecast_t *forecast, const struct tm *now, int today, bool offline)
{
    char value[32];
    u8g2_DrawBox(g, 0, 0, SIDE, HEIGHT);
    u8g2_SetDrawColor(g, 0);
    clock_text(value, sizeof(value), feed, now);
    u8g2_SetFont(g, CLOCK);
    centered(g, 0, SIDE, 58, value);
    u8g2_SetFont(g, TITLE);
    centered(g, 0, SIDE, 92, days[now->tm_wday]);
    snprintf(value, sizeof(value), "%s %d", months[now->tm_mon], now->tm_mday);
    u8g2_SetFont(g, BODY);
    centered(g, 0, SIDE, 112, value);

    int first = today - now->tm_mday + 1, start = week_start(feed, first);
    u8g2_SetFont(g, SMALL_BOLD);
    for (int i = 0; i < 7; i++) centered(g, 6 + i * 18, 18, 144, (char[]){days[weekday(start + i)][0], 0});
    u8g2_SetFont(g, SMALL);
    for (int i = 0; i < 42; i++) {
        int day = start + i, x = 6 + i % 7 * 18, y = 164 + i / 7 * 20;
        struct tm at = date(day);
        if (at.tm_mon != now->tm_mon) continue;
        if (day == today) {
            u8g2_DrawRBox(g, x, y - 12, 18, 18, 3);
            u8g2_SetDrawColor(g, 1);
        }
        snprintf(value, sizeof(value), "%d", at.tm_mday);
        centered(g, x, 18, y, value);
        if (lines_on(feed, day)) u8g2_DrawBox(g, x + 7, y + 2, 4, 2);
        u8g2_SetDrawColor(g, 0);
    }
    if (offline) centered(g, 0, SIDE, 127, "Offline");
    strftime(value, sizeof(value), "%Y-%m-%d", now);
    for (int i = 0; i < FORECAST_DAYS; i++) {
        if (strcmp(value, forecast[i].date)) continue;
        temperature(g, 0, "Low", forecast[i].low);
        temperature(g, SIDE / 2, "High", forecast[i].high);
        break;
    }
    u8g2_SetDrawColor(g, 1);
}

#define BOTTOM 284
#define STEP 17
#define MARK 19

typedef struct {
    u8g2_t *g;
    int left, top, y, page, wanted;
} flow_t;

static bool flow_row(flow_t *flow, int height)
{
    if (flow->y > flow->top && flow->y + height > BOTTOM) {
        flow->page++;
        flow->y = flow->top;
    }
    return flow->page == flow->wanted;
}

static void flow_gap(flow_t *flow, int height)
{
    if (flow->y > flow->top) flow->y += height;
}

static int flow_end(flow_t *flow)
{
    int pages = flow->page + 1;
    if (pages > 1) {
        char value[32];
        snprintf(value, sizeof(value), "%d/%d", flow->wanted + 1, pages);
        u8g2_SetFont(flow->g, SMALL_BOLD);
        ending(flow->g, WIDTH - 8, 297, value);
    }
    return pages;
}

static const char *take_line(u8g2_t *g, const char *at, int room, char *out, size_t size, unsigned style)
{
    const uint8_t *font = g->font;
    const char *start = at, *space = NULL, *end;
    int width = 0;
    set_style(g, font, style);
    while (*at && *at != '\n') {
        uint32_t code;
        const char *next = decode(at, &code);
        if (sign(code)) set_style(g, font, style ^= sign(code));
        else width += u8g2_GetGlyphWidth(g, code);
        if (code == ' ') space = at;
        else if (width > room || next - start >= (int)size) break;
        at = next;
    }
    u8g2_SetFont(g, font);
    end = at;
    if (*at == '\n') {
        at++;
    } else if (*at) {
        if (space) end = at = space;
        else if (at == start) {
            uint32_t code;
            end = at = decode(at, &code);
        }
        while (*at == ' ') at++;
    }
    while (end > start && end[-1] == ' ') end--;
    size_t length = end - start;
    if (length >= size) length = size - 1;
    memcpy(out, start, length);
    out[length] = 0;
    return at;
}

static void draw_mark(u8g2_t *g, int x, int y, block_kind_t kind)
{
    if (kind == BLOCK_BULLET) {
        u8g2_DrawBox(g, x + 4, y - 7, 4, 4);
        return;
    }
    u8g2_DrawRFrame(g, x, y - 11, 12, 12, 2);
    if (kind != BLOCK_DONE) return;
    u8g2_DrawLine(g, x + 3, y - 5, x + 5, y - 3);
    u8g2_DrawLine(g, x + 5, y - 3, x + 9, y - 8);
}

static void flow_text(flow_t *flow, int x, block_kind_t kind, const char *value, int step)
{
    static char whole[2600];
    char line[240];
    bool marked = kind == BLOCK_BULLET || kind == BLOCK_OPEN || kind == BLOCK_DONE, first = true;
    int start = x + (marked ? MARK : 0);
    unsigned style = 0;
    clean(flow->g, value, whole, sizeof(whole));
    const char *rest = whole;
    do {
        rest = take_line(flow->g, rest, WIDTH - 8 - start, line, sizeof(line), style);
        bool shown = flow_row(flow, step);
        int base = flow->y + step - 4;
        if (marked && first && shown) draw_mark(flow->g, x, base, kind);
        rich(flow->g, start, base, line, &style, kind == BLOCK_DONE ? STRIKE : 0, shown);
        flow->y += step;
        first = false;
    } while (*rest);
}

static void flow_heading(flow_t *flow, const char *name)
{
    flow_gap(flow, 9);
    u8g2_SetFont(flow->g, BODY_BOLD);
    if (flow_row(flow, STEP * 2 + 4)) {
        int width = text(flow->g, flow->left, flow->y + 13, WIDTH - flow->left - 8, name, 0), from = flow->left + width + 8;
        if (from < WIDTH - 8) u8g2_DrawHLine(flow->g, from, flow->y + 8, WIDTH - 8 - from);
    }
    flow->y += STEP + 4;
}

static void flow_line(flow_t *flow, const line_t *line)
{
    u8g2_SetFont(flow->g, BODY);
    flow_text(flow, flow->left, !line->task ? BLOCK_BULLET : line->done ? BLOCK_DONE : BLOCK_OPEN, line->text, STEP);
    flow->y += 3;
}

static int view_today(u8g2_t *g, const feed_t *feed, const forecast_t *forecast, int page, const struct tm *now, int today, bool offline)
{
    enum { LATE = 3, LATE_ROOM = 90 };
    char value[64];
    int late = 0, seen = 0, above = 0, planned = 0;
    flow_t flow = {.g = g, .left = SIDE + 14, .top = 10, .y = 10, .wanted = page};
    side(g, feed, forecast, now, today, offline);

    for (int i = 0; i < feed->line_count; i++) late += overdue(&feed->lines[i], today);
    if (late) {
        snprintf(value, sizeof(value), "%d overdue", late);
        flow_heading(&flow, value);
        for (int i = 0; i < feed->line_count; i++) {
            if (above == LATE || flow.y > LATE_ROOM) break;
            if (!overdue(&feed->lines[i], today)) continue;
            flow_line(&flow, &feed->lines[i]);
            above++;
        }
    }
    flow_heading(&flow, "Today");
    for (int done = 0; done < 2; done++) {
        for (int i = 0; i < feed->line_count; i++) {
            const line_t *line = &feed->lines[i];
            if (!line_on(line, today) || line->done != done) continue;
            flow_line(&flow, line);
            planned++;
        }
    }
    if (!planned) {
        u8g2_SetFont(g, BODY);
        flow_text(&flow, flow.left, BLOCK_TEXT, "Nothing planned", STEP);
    }
    for (int day = today + 1; day < today + 92; day++) {
        bool titled = false;
        for (int i = 0; i < feed->line_count; i++) {
            const line_t *line = &feed->lines[i];
            if (!line_starts(line, day) || line->done) continue;
            if (!titled) {
                struct tm at = date(day);
                snprintf(value, sizeof(value), "%s, %.3s %d", days[weekday(day)], months[at.tm_mon], at.tm_mday);
                flow_heading(&flow, day == today + 1 ? "Tomorrow" : value);
                titled = true;
            }
            flow_line(&flow, line);
        }
    }
    if (late > above) {
        flow_heading(&flow, "More overdue");
        for (int i = 0; i < feed->line_count; i++) {
            if (overdue(&feed->lines[i], today) && seen++ >= above) flow_line(&flow, &feed->lines[i]);
        }
    }
    return flow_end(&flow);
}

static int header(u8g2_t *g, const feed_t *feed, const struct tm *now, const char *title, bool offline)
{
    char value[16];
    clock_text(value, sizeof(value), feed, now);
    u8g2_SetFont(g, TITLE);
    ending(g, WIDTH - 8, 24, value);
    text(g, 8, 24, WIDTH - 150, title, 0);
    if (offline) {
        int width = u8g2_GetUTF8Width(g, value);
        u8g2_SetFont(g, SMALL);
        ending(g, WIDTH - 18 - width, 23, "Offline");
    }
    return 32;
}

static int view_doc(u8g2_t *g, const feed_t *feed, int page, const struct tm *now, bool offline)
{
    int top = header(g, feed, now, feed->title, offline) + 4;
    flow_t flow = {.g = g, .left = 8, .top = top, .y = top, .wanted = page};
    u8g2_DrawHLine(g, 8, top - 4, WIDTH - 16);
    for (int i = 0; i < feed->block_count; i++) {
        const block_t *block = &feed->blocks[i];
        int x = flow.left + block->depth * MARK;
        if (block->kind == BLOCK_RULE) {
            if (flow_row(&flow, 9)) u8g2_DrawHLine(g, x, flow.y + 4, WIDTH - 8 - x);
            flow.y += 9;
        } else if (block->kind == BLOCK_H1) {
            flow_gap(&flow, 6);
            flow_row(&flow, 26 + STEP);
            u8g2_SetFont(g, TITLE);
            flow_text(&flow, x, BLOCK_H1, block->text, 26);
        } else if (block->kind == BLOCK_H2) {
            flow_heading(&flow, block->text);
        } else {
            if (block->kind == BLOCK_H3) {
                flow_gap(&flow, 5);
                flow_row(&flow, STEP * 2);
            }
            u8g2_SetFont(g, block->kind == BLOCK_H3 ? BODY_BOLD : BODY);
            flow_text(&flow, x, block->kind, block->text, STEP);
            flow.y += 3;
        }
    }
    if (!feed->block_count) {
        u8g2_SetFont(g, BODY);
        flow_text(&flow, flow.left, BLOCK_TEXT, "This page has no text yet.", STEP);
    }
    return flow_end(&flow);
}

static void view_month(u8g2_t *g, const feed_t *feed, const struct tm *now, int today, bool offline)
{
    enum { CELL = WIDTH / 7, EDGE = (WIDTH - CELL * 7) / 2, ROW = 10 };
    char value[32];
    snprintf(value, sizeof(value), "%s %d", months[now->tm_mon], now->tm_year + 1900);
    int top = header(g, feed, now, value, offline) + 14;
    int first = today - now->tm_mday + 1, start = week_start(feed, first), weeks = 4;
    while (date(start + weeks * 7).tm_mon == now->tm_mon) weeks++;
    int height = (HEIGHT - 1 - top) / weeks, fits = (height - 15) / ROW;
    u8g2_SetFont(g, SMALL_BOLD);
    for (int i = 0; i < 7; i++) {
        snprintf(value, sizeof(value), "%.3s", days[weekday(start + i)]);
        u8g2_DrawUTF8(g, EDGE + i * CELL + 4, top - 4, value);
    }
    for (int i = 0; i < weeks * 7; i++) {
        int day = start + i, x = EDGE + i % 7 * CELL, y = top + i / 7 * height, count = 0, row = 0;
        struct tm at = date(day);
        u8g2_DrawHLine(g, x, y, CELL);
        if (i % 7) u8g2_DrawVLine(g, x, y, height);
        if (at.tm_mon != now->tm_mon) continue;
        u8g2_SetFont(g, SMALL_BOLD);
        snprintf(value, sizeof(value), "%d", at.tm_mday);
        if (day == today) {
            u8g2_DrawBox(g, x + 1, y + 1, CELL - 1, 12);
            u8g2_SetDrawColor(g, 0);
        }
        u8g2_DrawUTF8(g, x + 4, y + 11, value);
        for (int n = 0; n < feed->line_count; n++) count += line_on(&feed->lines[n], day);
        if (count > fits) {
            snprintf(value, sizeof(value), "+%d", count - fits);
            ending(g, x + CELL - 3, y + 11, value);
        }
        u8g2_SetDrawColor(g, 1);
        u8g2_SetFont(g, SMALL);
        for (int done = 0; done < 2; done++) {
            for (int n = 0; n < feed->line_count && row < fits; n++) {
                const line_t *line = &feed->lines[n];
                if (!line_on(line, day) || line->done != done) continue;
                int base = y + 22 + row++ * ROW;
                text(g, x + 4, base, CELL - 6, line->text, line->done ? STRIKE : 0);
            }
        }
    }
    u8g2_DrawHLine(g, EDGE, top + weeks * height, CELL * 7);
}

static void view_habits(u8g2_t *g, const feed_t *feed, const struct tm *now, int today, bool offline)
{
    enum { DAYS = 14, CELL = 16, LEFT = 136 };
    char value[32];
    int y = header(g, feed, now, "Habits", offline) + 16, start = today - DAYS + 1;
    for (int i = 0; i < DAYS; i++) {
        int x = LEFT + i * CELL;
        u8g2_SetFont(g, SMALL);
        centered(g, x, CELL, y, (char[]){days[weekday(start + i)][0], 0});
        u8g2_SetFont(g, start + i == today ? SMALL_BOLD : SMALL);
        snprintf(value, sizeof(value), "%d", date(start + i).tm_mday);
        centered(g, x, CELL, y + 12, value);
    }
    y += 20;
    for (int n = 0; n < feed->habit_count; n++, y += 19) {
        const habit_t *habit = &feed->habits[n];
        u8g2_SetFont(g, BODY);
        text(g, 8, y + 14, LEFT - 14, habit->name, 0);
        for (int i = 0; i < DAYS; i++) {
            int x = LEFT + i * CELL + CELL / 2, center = y + 9;
            if (habit_done(feed, habit, start + i)) u8g2_DrawDisc(g, x, center, 5, U8G2_DRAW_ALL);
            else if (start + i == today) u8g2_DrawCircle(g, x, center, 5, U8G2_DRAW_ALL);
            else u8g2_DrawBox(g, x, center, 2, 2);
        }
        int streak = habit_streak(feed, habit, today);
        u8g2_SetFont(g, BODY_BOLD);
        snprintf(value, sizeof(value), streak >= 60 ? "60+" : "%d", streak);
        if (streak > 1) ending(g, WIDTH - 8, y + 14, value);
    }
}

int ui_feed(u8g2_t *g, const feed_t *feed, const forecast_t *forecast, view_t view, int page, time_t now, bool offline)
{
    time_t local = feed_local(feed, now);
    int today = local / 86400;
    struct tm at = date(today);
    at.tm_hour = local % 86400 / 3600;
    at.tm_min = local % 3600 / 60;
    current_day = today;
    u8g2_ClearBuffer(g);
    if (view == VIEW_TODAY) return view_today(g, feed, forecast, page, &at, today, offline);
    if (view == VIEW_DOC) return view_doc(g, feed, page, &at, offline);
    (view == VIEW_MONTH ? view_month : view_habits)(g, feed, &at, today, offline);
    return 1;
}
