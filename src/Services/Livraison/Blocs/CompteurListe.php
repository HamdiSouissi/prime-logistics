<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Bloc « compteur_liste » : des quantités par article (contenants livrés et repris). */
final class CompteurListe implements Bloc
{
    public const ARTICLES_MAX = 12;

    public static function valider(array $action): void
    {
        $articles = $action['articles'] ?? null;
        if (!is_array($articles) || $articles === [] || count($articles) > self::ARTICLES_MAX) {
            throw new \InvalidArgumentException('Liste de contenants invalide : ' . ($action['code'] ?? ''));
        }
        $codes = [];
        $libelles = [];
        foreach ($articles as $article) {
            $code = (string) ($article['code'] ?? '');
            $libelle = trim((string) ($article['libelle'] ?? ''));
            $cle = mb_strtolower($libelle);
            if (preg_match('/^[a-z0-9_]{1,40}$/', $code) !== 1 || isset($codes[$code])
                || $libelle === '' || mb_strlen($libelle) > 40 || isset($libelles[$cle])) {
                throw new \InvalidArgumentException('Contenant invalide ou en double : ' . $libelle);
            }
            $codes[$code] = true;
            $libelles[$cle] = true;
        }
    }

    /**
     * Liste enregistrée par le bureau : le code d'un contenant ne change jamais ; un contenant
     * déjà utilisé qui disparaît est seulement désactivé.
     *
     * @param list<array<string, mixed>> $actuels
     * @param list<array{code: string, libelle: string, actif: bool}> $demandes
     * @param list<string> $utilises
     * @return list<array{code: string, libelle: string, actif: bool}>
     */
    public static function fusionner(array $actuels, array $demandes, array $utilises): array
    {
        $connus = array_column($actuels, null, 'code');
        $liste = [];
        foreach ($demandes as $demande) {
            $code = isset($connus[$demande['code']]) && !isset($liste[$demande['code']]) ? $demande['code'] : '';
            if ($code === '') {
                $base = trim((string) preg_replace('/[^a-z0-9]+/', '_', strtolower((string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $demande['libelle']))), '_');
                $base = substr($base !== '' ? $base : 'contenant', 0, 34);
                $code = $base;
                for ($n = 2; isset($connus[$code]) || isset($liste[$code]) || in_array($code, $utilises, true); $n++) {
                    $code = $base . '_' . $n;
                }
            }
            $liste[$code] = ['code' => $code, 'libelle' => $demande['libelle'], 'actif' => $demande['actif']]
                + (empty($connus[$code]['sans_retour']) ? [] : ['sans_retour' => true]);
        }
        // Un article « sans retour » ne figure pas dans les réglages : il n'est jamais retiré.
        foreach ($actuels as $rang => $ancien) {
            if (!empty($ancien['sans_retour']) && !isset($liste[$ancien['code']])) {
                $liste = array_slice($liste, 0, $rang, true) + [$ancien['code'] => $ancien] + array_slice($liste, $rang, null, true);
            }
        }
        foreach ($actuels as $ancien) {
            if (!isset($liste[$ancien['code']]) && in_array($ancien['code'], $utilises, true)) {
                $liste[$ancien['code']] = ['code' => $ancien['code'], 'libelle' => $ancien['libelle'], 'actif' => false];
            }
        }

        return array_values($liste);
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        if (($reponse['aucun'] ?? false) === true) {
            return true;
        }
        foreach (self::lignes($reponse) as $ligne) {
            if ($ligne['livre'] > 0 || $ligne['repris'] > 0) {
                return true;
            }
        }

        return false;
    }

    /** @return array<string, array{livre: int, repris: int}> quantités de 0 à 999, par code */
    public static function lignes(array $reponse): array
    {
        $lignes = [];
        foreach (is_array($reponse['lignes'] ?? null) ? $reponse['lignes'] : [] as $code => $ligne) {
            if (!is_array($ligne) || preg_match('/^[a-z0-9_]{1,40}$/', (string) $code) !== 1) {
                continue;
            }
            $qte = static fn (mixed $v): int => is_numeric($v) ? max(0, min(999, (int) $v)) : 0;
            $lignes[(string) $code] = ['livre' => $qte($ligne['livre'] ?? 0), 'repris' => $qte($ligne['repris'] ?? 0)];
        }

        return $lignes;
    }

    /** @return array<string, mixed> */
    public static function nettoyer(array $action, array $reponse): array
    {
        if (array_key_exists('lignes', $reponse)) {
            $reponse['lignes'] = self::lignes($reponse);
        }

        return $reponse;
    }
}
