<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

use RuntimeException;

/** Espacement global entre deux appels sortants, partagé par tous les visiteurs. */
final class GlobalThrottle
{
    public function __construct(private readonly string $directory)
    {
    }

    /** Attend le cas échéant, puis enregistre l'instant de l'appel sous verrou exclusif. */
    public function wait(string $name, float $minIntervalSeconds): void
    {
        if (preg_match('/^[a-z0-9_-]+$/', $name) !== 1 || $minIntervalSeconds < 0) {
            throw new RuntimeException('Paramètre de limitation invalide.');
        }

        if (!is_dir($this->directory)
            && !mkdir($this->directory, 0775, true)
            && !is_dir($this->directory)
        ) {
            throw new RuntimeException('Impossible de créer le répertoire de limitation.');
        }

        $file = $this->directory . DIRECTORY_SEPARATOR . $name . '.json';
        $handle = fopen($file, 'c+');
        if ($handle === false) {
            throw new RuntimeException('Impossible d’ouvrir le verrou global.');
        }

        try {
            if (!flock($handle, LOCK_EX)) {
                throw new RuntimeException('Impossible de verrouiller le compteur global.');
            }

            $raw = stream_get_contents($handle);
            $last = is_string($raw) ? json_decode($raw, true) : null;
            $lastTimestamp = is_numeric($last) ? (float) $last : 0.0;
            $remaining = $lastTimestamp + $minIntervalSeconds - microtime(true);

            // Le verrou reste tenu pendant l'attente : les appels concurrents sont sérialisés.
            if ($remaining > 0) {
                usleep((int) ceil($remaining * 1_000_000));
            }

            rewind($handle);
            ftruncate($handle, 0);
            fwrite($handle, json_encode(microtime(true)));
            fflush($handle);
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }
}
