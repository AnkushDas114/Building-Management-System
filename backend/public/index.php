<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use App\Core\{HttpError, Request, Router};

header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

$respond = function (int $status, mixed $data): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
};

try {
    $request = Request::capture();
    // Custom header cannot be sent cross-site without a CORS preflight, which we never allow.
    if ($request->method !== 'GET' && ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'fetch') {
        throw new HttpError(403, 'Request blocked.');
    }
    $router = new Router();
    require __DIR__ . '/../src/routes.php';
    $result = $router->dispatch($request);
    if ($result !== null) $respond($request->method === 'POST' ? 201 : 200, $result);
} catch (HttpError $e) {
    $respond($e->status, ['error' => $e->getMessage(), 'fields' => (object) $e->fields]);
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        $respond(409, ['error' => 'This conflicts with existing data: the value is already used, or the record is still in use.']);
    } else {
        error_log((string) $e);
        $respond(500, ['error' => 'Something went wrong on the server.']);
    }
} catch (Throwable $e) {
    error_log((string) $e);
    $respond(500, ['error' => 'Something went wrong on the server.']);
}
