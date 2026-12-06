<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

/** Cache fichier simple : clé hachée, valeur JSON, expiration en secondes. */
final class FileCache
{
    public function __construct(private readonly string $directory)
    {
    }

    /** Retourne la valeur tant qu'elle n'a pas expiré, sinon null. */
    public function get(string $key): mixed
    {
        $file = $this->filePath($key);
        if (!is_file($file)) {
            return null;
        }

        $raw = file_get_contents($file);
        if ($raw === false) {
            return null;
        }

        $entry = json_decode($raw, true);
        if (!is_array($entry) || !isset($entry['expires_at'], $entry['value'])) {
            return null;
        }

        if ((int) $entry['expires_at'] <= time()) {
            unlink($file);
            return null;
        }

        return $entry['value'];
    }

    /** Écrit une valeur avec une durée de vie relative. */
    public function set(string $key, mixed $value, int $ttlSeconds): void
    {
        if (!is_dir($this->directory)
            && !mkdir($this->directory, 0775, true)
            && !is_dir($this->directory)
        ) {
            return;
        }

        $entry = json_encode([
            'expires_at' => time() + max(0, $ttlSeconds),
            'value'      => $value,
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $file = $this->filePath($key);
        $temporary = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
        file_put_contents($temporary, $entry, LOCK_EX);
        rename($temporary, $file);
    }

    /**
     * Audit PERF-04 : supprime les entrées expirées et les fichiers temporaires
     * orphelins d'un dossier de cache (appelé par scripts/purge.php).
     * Renvoie le nombre de fichiers supprimés.
     */
    public static function purgerExpires(string $directory): int
    {
        if (!is_dir($directory)) {
            return 0;
        }
        $supprimes = 0;
        $maintenant = time();
        foreach (new \DirectoryIterator($directory) as $fichier) {
            if (!$fichier->isFile()) {
                continue;
            }
            $chemin = $fichier->getPathname();
            $nom = $fichier->getFilename();
            if (str_ends_with($nom, '.tmp')) {
                if ($fichier->getMTime() < $maintenant - 3600 && @unlink($chemin)) {
                    $supprimes++;
                }
                continue;
            }
            if (!str_ends_with($nom, '.json')) {
                continue;
            }
            $entree = json_decode((string) @file_get_contents($chemin), true);
            $expire = is_array($entree) && isset($entree['expires_at']) ? (int) $entree['expires_at'] : 0;
            if ($expire <= $maintenant && @unlink($chemin)) {
                $supprimes++;
            }
        }

        return $supprimes;
    }

    /** Supprime les fichiers d'un dossier plus anciens que $ageSecondes (filtre d'extension). */
    public static function purgerAnciens(string $directory, int $ageSecondes, string $extension): int
    {
        if (!is_dir($directory)) {
            return 0;
        }
        $supprimes = 0;
        $limite = time() - $ageSecondes;
        foreach (new \DirectoryIterator($directory) as $fichier) {
            if ($fichier->isFile() && str_ends_with($fichier->getFilename(), $extension)
                && $fichier->getMTime() < $limite && @unlink($fichier->getPathname())
            ) {
                $supprimes++;
            }
        }

        return $supprimes;
    }

    private function filePath(string $key): string
    {
        return $this->directory . DIRECTORY_SEPARATOR . hash('sha256', $key) . '.json';
    }
}
