<?php
declare(strict_types=1);
namespace App\Core;

use App\Services\Jobs;

/** Request lifecycle: check the configuration, set up the database, route, answer as JSON, then do waiting work. */
final class App
{
    public static function handle(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: no-store');
        $ready = false;
        // The website may live on a subdomain; the session cookie stays same-site. On Vercel there is no cross-origin request.
        header('Vary: Origin');
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if (Site::isOurs($origin)) {
            header("Access-Control-Allow-Origin: $origin");
            header('Access-Control-Allow-Credentials: true');
            header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE');
            header('Access-Control-Allow-Headers: Content-Type, X-Requested-With');
            header('Access-Control-Max-Age: 86400');
        }
        if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
            http_response_code(204);
            return;
        }
        try {
            Config::assertReady();
            if (PHP_SAPI !== 'cli-server' && Config::bool('force_https', true) && !self::isHttps()) {
                throw new HttpError(403, 'Please use https:// in the address.');
            }
            $request = Request::capture();
            // Custom header cannot be sent cross-site without a CORS preflight, which we allow only for our own website.
            if ($request->method !== 'GET' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'fetch') {
                throw new HttpError(403, 'Request blocked.');
            }
            try {
                Setup::run();
                $result = self::dispatch($request);
            } catch (\PDOException $e) {
                // A table or column was removed by hand: create it again.
                if (!Setup::isMissing($e) || !Setup::provision()) throw $e;
                Setup::run();
                // Only reading is repeated: a change could already be half done.
                if ($request->method !== 'GET') throw new HttpError(503, 'The database was repaired. Please try again.');
                $result = self::dispatch($request);
            }
            $ready = true;
            if ($result !== null) self::send($request->method === 'POST' ? 201 : 200, $result);
        } catch (HttpError $e) {
            self::send($e->status, ['error' => $e->getMessage(), 'fields' => (object) $e->fields]);
        } catch (\Throwable $e) {
            [$status, $message] = self::explain($e);
            self::send($status, ['error' => $message]);
        }
        if ($ready && Config::bool('background', true)) self::afterResponse();
    }

    private static function dispatch(Request $request): mixed
    {
        $router = new Router();
        require dirname(__DIR__) . '/routes.php';
        return $router->dispatch($request);
    }

    public static function isHttps(): bool
    {
        return !in_array(strtolower($_SERVER['HTTPS'] ?? ''), ['', 'off'], true)
            || ($_SERVER['SERVER_PORT'] ?? '') === '443'
            || strtolower($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    }

    private static function explain(\Throwable $e): array
    {
        if ($e instanceof \PDOException) {
            if ($e->getCode() === '23000') return [409, 'This conflicts with existing data: the value is already used, or the record is still in use.'];
            if (in_array((int) ($e->errorInfo[1] ?? $e->getCode()), [1044, 1045, 1049, 1698, 2002, 2003, 2005, 2006], true)) {
                error_log('BMS database: ' . $e->getMessage());   // no stack trace: it could contain the password
                return [503, 'The database is not reachable. Check the database host, name, user and password in config/config.php.'];
            }
        }
        error_log("BMS: $e");
        return [500, 'Something went wrong on the server.'];
    }

    private static function send(int $status, mixed $data): void
    {
        $json = (string) json_encode($data, JSON_UNESCAPED_UNICODE);
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Content-Length: ' . strlen($json));
        echo $json;
    }

    /** Emails and hourly jobs without a cron job. The visitor already has the answer. */
    private static function afterResponse(): void
    {
        ignore_user_abort(true);
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
        elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
        else {
            while (ob_get_level() > 0) ob_end_flush();
            flush();
        }
        try {
            Jobs::tick(10);
        } catch (\Throwable $e) {
            error_log("BMS background work: $e");
        }
    }
}
