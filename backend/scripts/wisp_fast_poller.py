#!/usr/bin/env python3
"""
WISP NetGuard Fast Live Poller (5-10s interval)
Polls critical-tier devices (Core Routers, Tower Switches, Main Backhauls)
concurrently via fping, caches live RTT/Loss/Status in Redis, and preserves
`last_reachable_at` in MariaDB only on healthy reaches or state transitions.
"""

import asyncio
import json
import os
import re
import signal
import sys
import time
from datetime import datetime, timezone

import pymysql
import redis

REDIS_HOST = os.getenv("REDIS_HOST", "redis")
REDIS_PORT = int(os.getenv("REDIS_PORT", "6379"))
DB_HOST = os.getenv("DB_HOST", "db")
DB_PORT = int(os.getenv("DB_PORT", "3306"))
DB_NAME = os.getenv("DB_DATABASE", "librenms")
DB_USER = os.getenv("DB_USERNAME", "librenms")
DB_PASS = os.getenv("DB_PASSWORD", "")

POLL_INTERVAL = max(3, int(os.getenv("FAST_POLL_INTERVAL_SECONDS", "5")))
PING_COUNT = int(os.getenv("FAST_POLL_PING_COUNT", "3"))
TARGETS_KEY = "wisp:fast_poll:targets"
LIVE_KEY_PREFIX = "wisp:live:device:"
STREAM_CHANNEL = "wisp.live.events"

FPING_LINE_RE = re.compile(
    r"^(?P<host>\S+)\s*:\s*(?P<times>.*)$"
)

running = True


def handle_signal(signum, frame):
    global running
    running = False


signal.signal(signal.SIGTERM, handle_signal)
signal.signal(signal.SIGINT, handle_signal)


def get_redis_client() -> redis.Redis:
    return redis.Redis(host=REDIS_HOST, port=REDIS_PORT, decode_responses=True)


def fetch_targets_from_db() -> list[dict]:
    if not DB_PASS:
        return []
    conn = pymysql.connect(
        host=DB_HOST,
        port=DB_PORT,
        user=DB_USER,
        password=DB_PASS,
        database=DB_NAME,
        connect_timeout=5,
    )
    try:
        with conn.cursor(pymysql.cursors.DictCursor) as cur:
            cur.execute(
                """
                SELECT d.device_id, d.hostname, INET6_NTOA(d.ip) AS ip_str, d.os, m.device_role
                FROM devices d
                INNER JOIN wisp_device_meta m ON m.device_id = d.device_id
                WHERE d.disabled = 0 AND m.critical_tier = 1
                """
            )
            rows = cur.fetchall()
            targets = []
            for r in rows:
                host = (r.get("ip_str") or r.get("hostname") or "").strip()
                if not host:
                    continue
                targets.append(
                    {
                        "device_id": int(r["device_id"]),
                        "host": host,
                        "hostname": r["hostname"],
                        "os": r.get("os") or "",
                        "role": r.get("device_role") or "other",
                    }
                )
            return targets
    finally:
        conn.close()


def persist_reachable_timestamps(online_device_ids: list[int], now_sql: str) -> None:
    """Update last_reachable_at ONLY for devices that responded cleanly."""
    if not online_device_ids or not DB_PASS:
        return
    try:
        conn = pymysql.connect(
            host=DB_HOST,
            port=DB_PORT,
            user=DB_USER,
            password=DB_PASS,
            database=DB_NAME,
            connect_timeout=5,
            autocommit=True,
        )
        try:
            with conn.cursor() as cur:
                placeholders = ",".join(["%s"] * len(online_device_ids))
                cur.execute(
                    f"UPDATE wisp_device_meta SET last_reachable_at = %s WHERE device_id IN ({placeholders})",
                    [now_sql, *online_device_ids],
                )
        finally:
            conn.close()
    except Exception as exc:
        print(f"[fast-poller] DB update warning: {exc}", file=sys.stderr)


async def run_fping(hosts: list[str]) -> dict[str, dict]:
    if not hosts:
        return {}

    cmd = [
        "fping",
        "-C",
        str(PING_COUNT),
        "-q",
        "-t",
        "800",
        "-p",
        "100",
        *hosts,
    ]
    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await proc.communicate()
    output = (stdout.decode(errors="ignore") + "\n" + stderr.decode(errors="ignore")).splitlines()

    results: dict[str, dict] = {}
    for line in output:
        match = FPING_LINE_RE.match(line.strip())
        if not match:
            continue
        host = match.group("host")
        raw_vals = match.group("times").split()
        rtts = []
        losses = 0
        for token in raw_vals:
            if token == "-":
                losses += 1
            else:
                try:
                    rtts.append(float(token))
                except ValueError:
                    pass
        total = len(rtts) + losses
        loss_pct = (losses / total * 100.0) if total > 0 else 100.0
        avg_rtt = round(sum(rtts) / len(rtts), 2) if rtts else None
        results[host] = {
            "status": "online" if len(rtts) > 0 else "offline",
            "rtt_ms": avg_rtt,
            "loss_pct": round(loss_pct, 1),
        }

    return results


async def poll_loop() -> None:
    r = get_redis_client()
    last_db_sync = 0.0
    last_reachable_flush = 0.0
    pending_online_ids: set[int] = set()

    print(f"[fast-poller] Started (interval={POLL_INTERVAL}s, pings={PING_COUNT})")

    while running:
        cycle_start = time.monotonic()
        try:
            targets_json = r.get(TARGETS_KEY)
            targets = json.loads(targets_json) if targets_json else []

            if (time.monotonic() - last_db_sync) >= 60 or not targets:
                db_targets = await asyncio.to_thread(fetch_targets_from_db)
                if db_targets:
                    targets = db_targets
                    r.set(TARGETS_KEY, json.dumps(targets))
                last_db_sync = time.monotonic()

            if targets:
                hosts = list({t["host"] for t in targets})
                probe_map = await run_fping(hosts)
                now_iso = datetime.now(timezone.utc).isoformat()
                now_sql = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

                pipe = r.pipeline()
                events = []
                for t in targets:
                    dev_id = t["device_id"]
                    res = probe_map.get(
                        t["host"],
                        {"status": "offline", "rtt_ms": None, "loss_pct": 100.0},
                    )
                    payload = {
                        "device_id": dev_id,
                        "status": res["status"],
                        "rtt_ms": res["rtt_ms"],
                        "loss_pct": res["loss_pct"],
                        "checked_at": now_iso,
                    }
                    pipe.set(f"{LIVE_KEY_PREFIX}{dev_id}", json.dumps(payload), ex=45)
                    events.append(payload)
                    if res["status"] == "online":
                        pending_online_ids.add(dev_id)

                pipe.publish(STREAM_CHANNEL, json.dumps({"devices": events, "ts": now_iso}))
                pipe.execute()

                # Batch DB last_reachable_at updates every 15s to minimize DB write load
                if pending_online_ids and (time.monotonic() - last_reachable_flush) >= 15:
                    ids_to_flush = list(pending_online_ids)
                    pending_online_ids.clear()
                    await asyncio.to_thread(persist_reachable_timestamps, ids_to_flush, now_sql)
                    last_reachable_flush = time.monotonic()

        except Exception as exc:
            print(f"[fast-poller] Cycle error: {exc}", file=sys.stderr)

        elapsed = time.monotonic() - cycle_start
        await asyncio.sleep(max(1.0, POLL_INTERVAL - elapsed))


if __name__ == "__main__":
    asyncio.run(poll_loop())
