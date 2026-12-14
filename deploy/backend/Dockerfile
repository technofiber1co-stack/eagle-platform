# Extended LibreNMS 26.9.1.1 Image (multi-arch: linux/amd64 & linux/arm64)
FROM librenms/librenms:26.9.1.1

# Overlay customized VortexOps WISP modules, providers, routes, tests, and fast poller
COPY --chown=librenms:librenms backend/app/Modules/ /opt/librenms/app/Modules/
COPY --chown=librenms:librenms backend/app/Providers/WispServiceProvider.php /opt/librenms/app/Providers/WispServiceProvider.php
COPY --chown=librenms:librenms backend/bootstrap/providers.php /opt/librenms/bootstrap/providers.php
COPY --chown=librenms:librenms backend/routes/wisp_api.php /opt/librenms/routes/wisp_api.php
COPY --chown=librenms:librenms backend/scripts/wisp_fast_poller.py /opt/librenms/scripts/wisp_fast_poller.py
COPY --chown=librenms:librenms backend/tests/Feature/Wisp/ /opt/librenms/tests/Feature/Wisp/
COPY deploy/backend/99-wisp-env.sh /etc/cont-init.d/99-wisp-env.sh
RUN chmod +x /etc/cont-init.d/99-wisp-env.sh

WORKDIR /opt/librenms

# Clear pre-baked upstream route/config caches so WispServiceProvider routes & commands load cleanly
RUN rm -f /opt/librenms/bootstrap/cache/routes-v7.php /opt/librenms/bootstrap/cache/config.php /opt/librenms/bootstrap/cache/events.php \
 && composer dump-autoload --optimize --no-scripts --no-interaction || true
