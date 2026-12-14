#!/bin/bash
set -e

set -a
source /opt/amira/standalone/.env
if [ -f /opt/amira-whatsapp/state/service.env ]; then
  . /opt/amira-whatsapp/state/service.env
fi
export AMIRA_WA_LIVE_ENABLED=1
set +a

export PORT=3001

cd /opt/amira/standalone
exec /opt/amira/standalone/node_modules/.bin/tsx src/server.ts
