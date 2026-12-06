<?php
declare(strict_types=1);

namespace PrimeLogistics\Http;

/** Routeur minimal : une action JSON correspond à un gestionnaire enregistré. */
final class Router
{
    /** @var array<string, callable(Request): void> */
    private array $actions = [];

    /** @var array<string, list<string>> Méthodes HTTP acceptées par action (audit SEC-08). */
    private array $methods = [];

    public function __construct(private readonly Request $request)
    {
    }

    /**
     * Enregistre une action JSON sous son nom public. Par défaut POST seul :
     * le client (api.js) envoie toujours du JSON en POST.
     *
     * @param list<string> $methods
     */
    public function register(string $action, callable $handler, array $methods = ['POST']): void
    {
        $this->actions[$action] = $handler;
        $this->methods[$action] = array_map('strtoupper', $methods);
    }

    /** La méthode HTTP de la requête est-elle acceptée pour cette action ? */
    public function methodAllowed(string $action): bool
    {
        return in_array($this->request->method(), $this->methods[$action] ?? ['POST'], true);
    }

    /** Méthodes acceptées (en-tête Allow d'une réponse 405). */
    public function allowedMethods(string $action): array
    {
        return $this->methods[$action] ?? ['POST'];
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
        if (!$this->methodAllowed($action)) {
            header('Allow: ' . implode(', ', $this->allowedMethods($action)));
            Response::error('METHOD_NOT_ALLOWED', 'Méthode HTTP non autorisée.', 405);
        }

        ($this->actions[$action])($this->request);
    }
}
