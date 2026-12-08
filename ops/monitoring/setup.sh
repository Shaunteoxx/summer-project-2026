#!/usr/bin/env bash
# Recreates the API alerts (launch-readiness ticket 09) in project summerproject26:
#   1. an email channel for the support inbox,
#   2. an uptime check on /readyz every 5 minutes from 3 regions,
#   3. "API logged an error": a log-based alert, at most one email per 30 minutes,
#   4. "API /readyz is failing": >= 2 regions failing on 2 checks in a row.
# Everything stays inside the free allowances: each region sends 6 probes per
# 5-minute cycle (seen 2026-12-08), so 3 x 6 x 12 x 24 x 31 ~ 160,700 uptime
# executions a month against 1 million free, and as many /readyz requests
# (~8% of Cloud Run's 2 million free). Alerting is unbilled until at least
# 2027-09-01, then $0.35 a month per condition. Run once: it does not look for existing
# copies, so a second run makes duplicates.
set -euo pipefail

GCLOUD=${GCLOUD:-gcloud}
PROJECT=summerproject26
HOST=summer-project-2026-702808737257.asia-southeast1.run.app
DIR=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

CHANNEL=$("$GCLOUD" beta monitoring channels create --project="$PROJECT" \
  --channel-content-from-file="$DIR/support-email-channel.json" --format='value(name)')
echo "channel: $CHANNEL"

CHECK=$("$GCLOUD" monitoring uptime create "API /readyz" --project="$PROJECT" \
  --resource-type=uptime-url --resource-labels="host=$HOST,project_id=$PROJECT" \
  --protocol=https --path=/readyz --request-method=get --status-classes=2xx \
  --period=5 --timeout=30 --regions=asia-pacific,europe,usa-oregon \
  --format='value(name)')
CHECK_ID=${CHECK##*/}
echo "uptime check: $CHECK"

sed "s|__CHANNEL__|$CHANNEL|" "$DIR/api-error-log-alert.json" >"$TMP/errors.json"
sed -e "s|__CHANNEL__|$CHANNEL|" -e "s|__CHECK_ID__|$CHECK_ID|" \
  "$DIR/readyz-uptime-alert.json" >"$TMP/readyz.json"

"$GCLOUD" beta monitoring policies create --project="$PROJECT" \
  --policy-from-file="$TMP/errors.json" --format='value(name)'
"$GCLOUD" beta monitoring policies create --project="$PROJECT" \
  --policy-from-file="$TMP/readyz.json" --format='value(name)'
