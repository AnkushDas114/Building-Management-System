<?php
declare(strict_types=1);

/**
 * Settings come from environment variables (Docker). On ordinary hosting, copy config.example.php
 * to config.local.php and fill it in; a real environment variable still wins over the file.
 */
$defaults = ['UPLOAD_DIR' => dirname(__DIR__) . '/uploads', 'TZ' => 'Asia/Kolkata'];
$local = is_file(__DIR__ . '/config.local.php') ? require __DIR__ . '/config.local.php' : [];
foreach ($local + $defaults as $name => $value) {
    if (getenv($name) === false) putenv("$name=$value");
}
if ($local) ini_set('error_log', dirname(__DIR__) . '/storage/logs/php.log');
date_default_timezone_set(getenv('TZ'));
