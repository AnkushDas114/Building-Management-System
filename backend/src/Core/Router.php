<?php
declare(strict_types=1);
namespace App\Core;

final class Router
{
    private array $routes = [];

    /** $roles: null = public, '*' = any signed-in user, or a list of roles. super_admin is always allowed. */
    public function add(string $method, string $path, callable $handler, array|string|null $roles = '*'): void
    {
        $regex = '#^' . preg_replace('#\{(\w+)\}#', '(?P<$1>\d+)', $path) . '$#';
        $this->routes[] = [$method, $regex, $handler, $roles];
    }

    public function dispatch(Request $request): mixed
    {
        foreach ($this->routes as [$method, $regex, $handler, $roles]) {
            if ($method !== $request->method || !preg_match($regex, $request->path, $m)) continue;
            if ($roles !== null) {
                $request->user = Auth::user() ?? throw new HttpError(401, 'Please sign in.');
                $role = $request->user['role'];
                if ($roles !== '*' && $role !== 'super_admin' && !in_array($role, $roles, true)) {
                    throw HttpError::forbidden();
                }
            }
            $request->id = isset($m['id']) ? (int) $m['id'] : 0;
            return $handler($request);
        }
        throw HttpError::notFound('Endpoint');
    }
}
