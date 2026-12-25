<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/**
 * Bloc « reserves » : les réserves par palette. Le serveur exige seulement une description non
 * vide (une formule vague est jugée par le téléphone, et journalisée ici).
 */
final class Reserves implements Bloc
{
    public const TYPES_MAX = 12;

    public static function valider(array $action): void
    {
        $types = $action['types'] ?? null;
        if (!is_array($types) || $types === [] || count($types) > self::TYPES_MAX) {
            throw new \InvalidArgumentException('Types de réserve invalides.');
        }
        foreach ($types as $type) {
            if (preg_match('/^[a-z0-9_]{1,40}$/', (string) ($type['code'] ?? '')) !== 1 || trim((string) ($type['libelle'] ?? '')) === '') {
                throw new \InvalidArgumentException('Type de réserve invalide.');
            }
        }
    }

    public static function satisfait(array $action, array $reponse, Contexte $contexte): bool
    {
        $liste = self::liste($reponse);
        if (($action['mode'] ?? '') === 'ensemble' && !empty($action['obligatoire']) && $liste === []) {
            return false;
        }
        foreach ($liste as $r) {
            if ($r['type'] === '' || $r['description'] === '') {
                return false;
            }
            if (!empty($action['photo_obligatoire']) && !$r['absente']
                && ($r['media_id'] === null || ($contexte->mediasDeclares !== null && !isset($contexte->mediasDeclares[$r['media_id']])))) {
                return false;
            }
        }

        return true;
    }

    /**
     * Réserves lisibles de la réponse ; une entrée sans identifiant valide est ignorée.
     *
     * @return list<array{id: string, code: string, type: string, libelle: string, description: string, media_id: ?string, le: ?string, absente: bool}>
     */
    public static function liste(array $reponse): array
    {
        $uuid = static fn (mixed $v): ?string => is_string($v) && preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $v) === 1
            ? strtolower($v) : null;
        $texte = static fn (mixed $v, int $max): string => is_string($v) ? mb_substr(trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $v)), 0, $max) : '';
        $liste = [];
        foreach (is_array($reponse['palettes'] ?? null) ? $reponse['palettes'] : [] as $r) {
            $id = is_array($r) ? $uuid($r['id'] ?? null) : null;
            if ($id === null) {
                continue;
            }
            $liste[] = [
                'id' => $id,
                'code' => $texte($r['code'] ?? null, 64),
                'type' => $texte($r['type'] ?? null, 40),
                'libelle' => $texte($r['libelle'] ?? null, 40),
                'description' => $texte($r['description'] ?? null, 200),
                'media_id' => $uuid($r['media_id'] ?? null),
                'le' => is_string($r['le'] ?? null) ? $r['le'] : null,
                'absente' => !empty($r['absente']),
            ];
            if (count($liste) >= 500) {
                break;
            }
        }

        return $liste;
    }

    /** Formule passe-partout (« sous réserve de déballage ») : journalisée, jamais refusée. */
    public static function vague(string $description): bool
    {
        $plat = mb_strtolower((string) iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', str_replace('’', "'", $description)));
        $reste = (string) preg_replace('/sous reserves?|de deballage|de controle|de verification|d\'usage/', ' ', $plat);
        $mots = preg_split('/[^a-z0-9]+/', $reste, -1, PREG_SPLIT_NO_EMPTY) ?: [];

        return count($mots) < 3 || strlen(implode(' ', $mots)) < 12;
    }
}
