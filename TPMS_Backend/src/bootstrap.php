<?php
declare(strict_types=1);

spl_autoload_register(function (string $class): void {
    $file = __DIR__ . '/' . str_replace(['App\\', '\\'], ['', '/'], $class) . '.php';
    if (str_starts_with($class, 'App\\') && is_file($file)) {
        require $file;
    }
});
error_reporting(E_ALL);
ini_set('display_errors', PHP_SAPI === 'cli' ? '1' : '0');
date_default_timezone_set((string) App\Core\Config::get('timezone', 'Asia/Kolkata'));

// FTP programs often skip empty folders.
foreach ([App\Core\Config::uploadDir(), dirname(__DIR__) . '/storage/logs'] as $dir) {
    if (!is_dir($dir)) @mkdir($dir, 0750, true);
}
if (PHP_SAPI !== 'cli') {
    ini_set('log_errors', '1');
    $log = (string) App\Core\Config::get('log_file', dirname(__DIR__) . '/storage/logs/php.log');
    if ($log !== '') ini_set('error_log', $log);   // empty = log of the web server
}
