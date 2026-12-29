<?php
declare(strict_types=1);
namespace App\Core;

final class Request
{
    public ?array $user = null;
    public int $id = 0;

    public function __construct(
        public string $method,
        public string $path,
        public array $query,
        public array $body,
        public array $files,
    ) {}

    public static function capture(): self
    {
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        $path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        // /TPMS_Backend/api/health, /TPMS_Backend/index.php/api/health and /api/health are the same.
        $folder = PHP_SAPI === 'cli-server' ? '' : rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
        if ($folder !== '' && str_starts_with($path, "$folder/")) $path = substr($path, strlen($folder));
        $path = rtrim(preg_replace('#^/index\.php(?=/|$)#', '', $path), '/') ?: '/';
        $body = $_POST;
        if (str_starts_with($_SERVER['CONTENT_TYPE'] ?? '', 'application/json')) {
            $body = json_decode(file_get_contents('php://input') ?: '[]', true);
            if (!is_array($body)) throw new HttpError(400, 'Invalid request body.');
        }
        return new self($method, $path, $_GET, $body, $_FILES);
    }

    public function validate(array $rules, bool $partial = false): array { return Validator::check($this->body, $rules, $partial); }
    public function int(string $key): int { return (int) (is_scalar($this->query[$key] ?? null) ? $this->query[$key] : 0); }
    public function str(string $key): string { return is_string($this->query[$key] ?? null) ? trim($this->query[$key]) : ''; }
}
