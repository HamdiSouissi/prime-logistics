<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use RuntimeException;

/** Compteur mensuel des requêtes TomTom, avec sécurité à 90 % et économie à 70 %. */
final class TrafficQuota
{
    private const THRESHOLD = 0.9;
    private const ECONOMY_THRESHOLD = 0.7;
    private const ECONOMY_MAX_STOPS = 20;

    public function __construct(
        private readonly string $directory,
        private readonly string $timezone = 'Europe/Paris',
        private readonly ?\Closure $surConsommation = null
    ) {
    }

    /**
     * Vrai tant que la consommation possible reste sous le seuil de sécurité.
     * Le quota est toujours lu dans la configuration, jamais codé en dur ici.
     */
    public function allows(int $monthlyQuota, int $requests = 1): bool
    {
        if ($monthlyQuota <= 0 || $requests < 0) {
            return false;
        }

        $limit = (int) floor($monthlyQuota * self::THRESHOLD);

        return $this->used() + $requests <= $limit;
    }

    /**
     * Vrai quand le trafic en direct peut être utilisé pour toute la prévision.
     * Au-delà de 20 arrêts ou de 70 % du quota, on économise : OSRM d'abord,
     * TomTom seulement sur l'ordre retenu.
     */
    public function shouldUseLive(int $monthlyQuota, int $stopCount): bool
    {
        if ($monthlyQuota <= 0 || $stopCount > self::ECONOMY_MAX_STOPS) {
            return false;
        }

        return $this->used() <= (int) floor($monthlyQuota * self::ECONOMY_THRESHOLD);
    }

    /** Enregistre les requêtes réellement effectuées. */
    public function consume(int $requests = 1): void
    {
        if ($requests < 0) {
            throw new RuntimeException('Compteur de trafic invalide.');
        }
        if ($requests === 0) {
            return;
        }
        if ($this->surConsommation !== null) {
            ($this->surConsommation)($requests); // V1.7 : compteur par entreprise.
        }

        $file = $this->file();
        $handle = $this->open($file);
        try {
            flock($handle, LOCK_EX);
            $state = $this->read($handle);
            $state['used'] += $requests;
            rewind($handle);
            ftruncate($handle, 0);
            fwrite($handle, (string) json_encode($state, JSON_THROW_ON_ERROR));
            fflush($handle);
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    /** Nombre de requêtes du mois courant. */
    public function used(): int
    {
        $handle = $this->open($this->file());
        try {
            flock($handle, LOCK_SH);

            return (int) ($this->read($handle)['used'] ?? 0);
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    /** @return array{month: string, used: int} */
    private function read($handle): array
    {
        $raw = stream_get_contents($handle);
        $month = $this->month();
        if ($raw === false || $raw === '') {
            return ['month' => $month, 'used' => 0];
        }
        $state = json_decode($raw, true);
        if (!is_array($state) || ($state['month'] ?? null) !== $month) {
            return ['month' => $month, 'used' => 0];
        }

        return ['month' => $month, 'used' => max(0, (int) ($state['used'] ?? 0))];
    }

    /** @return resource */
    private function open(string $file)
    {
        if (!is_dir($this->directory)
            && !mkdir($this->directory, 0775, true)
            && !is_dir($this->directory)
        ) {
            throw new RuntimeException('Impossible de créer le compteur de trafic.');
        }
        $handle = fopen($file, 'c+');
        if ($handle === false) {
            throw new RuntimeException('Compteur de trafic indisponible.');
        }

        return $handle;
    }

    private function file(): string
    {
        return $this->directory . DIRECTORY_SEPARATOR . 'quota-' . $this->month() . '.json';
    }

    private function month(): string
    {
        return (new \DateTimeImmutable('now', new \DateTimeZone($this->timezone)))->format('Y-m');
    }
}
