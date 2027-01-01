idf_component_register(
    SRCS main.c panel.c ui.c feed.c net.c portal.c
    PRIV_REQUIRES u8g2 esp_driver_gpio esp_driver_spi esp_lcd esp_wifi esp_netif esp_event nvs_flash esp_http_client esp_http_server mbedtls esp_timer
    EMBED_TXTFILES portal.html)
