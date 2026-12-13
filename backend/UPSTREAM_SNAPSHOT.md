# Upstream LibreNMS Snapshot Attribution

- **Project**: LibreNMS (https://github.com/librenms/librenms)
- **License**: GPL-3.0-or-later (see `LICENSE.txt`)
- **Frozen Release Tag**: `26.9.1.1`
- **Upstream Commit SHA**: `45ca85523d174dbe34fa07785cc2a7593d46612b`

This directory serves as the frozen permanent backend engine for WISP NetGuard.
Custom company extensions are organized under `app/Modules/`, `app/Providers/WispServiceProvider.php`, and `routes/wisp_api.php`.
New hardware MIBs/OS YAML definitions may be selectively added under `includes/definitions/` and `mibs/` as needed.
