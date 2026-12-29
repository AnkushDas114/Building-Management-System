#!/bin/sh
# Runs inside the backend container against a throw-away database (bms_test). The demo data is not touched.
set -e
cd /var/www/app
export DB_NAME=bms_test UPLOAD_DIR=/tmp/test-uploads SMTP_PORT=1 SEED_DEMO=false DEMO_PASSWORD=Test-Passw0rd-123 APP_URL=http://127.0.0.1:8099
rm -rf "$UPLOAD_DIR" && mkdir -p "$UPLOAD_DIR"
php /var/www/tests/reset.php
php src/bin/migrate.php >/dev/null
php src/bin/seed.php >/dev/null
php -S 127.0.0.1:8099 index.php >/tmp/test-server.log 2>&1 &
SERVER=$!
sleep 1
set +e
php /var/www/tests/test.php
CODE=$?
kill $SERVER
[ $CODE -ne 0 ] && grep -v -E "Accepted|Closing" /tmp/test-server.log | tail -20
exit $CODE
