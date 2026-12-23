<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Stripe;

use PrimeLogistics\Config;
use PrimeLogistics\Support\HttpClient;
use PrimeLogistics\Support\HttpClientRest;

/**
 * Appels à l'API Stripe sans Composer. La version d'API est figée ici : dans cette version,
 * l'abonnement d'une facture est dans `parent.subscription_details.subscription` et la fin
 * de période d'un abonnement est portée par chacune de ses lignes (`items.data[]`).
 * Aucune clé ni réponse n'est journalisée.
 */
final class StripeClient
{
    public const VERSION = '2026-12-16.endive';
    private const BASE = 'https://api.stripe.com';

    public function __construct(
        private readonly array $config,
        private readonly bool $production,
        private readonly HttpClientRest $http = new HttpClient()
    ) {
    }

    public static function depuisConfig(): self
    {
        return new self((array) Config::get('stripe', []), (string) Config::get('app.env', 'dev') === 'prod');
    }

    private function cle(): string
    {
        return trim((string) ($this->config['cle_secrete'] ?? ''));
    }

    public function modeTest(): bool
    {
        return str_contains($this->cle(), '_test_');
    }

    /** Raison pour laquelle Stripe ne peut pas être utilisé, ou null. */
    public function refus(): ?string
    {
        if ($this->cle() === '') {
            return 'Le paiement en ligne n’est pas encore configuré.';
        }
        // Clé réelle hors production, ou clé de test en production : refusées sauf réglage explicite.
        if ($this->modeTest() === $this->production && ($this->config['autoriser_hors_mode'] ?? false) !== true) {
            return 'La clé Stripe ne correspond pas à cet environnement.';
        }

        return null;
    }

    public function secretWebhook(): string
    {
        return trim((string) ($this->config['secret_webhook'] ?? ''));
    }

    public function tauxTvaId(): string
    {
        return trim((string) ($this->config['taux_tva_id'] ?? ''));
    }

    /** @return array<string, mixed> */
    public function get(string $chemin, array $parametres = []): array
    {
        return $this->appel('GET', $chemin . ($parametres !== [] ? '?' . http_build_query($parametres) : ''));
    }

    /** @return array<string, mixed> */
    public function post(string $chemin, array $parametres = [], ?string $idempotence = null): array
    {
        return $this->appel('POST', $chemin, http_build_query($parametres), $idempotence);
    }

    /** @return array<string, mixed> */
    public function supprimer(string $chemin): array
    {
        return $this->appel('DELETE', $chemin);
    }

    /** @return array<string, mixed> */
    private function appel(string $methode, string $chemin, ?string $corps = null, ?string $idempotence = null): array
    {
        $refus = $this->refus();
        if ($refus !== null) {
            throw new StripeErreur($refus);
        }
        $entetes = ['Authorization: Bearer ' . $this->cle(), 'Stripe-Version: ' . self::VERSION];
        if ($idempotence !== null) {
            $entetes[] = 'Idempotency-Key: ' . $idempotence;
        }
        try {
            $reponse = match ($methode) {
                'GET' => $this->http->get(self::BASE . $chemin, $entetes, 20),
                'DELETE' => $this->http->supprimer(self::BASE . $chemin, $entetes, 20),
                default => $this->http->post(self::BASE . $chemin, (string) $corps, $entetes, 20),
            };
        } catch (\RuntimeException) {
            throw new StripeErreur('Stripe ne répond pas. Réessayez dans un instant.');
        }
        $donnees = json_decode($reponse['body'], true);
        if ($reponse['status'] >= 300 || !is_array($donnees)) {
            error_log('Stripe ' . $methode . ' ' . strtok($chemin, '?') . ' : ' . $reponse['status'] . ' '
                . (string) ($donnees['error']['code'] ?? $donnees['error']['type'] ?? ''));
            throw new StripeErreur('Stripe a refusé la demande. Réessayez ou contactez-nous.');
        }

        return $donnees;
    }
}
