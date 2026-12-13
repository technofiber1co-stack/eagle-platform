# Extended LibreNMS 26.9.1.1 Image (multi-arch: linux/amd64 & linux/arm64)
FROM librenms/librenms:26.9.1

# Overlay customized backend code (WISP modules, routes, migrations, providers)
COPY --chown=librenms:librenms backend/ /opt/librenms/

WORKDIR /opt/librenms

# Regenerate optimized Laravel autoloader for WispServiceProvider and App\Modules\*
RUN composer dump-autoload --optimize --no-interaction || true
