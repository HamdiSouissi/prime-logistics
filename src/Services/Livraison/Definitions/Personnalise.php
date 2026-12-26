<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Definitions;

use PrimeLogistics\Services\Livraison\Protocoles;

/**
 * V1.7.0.6 — Compilation d'un déroulé « Personnalisé » en définitions de protocoles
 * prêtes pour le moteur (personnalise_magasin et personnalise_boutique).
 */
final class Personnalise
{
    public const CODE_ACTIVITE = 'personnalise';
    public const CODE_MAGASIN = 'personnalise_magasin';
    public const CODE_BOUTIQUE = 'personnalise_boutique';

    public const LETTRES = ['A', 'B', 'C', 'D', 'E', 'F'];

    public const TYPES_BLOCS = [
        'photo',
        'case',
        'choix',
        'texte',
        'mesure',
        'compteur',
        'liste_bl_modifiable',
        'scan_unites',
        'reserves',
        'resume',
        'signature',
    ];

    public const BLOCS_UNIQUES = [
        'liste_bl_modifiable',
        'scan_unites',
        'reserves',
        'signature',
        'resume',
    ];

    public static function estCodeProtocole(string $code): bool
    {
        return $code === self::CODE_MAGASIN || $code === self::CODE_BOUTIQUE;
    }

    /**
     * Normalise les mots d'un contenu (types de points + unité scannée).
     *
     * @param array<string, mixed> $mots
     * @return array{magasin: array{nom: string, duree: int}, boutique: array{nom: string, duree: int}, unite: array{singulier: string, pluriel: string, genre: string}}
     */
    public static function normaliserMots(array $mots): array
    {
        $mag = is_array($mots['magasin'] ?? null) ? $mots['magasin'] : [];
        $bou = is_array($mots['boutique'] ?? null) ? $mots['boutique'] : [];
        $uni = is_array($mots['unite'] ?? null) ? $mots['unite'] : [];

        $nomMag = self::texteCourt($mag['nom'] ?? null, 30) ?: 'Point principal';
        $nomBou = self::texteCourt($bou['nom'] ?? null, 30) ?: 'Point secondaire';
        $durMag = max(1, min(240, (int) ($mag['duree'] ?? 10)));
        $durBou = max(1, min(240, (int) ($bou['duree'] ?? 5)));

        $sing = self::texteCourt($uni['singulier'] ?? null, 30) ?: 'colis';
        $plur = self::texteCourt($uni['pluriel'] ?? null, 30) ?: $sing;
        $genre = ($uni['genre'] ?? 'm') === 'f' ? 'f' : 'm';

        return [
            'magasin' => ['nom' => $nomMag, 'duree' => $durMag],
            'boutique' => ['nom' => $nomBou, 'duree' => $durBou],
            'unite' => ['singulier' => $sing, 'pluriel' => $plur, 'genre' => $genre],
        ];
    }

    /**
     * Modules actifs déduits d'un contenu publié (les deux types de points réunis).
     *
     * @param array<string, mixed> $contenu
     * @return array<string, bool>
     */
    public static function modulesDepuisContenu(array $contenu): array
    {
        $unites = false;
        $produits = false;
        $reserves = false;

        foreach (['magasin', 'boutique'] as $type) {
            foreach ($contenu['deroules'][$type] ?? [] as $etape) {
                if (!is_array($etape)) {
                    continue;
                }
                foreach ($etape['blocs'] ?? [] as $bloc) {
                    if (!is_array($bloc)) {
                        continue;
                    }
                    $t = (string) ($bloc['type'] ?? '');
                    if ($t === 'scan_unites') {
                        $unites = true;
                    } elseif ($t === 'liste_bl_modifiable') {
                        $produits = true;
                    } elseif ($t === 'reserves') {
                        $reserves = true;
                    }
                }
            }
        }

        return [
            'produits' => $produits,
            'perimes' => false,
            'preparation' => false,
            'unites' => $unites,
            'consignes' => false,
            'signalements' => false,
            'reserves' => $reserves,
            'demandes' => false,
        ];
    }

    /**
     * Motifs d'échec extraits d'un contenu (1 à 10, « Autre » garanti).
     *
     * @param array<string, mixed> $contenu
     * @return list<array{id: string, label: string}>
     */
    public static function motifsEchecDepuisContenu(array $contenu): array
    {
        $bruts = is_array($contenu['motifs_echec'] ?? null) ? $contenu['motifs_echec'] : [];
        $motifs = [];
        $vus = [];
        $aAutre = false;
        foreach ($bruts as $m) {
            if (!is_array($m)) {
                continue;
            }
            $id = is_string($m['id'] ?? null) ? trim($m['id']) : '';
            $label = self::texteCourt($m['label'] ?? null, 60);
            if ($id === '' || $label === '') {
                continue;
            }
            $cle = mb_strtolower($label, 'UTF-8');
            if (isset($vus[$cle])) {
                continue;
            }
            $vus[$cle] = true;
            if ($id === 'other' || $cle === 'autre') {
                $aAutre = true;
                $motifs[] = ['id' => 'other', 'label' => 'Autre'];
            } else {
                $motifs[] = ['id' => $id, 'label' => $label];
            }
        }
        if (!$aAutre) {
            $motifs[] = ['id' => 'other', 'label' => 'Autre'];
        }

        return $motifs;
    }

    /**
     * Compile le contenu d'éditeur pour un type de point ('magasin' ou 'boutique')
     * en une définition de protocole complète, validée par Protocoles::valider().
     *
     * @param array<string, mixed> $contenu
     * @return array<string, mixed>
     */
    public static function compiler(array $contenu, string $type): array
    {
        $type = $type === 'boutique' ? 'boutique' : 'magasin';
        $mots = self::normaliserMots(is_array($contenu['mots'] ?? null) ? $contenu['mots'] : []);
        $etapesSource = is_array($contenu['deroules'][$type] ?? null) ? array_values($contenu['deroules'][$type]) : [];

        // Passe 1 : recenser les codes d'action de chaque bloc par son identifiant stable.
        $indexBlocs = [];
        $codesUtilises = [];
        foreach ($etapesSource as $idx => $etape) {
            $lettre = self::LETTRES[$idx] ?? chr(ord('A') + $idx);
            foreach (is_array($etape['blocs'] ?? null) ? $etape['blocs'] : [] as $bIdx => $bloc) {
                if (!is_array($bloc)) {
                    continue;
                }
                $blocId = (string) ($bloc['id'] ?? ('b_' . $idx . '_' . $bIdx));
                $baseCode = self::codeActionDepuisId($blocId, $codesUtilises);
                $codesUtilises[$baseCode] = true;
                $indexBlocs[$blocId] = [
                    'etape' => $lettre,
                    'code' => $baseCode,
                    'type' => (string) ($bloc['type'] ?? ''),
                ];
            }
        }

        // Passe 2 : construire les étapes et actions du moteur.
        $etapes = [];
        $totalEtapes = count($etapesSource);
        foreach ($etapesSource as $idx => $etape) {
            $lettre = self::LETTRES[$idx] ?? chr(ord('A') + $idx);
            $regle = $idx === 0 ? 'ouverture' : ($idx === $totalEtapes - 1 ? 'cloture' : 'sequence');
            $nomEtape = self::texteCourt($etape['nom'] ?? null, 20) ?: ('Étape ' . $lettre);

            $actions = [];
            foreach (is_array($etape['blocs'] ?? null) ? $etape['blocs'] : [] as $bIdx => $bloc) {
                if (!is_array($bloc)) {
                    continue;
                }
                $blocId = (string) ($bloc['id'] ?? ('b_' . $idx . '_' . $bIdx));
                $baseCode = $indexBlocs[$blocId]['code'];
                $blocType = (string) ($bloc['type'] ?? '');
                $libelle = self::texteCourt($bloc['libelle'] ?? null, 80);
                $obligatoire = !empty($bloc['obligatoire']);
                $visibleFiche = array_key_exists('visible_fiche', $bloc) ? (bool) $bloc['visible_fiche'] : true;
                $reglages = is_array($bloc['reglages'] ?? null) ? $bloc['reglages'] : [];
                $si = self::compilerCondition($bloc['si'] ?? null, $indexBlocs);

                foreach (self::compilerBloc($blocId, $baseCode, $blocType, $libelle, $obligatoire, $visibleFiche, $reglages, $si) as $action) {
                    $actions[] = $action;
                }
            }

            $etapes[] = [
                'id' => (string) ($etape['id'] ?? ('e_' . $idx)),
                'code' => $lettre,
                'nom' => $nomEtape,
                'regle' => $regle,
                'presentation' => 'blocs',
                'actions' => $actions,
            ];
        }

        $def = [
            'code' => $type === 'boutique' ? self::CODE_BOUTIQUE : self::CODE_MAGASIN,
            'nom' => $mots[$type]['nom'],
            'presentation' => 'cartes',
            'fiche' => 'etapes',
            'resume_en_premier' => true,
            'mots' => $mots,
            'aide' => null,
            'aide_etapes' => [],
            'etapes' => $etapes,
        ];

        Protocoles::valider($def);

        return $def;
    }

    /**
     * @param array<string, array{etape: string, code: string, type: string}> $indexBlocs
     * @return array{etape: string, action: string, valeurs: list<string>}|null
     */
    private static function compilerCondition(mixed $si, array $indexBlocs): ?array
    {
        if (!is_array($si)) {
            return null;
        }
        $blocId = is_string($si['bloc_id'] ?? null) ? $si['bloc_id'] : '';
        $valeurs = is_array($si['valeurs'] ?? null) ? array_values(array_filter(array_map('strval', $si['valeurs']), static fn (string $v): bool => $v !== '')) : [];
        if ($blocId === '' || $valeurs === [] || !isset($indexBlocs[$blocId])) {
            return null;
        }

        return [
            'etape' => $indexBlocs[$blocId]['etape'],
            'action' => $indexBlocs[$blocId]['code'],
            'valeurs' => $valeurs,
        ];
    }

    /**
     * Compile un bloc d'éditeur en une ou plusieurs actions moteur.
     *
     * @param array<string, mixed> $reglages
     * @param array{etape: string, action: string, valeurs: list<string>}|null $si
     * @return list<array<string, mixed>>
     */
    private static function compilerBloc(
        string $blocId,
        string $baseCode,
        string $type,
        string $libelle,
        bool $obligatoire,
        bool $visibleFiche,
        array $reglages,
        ?array $si
    ): array {
        $commun = [
            'bloc_id' => $blocId,
            'visible_fiche' => $visibleFiche,
        ];
        if ($si !== null) {
            $commun['si'] = $si;
        }

        if ($type === 'photo') {
            $nombre = max(1, min(4, (int) ($reglages['nombre'] ?? 1)));
            $actions = [];
            for ($i = 1; $i <= $nombre; $i++) {
                $code = $i === 1 ? $baseCode : substr($baseCode, 0, 38) . '_' . $i;
                $actions[] = $commun + [
                    'code' => $code,
                    'bloc' => 'photo',
                    'libelle' => $nombre > 1 ? ($libelle . ' (' . $i . '/' . $nombre . ')') : $libelle,
                    'libelle_court' => $libelle,
                    'libelle_fiche' => $libelle,
                    'obligatoire' => $obligatoire,
                    'temperature' => false,
                    'groupe_photo' => $baseCode,
                    'groupe_index' => $i,
                    'groupe_total' => $nombre,
                ];
            }

            return $actions;
        }

        if ($type === 'case') {
            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'case',
                'libelle' => $libelle,
                'obligatoire' => $obligatoire,
            ]];
        }

        if ($type === 'choix') {
            // Codes d'options toujours générés (o1, o2…), jamais tirés du libellé.
            $options = [];
            $brutes = is_array($reglages['options'] ?? null) ? array_values($reglages['options']) : [];
            foreach ($brutes as $idx => $opt) {
                $optCode = is_array($opt) && is_string($opt['id'] ?? null) && preg_match('/^o[1-9][0-9]*$/', $opt['id']) === 1
                    ? $opt['id']
                    : ('o' . ($idx + 1));
                $optLibelle = is_array($opt) ? self::texteCourt($opt['label'] ?? $opt['libelle'] ?? null, 40) : self::texteCourt($opt, 40);
                if ($optLibelle === '') {
                    continue;
                }
                $options[] = ['code' => $optCode, 'libelle' => $optLibelle];
            }

            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'choix',
                'emplacement' => 'question',
                'libelle' => $libelle,
                'obligatoire' => $obligatoire,
                'options' => $options,
            ]];
        }

        if ($type === 'texte') {
            $exemple = self::texteCourt($reglages['exemple'] ?? null, 60);

            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'texte',
                'libelle' => $libelle,
                'exemple' => $exemple,
                'obligatoire' => $obligatoire,
            ]];
        }

        if ($type === 'mesure') {
            $seuilMax = isset($reglages['seuil_max']) && is_numeric($reglages['seuil_max'])
                ? round(max(-40.0, min(25.0, (float) $reglages['seuil_max'])), 1)
                : 4.0;

            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'mesure',
                'libelle' => $libelle ?: 'Température',
                'unite' => '°C',
                'seuil_max' => $seuilMax,
                'photo_obligatoire' => !empty($reglages['photo_obligatoire']),
                'obligatoire' => $obligatoire,
            ]];
        }

        if ($type === 'compteur') {
            $lignes = [];
            foreach (is_array($reglages['lignes'] ?? null) ? array_values($reglages['lignes']) : [] as $idx => $ligne) {
                $lCode = is_array($ligne) && is_string($ligne['id'] ?? null) && preg_match('/^[a-z0-9_]{1,24}$/', $ligne['id']) === 1
                    ? $ligne['id']
                    : ('l' . ($idx + 1));
                $lNom = is_array($ligne) ? self::texteCourt($ligne['label'] ?? $ligne['libelle'] ?? null, 40) : self::texteCourt($ligne, 40);
                if ($lNom !== '') {
                    $lignes[] = ['code' => $lCode, 'libelle' => $lNom];
                }
            }
            $colonnes = [];
            foreach (is_array($reglages['colonnes'] ?? null) ? array_values($reglages['colonnes']) : [] as $col) {
                $cNom = self::texteCourt($col, 24);
                if ($cNom !== '') {
                    $colonnes[] = $cNom;
                }
            }
            if ($colonnes === []) {
                $colonnes = ['Quantité'];
            }
            $colonnes = array_slice($colonnes, 0, 2);
            $max = max(1, min(999, (int) ($reglages['max'] ?? 99)));

            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'compteur',
                'libelle' => $libelle ?: 'Compteur',
                'obligatoire' => $obligatoire,
                'lignes' => $lignes,
                'colonnes' => $colonnes,
                'max' => $max,
            ]];
        }

        if ($type === 'liste_bl_modifiable') {
            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'liste_bl_modifiable',
                'libelle' => $libelle ?: 'Bon de livraison',
                'obligatoire' => $obligatoire,
            ]];
        }

        if ($type === 'scan_unites') {
            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'scan_unites',
                'mode' => 'remise',
                'libelle' => $libelle ?: 'Scan des unités',
                'obligatoire' => $obligatoire,
            ]];
        }

        if ($type === 'reserves') {
            $types = [];
            $vusTypes = [];
            foreach (is_array($reglages['types'] ?? null) ? array_values($reglages['types']) : [] as $idx => $t) {
                $propre = is_array($t) ? self::texteCourt($t['libelle'] ?? $t['label'] ?? null, 40) : self::texteCourt($t, 40);
                $cle = mb_strtolower($propre, 'UTF-8');
                if ($propre === '' || isset($vusTypes[$cle])) {
                    continue;
                }
                $vusTypes[$cle] = true;
                $codeType = is_array($t) && is_string($t['code'] ?? null) && preg_match('/^[a-z0-9_]{1,40}$/', $t['code']) === 1
                    ? $t['code']
                    : ('r' . (count($types) + 1));
                $types[] = ['code' => $codeType, 'libelle' => $propre, 'actif' => true];
            }
            if ($types === []) {
                $types = [
                    ['code' => 'manquant', 'libelle' => 'Manquant', 'actif' => true],
                    ['code' => 'endommage', 'libelle' => 'Endommagé', 'actif' => true],
                    ['code' => 'autre', 'libelle' => 'Autre', 'actif' => true],
                ];
            }

            return [$commun + [
                'code' => $baseCode,
                'bloc' => 'reserves',
                'mode' => 'ensemble',
                'libelle' => $libelle ?: 'Réserves',
                'obligatoire' => $obligatoire,
                'types' => array_slice($types, 0, 12),
                'photo_obligatoire' => !empty($reglages['photo_obligatoire']),
                'description_precise' => !empty($reglages['description_precise']),
            ]];
        }

        if ($type === 'resume') {
            return [[
                'code' => $baseCode,
                'bloc' => 'resume',
                'bloc_id' => $blocId,
                'tableaux' => ['reponses'],
            ]];
        }

        if ($type === 'signature') {
            $libelleNom = self::texteCourt($reglages['libelle_nom'] ?? $libelle, 80) ?: 'Nom du destinataire';
            $codeNom = substr($baseCode, 0, 36) . '_nom';

            return [
                $commun + [
                    'code' => $codeNom,
                    'bloc' => 'texte',
                    'role' => 'nom',
                    'emplacement' => 'resume',
                    'libelle' => $libelleNom,
                    'obligatoire' => $obligatoire,
                ],
                $commun + [
                    'code' => $baseCode,
                    'bloc' => 'signature',
                    'libelle' => 'Signature',
                    'obligatoire' => $obligatoire,
                ],
            ];
        }

        throw new \InvalidArgumentException('Type de bloc inconnu : ' . $type);
    }

    /**
     * Transforme un identifiant de bloc en code d'action conforme à /^[a-z0-9_]{1,40}$/.
     *
     * @param array<string, bool> $utilises
     */
    private static function codeActionDepuisId(string $blocId, array $utilises): string
    {
        $propre = strtolower((string) preg_replace('/[^a-zA-Z0-9_]/', '_', $blocId));
        $propre = trim((string) preg_replace('/_+/', '_', $propre), '_');
        if ($propre === '') {
            $propre = 'bloc';
        }
        $base = substr($propre, 0, 34);
        $candidat = $base;
        $n = 2;
        while (isset($utilises[$candidat])) {
            $candidat = substr($base, 0, 30) . '_' . $n;
            $n++;
        }

        return $candidat;
    }

    private static function texteCourt(mixed $valeur, int $max): string
    {
        if (!is_string($valeur)) {
            return '';
        }
        $propre = trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $valeur));

        return mb_substr($propre, 0, $max, 'UTF-8');
    }
}
