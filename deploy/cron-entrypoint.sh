#!/bin/sh
# Same schedules as vercel.json (UTC), calling the site's cron endpoints with
# the CRON_SECRET bearer token. A sync sweep can take several minutes.
set -eu
call() {
  echo "curl -fsS -m 900 -H 'Authorization: Bearer ${CRON_SECRET:-}' 'http://web:3000$1' >/proc/1/fd/1 2>&1"
}
{
  echo "0 3 1 1,4,7,10 * $(call /api/cron/refresh-valuations)"
  echo "0 6 * * * $(call /api/cron/fetch-news)"
  echo "30 22 * * * $(call /api/cron/sync-football)"
  echo "30 10 * * * $(call '/api/cron/sync-football?run=morning')"
} > /etc/crontabs/root
exec crond -f -l 8
