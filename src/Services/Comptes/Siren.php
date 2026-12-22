<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Comptes;

use PrimeLogistics\Support\FileCache;
use PrimeLogistics\Support\HttpClient;

/** SIREN : contrôle de clé (Luhn) et recherche publique, jamais bloquante. */
final class Siren
{
    private const URL = 'https://recherche-entreprises.api.gouv.fr/search?q=';

    public static function normaliser(string $valeur): string
    {
        return (string) preg_replace('/\s+/', '', $valeur);
    }

    public static function valide(string $siren): bool
    {
        if (preg_match('/^\d{9}$/', $siren) !== 1) {
            return false;
        }
        $somme = 0;
        foreach (str_split(strrev($siren)) as $rang => $chiffre) {
            $n = (int) $chiffre * ($rang % 2 === 1 ? 2 : 1);
            $somme += $n > 9 ? $n - 9 : $n;
        }

        return $somme % 10 === 0;
    }

    /** Nom et adresse du siège, ou null (saisie à la main). Délai 4 s, cache 24 h. */
    public static function chercher(string $siren): ?array
    {
        $cache = new FileCache(dirname(__DIR__, 3) . '/storage/cache/siren');
        $enCache = $cache->get($siren);
        if (is_array($enCache)) {
            return $enCache;
        }
        try {
            $reponse = (new HttpClient())->get(self::URL . $siren, ['Accept: application/json'], 4);
        } catch (\Throwable) {
            return null;
        }
        $donnees = $reponse['status'] === 200 ? json_decode($reponse['body'], true) : null;
        foreach (is_array($donnees['results'] ?? null) ? $donnees['results'] : [] as $resultat) {
            if (($resultat['siren'] ?? null) !== $siren) {
                continue;
            }
            $fiche = [
                'nom' => mb_substr(trim((string) ($resultat['nom_raison_sociale'] ?? $resultat['nom_complet'] ?? '')), 0, 120),
                'adresse' => mb_substr(trim((string) ($resultat['siege']['adresse'] ?? '')), 0, 200),
            ];
            $cache->set($siren, $fiche, 86400);

            return $fiche;
        }

        return null;
    }
}
