<?php
declare(strict_types=1);

namespace PrimeLogistics\Http;

/** Routeur minimal : une action JSON correspond à un gestionnaire enregistré. */
final class Router
{
    /** @var array<string, callable(Request): void> */
    private array $actions = [];

    public function __construct(private readonly Request $request)
    {
    }

    /** Enregistre une action ; les phases suivantes ajoutent les leurs ici. */
    public function register(string $action, callable $handler): void
    {
        $this->actions[$action] = $handler;
    }

    public function has(string $action): bool
    {
        return isset($this->actions[$action]);
    }

    /** Exécute l'action demandée ou répond 400 sans trace technique. */
    public function dispatch(): void
    {
        $action = $this->request->query('action');

        if (!is_string($action) || !$this->has($action)) {
            Response::error('UNKNOWN_ACTION', 'Action inconnue.', 400);
        }

        ($this->actions[$action])($this->request);
    }
}
