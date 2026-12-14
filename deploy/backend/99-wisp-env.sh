#!/usr/bin/with-contenv bash
set -e

ENV_FILE="/opt/librenms/.env"
if [ -f "$ENV_FILE" ]; then
  upsert_env() {
    local key="$1"
    local val="$2"
    if [ -z "$val" ] && [ "$key" != "REDIS_PREFIX" ]; then
      return
    fi
    if grep -q "^${key}=" "$ENV_FILE"; then
      sed -i "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
    else
      echo "${key}=${val}" >> "$ENV_FILE"
    fi
  }

  upsert_env "REDIS_HOST" "${REDIS_HOST:-redis}"
  upsert_env "REDIS_PORT" "${REDIS_PORT:-6379}"
  upsert_env "REDIS_PREFIX" "${REDIS_PREFIX:-}"
  upsert_env "RADIUS_API_BASE_URL" "${RADIUS_API_BASE_URL:-}"
  upsert_env "RADIUS_API_TOKEN" "${RADIUS_API_TOKEN:-}"
  upsert_env "RADIUS_API_TIMEOUT" "${RADIUS_API_TIMEOUT:-5}"
  upsert_env "TELEGRAM_BOT_TOKEN" "${TELEGRAM_BOT_TOKEN:-}"
  upsert_env "TELEGRAM_CHAT_ID" "${TELEGRAM_CHAT_ID:-}"
  upsert_env "WHATSAPP_BRIDGE_URL" "${WHATSAPP_BRIDGE_URL:-}"
  upsert_env "WHATSAPP_BRIDGE_TOKEN" "${WHATSAPP_BRIDGE_TOKEN:-}"
fi

# Clear any upstream cached config generated earlier during container init so the
# updated REDIS_PREFIX= and WISP integration vars in .env take effect immediately.
rm -f /opt/librenms/bootstrap/cache/config.php

