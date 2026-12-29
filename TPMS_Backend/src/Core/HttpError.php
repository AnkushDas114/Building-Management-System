<?php
declare(strict_types=1);
namespace App\Core;

final class HttpError extends \RuntimeException
{
    public function __construct(public int $status, string $message, public array $fields = [])
    {
        parent::__construct($message);
    }

    public static function notFound(string $what = 'Record'): self { return new self(404, "$what not found."); }
    public static function forbidden(): self { return new self(403, 'You do not have permission to do this.'); }
    public static function invalid(string $message, array $fields = []): self { return new self(422, $message, $fields); }
}
