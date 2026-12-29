#!/bin/sh
set -e
if [ "$1" = "apache2-foreground" ]; then
  php /var/www/app/src/bin/migrate.php
  php /var/www/app/src/bin/seed.php
fi
exec docker-php-entrypoint "$@"
