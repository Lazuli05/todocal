#include "panel.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_attr.h"
#include "esp_lcd_panel_io.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "ui.h"

#define PIN_SCLK 11
#define PIN_MOSI 12
#define PIN_DC 5
#define PIN_CS 40
#define PIN_RESET 41
#define BLOCKS (HEIGHT / 4)

static esp_lcd_panel_io_handle_t io;
static DMA_ATTR uint8_t frame[WIDTH / 2 * BLOCKS];

static void send(uint8_t command, const uint8_t *data, size_t length)
{
    ESP_ERROR_CHECK(esp_lcd_panel_io_tx_param(io, command, length ? data : NULL, length));
}

#define SEND(command, ...) send(command, (const uint8_t[]){__VA_ARGS__}, sizeof((const uint8_t[]){__VA_ARGS__}))

static void window(void)
{
    SEND(0x2A, 0x12, 0x2A);
    SEND(0x2B, 0x00, 0xC7);
}

static void reset(int level, int ms)
{
    gpio_set_level(PIN_RESET, level);
    vTaskDelay(pdMS_TO_TICKS(ms));
}

void panel_init(void)
{
    const spi_bus_config_t bus = {
        .mosi_io_num = PIN_MOSI,
        .sclk_io_num = PIN_SCLK,
        .miso_io_num = -1,
        .quadwp_io_num = -1,
        .quadhd_io_num = -1,
        .max_transfer_sz = sizeof(frame),
    };
    ESP_ERROR_CHECK(spi_bus_initialize(SPI3_HOST, &bus, SPI_DMA_CH_AUTO));
    const esp_lcd_panel_io_spi_config_t config = {
        .cs_gpio_num = PIN_CS,
        .dc_gpio_num = PIN_DC,
        .pclk_hz = 10 * 1000 * 1000,
        .trans_queue_depth = 2,
        .lcd_cmd_bits = 8,
        .lcd_param_bits = 8,
    };
    ESP_ERROR_CHECK(esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)SPI3_HOST, &config, &io));
    const gpio_config_t pin = {.pin_bit_mask = 1ULL << PIN_RESET, .mode = GPIO_MODE_OUTPUT};
    ESP_ERROR_CHECK(gpio_config(&pin));
    reset(1, 50);
    reset(0, 20);
    reset(1, 50);

    SEND(0xD6, 0x17, 0x02);
    SEND(0xD1, 0x01);
    SEND(0xC0, 0x11, 0x04);
    SEND(0xC1, 0x69, 0x69, 0x69, 0x69);
    SEND(0xC2, 0x19, 0x19, 0x19, 0x19);
    SEND(0xC4, 0x4B, 0x4B, 0x4B, 0x4B);
    SEND(0xC5, 0x19, 0x19, 0x19, 0x19);
    SEND(0xD8, 0x80, 0xE9);
    SEND(0xB2, 0x02);
    SEND(0xB3, 0xE5, 0xF6, 0x05, 0x46, 0x77, 0x77, 0x77, 0x77, 0x76, 0x45);
    SEND(0xB4, 0x05, 0x46, 0x77, 0x77, 0x77, 0x77, 0x76, 0x45);
    SEND(0x62, 0x32, 0x03, 0x1F);
    SEND(0xB7, 0x13);
    SEND(0xB0, 0x64);
    send(0x11, NULL, 0);
    vTaskDelay(pdMS_TO_TICKS(200));
    SEND(0xC9, 0x00);
    SEND(0x36, 0x48);
    SEND(0x3A, 0x11);
    SEND(0xB9, 0x20);
    SEND(0xB8, 0x29);
    send(0x21, NULL, 0);
    window();
    SEND(0x35, 0x00);
    SEND(0xD0, 0xFF);
    send(0x38, NULL, 0);
    send(0x29, NULL, 0);
}

void panel_show(u8g2_t *g)
{
    const uint8_t *ink = u8g2_GetBufferPtr(g);
    window();
    for (int x = 0; x < WIDTH; x += 2) {
        for (int block = 0; block < BLOCKS; block++) {
            uint8_t dots = 0;
            for (int i = 0; i < 4; i++) {
                int y = HEIGHT - 1 - block * 4 - i;
                const uint8_t *cell = ink + y / 8 * WIDTH + x;
                dots = dots << 2 | (cell[0] >> y % 8 & 1) << 1 | (cell[1] >> y % 8 & 1);
            }
            frame[x / 2 * BLOCKS + block] = ~dots;
        }
    }
    ESP_ERROR_CHECK(esp_lcd_panel_io_tx_color(io, 0x2C, frame, sizeof(frame)));
}
