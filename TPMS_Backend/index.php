<?php
/**
 * BMS REST API entry point. Upload this whole folder; every request is routed here (see .htaccess).
 * Local: php -S localhost:8081 index.php
 */
declare(strict_types=1);

// Kept readable for old PHP versions, so that the message below can be shown at all.
$missing = PHP_VERSION_ID < 80100 ? ['PHP 8.1 or newer (this is ' . PHP_VERSION . ')'] : [];
foreach (['pdo_mysql', 'mbstring', 'fileinfo'] as $extension) {
    if (!extension_loaded($extension)) {
        $missing[] = "the PHP extension $extension";
    }
}
if ($missing) {
    http_response_code(503);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'The server needs ' . implode(' and ', $missing) . '. Change this in the hosting control panel.']);
    exit;
}

require __DIR__ . '/src/bootstrap.php';
App\Core\App::handle();
