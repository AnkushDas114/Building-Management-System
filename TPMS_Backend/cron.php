<?php
/**
 * Optional: rent invoices, late fees, reminders and waiting emails also run while nobody uses the app.
 * Cron job every 5 minutes: php /path/to/TPMS_Backend/cron.php
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require __DIR__ . '/src/bootstrap.php';
try {
    App\Core\Config::assertReady();
    App\Core\Setup::run();
    echo json_encode(App\Services\Jobs::tick(200)), "\n";
} catch (App\Core\HttpError | PDOException $e) {
    fwrite(STDERR, $e->getMessage() . "\n");
    exit(1);
}
