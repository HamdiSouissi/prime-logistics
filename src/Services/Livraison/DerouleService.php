<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

use PrimeLogistics\Services\Livraison\Definitions\Personnalise;

/**
 * V1.7.0.6 — Nettoyage champ par champ, vérification complète et conversion
 * depuis un modèle pour l'éditeur de déroulé « Personnalisé ».
 */
final class DerouleService
{
    public const TAILLE_MAX_OCTETS = 65536;
    public const ETAPES_MIN = 2;
    public const ETAPES_MAX = 6;
    public const BLOCS_MAX_PAR_ETAPE = 8;

    private const CLES_RACINE = ['mots', 'motifs_echec', 'deroules'];
    private const CLES_ETAPE = ['id', 'nom', 'blocs'];
    private const CLES_BLOC = ['id', 'type', 'libelle', 'obligatoire', 'visible_fiche', 'si', 'reglages'];

    /**
     * Reconstruit un brouillon champ par champ. Accepte un brouillon incomplet
     * (étape vide, signature manquante…), mais refuse toute forme invalide,
     * clé inconnue, type de bloc inconnu ou borne dépassée.
     *
     * @return array<string, mixed>
     */
    public static function nettoyerContenu(mixed $brut): array
    {
        if (!is_array($brut)) {
            throw new \InvalidArgumentException('Contenu du déroulé invalide.');
        }
        $jsonTest = json_encode($brut, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($jsonTest === false || strlen($jsonTest) > self::TAILLE_MAX_OCTETS) {
            throw new \InvalidArgumentException('Le contenu dépasse la taille maximale de 64 Ko.');
        }
        self::verifierCles($brut, self::CLES_RACINE, 'contenu');

        $mots = self::nettoyerMots($brut['mots'] ?? null);
        $motifs = self::nettoyerMotifsEchec($brut['motifs_echec'] ?? null);
        $deroulesBruts = $brut['deroules'] ?? null;
        if (!is_array($deroulesBruts)) {
            throw new \InvalidArgumentException('Section « deroules » invalide.');
        }
        self::verifierCles($deroulesBruts, ['magasin', 'boutique'], 'deroules');

        $deroules = [
            'magasin' => self::nettoyerEtapes($deroulesBruts['magasin'] ?? []),
            'boutique' => self::nettoyerEtapes($deroulesBruts['boutique'] ?? []),
        ];

        $propre = [
            'mots' => $mots,
            'motifs_echec' => $motifs,
            'deroules' => $deroules,
        ];
        $encode = json_encode($propre, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($encode === false || strlen($encode) > self::TAILLE_MAX_OCTETS) {
            throw new \InvalidArgumentException('Le contenu dépasse la taille maximale de 64 Ko.');
        }

        return $propre;
    }

    /**
     * Vérification complète avant publication (identique côté JS dans deroule-verifier.js).
     *
     * @param array<string, mixed> $contenu
     * @return list<array{code: string, type: ?string, etape_id: ?string, bloc_id: ?string, texte: string, action: string}>
     */
    public static function verifier(array $contenu): array
    {
        $erreurs = [];
        $ajouter = static function (string $code, ?string $type, ?string $etapeId, ?string $blocId, string $texte, string $action) use (&$erreurs): void {
            $erreurs[] = [
                'code' => $code,
                'type' => $type,
                'etape_id' => $etapeId,
                'bloc_id' => $blocId,
                'texte' => $texte,
                'action' => $action,
            ];
        };

        $mots = is_array($contenu['mots'] ?? null) ? $contenu['mots'] : [];
        $nomMag = trim((string) ($mots['magasin']['nom'] ?? ''));
        $nomBou = trim((string) ($mots['boutique']['nom'] ?? ''));
        $durMag = (int) ($mots['magasin']['duree'] ?? 0);
        $durBou = (int) ($mots['boutique']['duree'] ?? 0);
        if ($nomMag === '' || mb_strlen($nomMag, 'UTF-8') > 30 || $nomBou === '' || mb_strlen($nomBou, 'UTF-8') > 30) {
            $ajouter('NOMS_TYPES', null, null, null, 'Donnez un nom aux deux types de points (1 à 30 caractères).', 'ouvrir_types');
        } elseif (mb_strtolower($nomMag, 'UTF-8') === mb_strtolower($nomBou, 'UTF-8')) {
            $ajouter('NOMS_TYPES_IDENTIQUES', null, null, null, 'Les deux types de points doivent porter des noms différents.', 'ouvrir_types');
        }
        if ($durMag < 1 || $durMag > 240 || $durBou < 1 || $durBou > 240) {
            $ajouter('DUREE_INVALIDE', null, null, null, 'La durée par point doit être comprise entre 1 et 240 minutes.', 'ouvrir_types');
        }

        $motifs = is_array($contenu['motifs_echec'] ?? null) ? $contenu['motifs_echec'] : [];
        $aAutre = false;
        foreach ($motifs as $m) {
            if (is_array($m) && (($m['id'] ?? '') === 'other' || mb_strtolower(trim((string) ($m['label'] ?? '')), 'UTF-8') === 'autre')) {
                $aAutre = true;
            }
        }
        if (count($motifs) < 1 || count($motifs) > 10 || !$aAutre) {
            $ajouter('MOTIFS_ECHEC', null, null, null, 'Gardez de 1 à 10 motifs d’échec, dont « Autre ».', 'ouvrir_motifs');
        }

        $aUnScan = false;
        foreach (['magasin', 'boutique'] as $type) {
            $nomType = $type === 'magasin' ? ($nomMag ?: 'Point principal') : ($nomBou ?: 'Point secondaire');
            $etapes = is_array($contenu['deroules'][$type] ?? null) ? array_values($contenu['deroules'][$type]) : [];

            if (count($etapes) < self::ETAPES_MIN) {
                $ajouter('TROP_PEU_ETAPES', $type, null, null, $nomType . ' : ajoutez au moins 2 étapes.', 'ajouter_etape');
            }
            if (count($etapes) > self::ETAPES_MAX) {
                $ajouter('TROP_ETAPES', $type, null, null, $nomType . ' : 6 étapes au maximum.', 'ouvrir_type');
            }

            // Recensement des blocs par ordre d'apparition pour vérifier les conditions et doublons.
            $compteurUniques = [];
            $blocsPrecedents = []; // bloc_id => ['type' => string, 'a_si' => bool, 'options' => list<string>]
            $tousBlocs = [];
            foreach ($etapes as $etape) {
                foreach (is_array($etape['blocs'] ?? null) ? $etape['blocs'] : [] as $b) {
                    if (is_array($b) && is_string($b['id'] ?? null)) {
                        $tousBlocs[$b['id']] = $b;
                    }
                }
            }

            foreach ($etapes as $idx => $etape) {
                $eId = (string) ($etape['id'] ?? '');
                $eNom = trim((string) ($etape['nom'] ?? ''));
                $lettre = Personnalise::LETTRES[$idx] ?? (string) ($idx + 1);
                $blocs = is_array($etape['blocs'] ?? null) ? array_values($etape['blocs']) : [];

                if ($eNom === '' || mb_strlen($eNom, 'UTF-8') > 20) {
                    $ajouter('ETAPE_NOM', $type, $eId, null, $nomType . ' · étape ' . $lettre . ' : donnez un nom (1 à 20 caractères).', 'ouvrir_etape');
                }
                if ($blocs === []) {
                    $ajouter('ETAPE_VIDE', $type, $eId, null, $nomType . ' · ' . ($eNom ?: 'étape ' . $lettre) . ' : ajoutez au moins un bloc.', 'ajouter_bloc');
                }
                if (count($blocs) > self::BLOCS_MAX_PAR_ETAPE) {
                    $ajouter('TROP_BLOCS', $type, $eId, null, $nomType . ' · ' . ($eNom ?: 'étape ' . $lettre) . ' : 8 blocs au maximum.', 'ouvrir_etape');
                }

                $estDerniere = ($idx === count($etapes) - 1);
                $aResume = false;

                foreach ($blocs as $bloc) {
                    $bId = (string) ($bloc['id'] ?? '');
                    $bType = (string) ($bloc['type'] ?? '');
                    $bLib = trim((string) ($bloc['libelle'] ?? ''));
                    $reglages = is_array($bloc['reglages'] ?? null) ? $bloc['reglages'] : [];

                    if ($bType === 'scan_unites') {
                        $aUnScan = true;
                    }
                    if ($bType === 'resume') {
                        $aResume = true;
                        if (!$estDerniere) {
                            $ajouter('RESUME_POSITION', $type, $eId, $bId, $nomType . ' : le résumé doit rester dans la dernière étape.', 'ouvrir_etape');
                        }
                    }

                    if (in_array($bType, Personnalise::BLOCS_UNIQUES, true)) {
                        $compteurUniques[$bType] = ($compteurUniques[$bType] ?? 0) + 1;
                        if ($compteurUniques[$bType] === 2) {
                            $ajouter('BLOC_EN_DOUBLE', $type, $eId, $bId, $nomType . ' : un seul bloc de ce type est autorisé par type de point.', 'ouvrir_bloc');
                        }
                    }

                    if ($bType !== 'resume' && $bType !== 'signature' && $bLib === '') {
                        $ajouter('LIBELLE_MANQUANT', $type, $eId, $bId, $nomType . ' · ' . ($eNom ?: $lettre) . ' : renseignez la question ou le libellé du bloc.', 'ouvrir_bloc');
                    }
                    if ($bType === 'signature' && trim((string) ($reglages['libelle_nom'] ?? $bLib)) === '') {
                        $ajouter('LIBELLE_MANQUANT', $type, $eId, $bId, $nomType . ' · ' . ($eNom ?: $lettre) . ' : renseignez le libellé du nom pour la signature.', 'ouvrir_bloc');
                    }

                    if ($bType === 'choix') {
                        $opts = is_array($reglages['options'] ?? null) ? $reglages['options'] : [];
                        $vusOpt = [];
                        $okOpts = 0;
                        $doublon = false;
                        $videOpt = false;
                        foreach ($opts as $o) {
                            $lbl = is_array($o) ? trim((string) ($o['label'] ?? '')) : '';
                            if ($lbl === '') {
                                $videOpt = true;
                                continue;
                            }
                            $cle = mb_strtolower($lbl, 'UTF-8');
                            if (isset($vusOpt[$cle])) {
                                $doublon = true;
                            }
                            $vusOpt[$cle] = true;
                            $okOpts++;
                        }
                        if ($videOpt || $okOpts < 2 || $okOpts > 8 || $doublon) {
                            $ajouter('CHOIX_OPTIONS', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: 'Choix') . ' » : saisissez 2 à 8 réponses non vides et distinctes.', 'ouvrir_bloc');
                        }
                    }

                    if ($bType === 'compteur') {
                        $lignes = is_array($reglages['lignes'] ?? null) ? $reglages['lignes'] : [];
                        $cols = is_array($reglages['colonnes'] ?? null) ? $reglages['colonnes'] : [];
                        $maxC = (int) ($reglages['max'] ?? 0);
                        $vusL = [];
                        $ligneInvalide = false;
                        foreach ($lignes as $l) {
                            $lbl = is_array($l) ? trim((string) ($l['label'] ?? '')) : '';
                            $cle = mb_strtolower($lbl, 'UTF-8');
                            if ($lbl === '' || mb_strlen($lbl, 'UTF-8') > 40 || isset($vusL[$cle])) {
                                $ligneInvalide = true;
                            }
                            $vusL[$cle] = true;
                        }
                        $colInvalide = false;
                        foreach ($cols as $col) {
                            if (!is_string($col) || trim($col) === '' || mb_strlen(trim($col), 'UTF-8') > 24) {
                                $colInvalide = true;
                            }
                        }
                        if (count($lignes) < 1 || count($lignes) > 12 || $ligneInvalide || count($cols) < 1 || count($cols) > 2 || $colInvalide || $maxC < 1 || $maxC > 999) {
                            $ajouter('COMPTEUR_LIGNES', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: 'Compteur') . ' » : 1 à 12 lignes non vides et distinctes, 1 ou 2 colonnes nommées.', 'ouvrir_bloc');
                        }
                    }

                    if ($bType === 'reserves') {
                        $typesRes = is_array($reglages['types'] ?? null) ? $reglages['types'] : [];
                        $vusR = [];
                        $resInvalide = false;
                        foreach ($typesRes as $tRes) {
                            $lbl = is_string($tRes) ? trim($tRes) : '';
                            $cle = mb_strtolower($lbl, 'UTF-8');
                            if ($lbl === '' || mb_strlen($lbl, 'UTF-8') > 40 || isset($vusR[$cle])) {
                                $resInvalide = true;
                            }
                            $vusR[$cle] = true;
                        }
                        if (count($typesRes) < 1 || count($typesRes) > 12 || $resInvalide) {
                            $ajouter('RESERVES_TYPES', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: 'Réserves') . ' » : indiquez 1 à 12 types de réserve non vides et distincts.', 'ouvrir_bloc');
                        }
                    }

                    // Condition « si »
                    $si = $bloc['si'] ?? null;
                    if (is_array($si)) {
                        $cibleId = (string) ($si['bloc_id'] ?? '');
                        $valeurs = is_array($si['valeurs'] ?? null) ? array_values(array_unique(array_map('strval', $si['valeurs']))) : [];
                        if ($cibleId === '' || !isset($tousBlocs[$cibleId])) {
                            $ajouter('CONDITION_CIBLE', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: $bType) . ' » : la question de condition n’existe plus.', 'ouvrir_bloc');
                        } elseif (!isset($blocsPrecedents[$cibleId])) {
                            $ajouter('CONDITION_ORDRE', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: $bType) . ' » dépend d’une question placée après lui.', 'ouvrir_bloc');
                        } elseif ($blocsPrecedents[$cibleId]['type'] !== 'choix') {
                            $ajouter('CONDITION_TYPE', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: $bType) . ' » : une condition ne peut porter que sur un choix.', 'ouvrir_bloc');
                        } elseif ($blocsPrecedents[$cibleId]['a_si']) {
                            $ajouter('CONDITION_CHAINE', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: $bType) . ' » dépend d’une question elle-même conditionnelle.', 'ouvrir_bloc');
                        } else {
                            $optsValides = $blocsPrecedents[$cibleId]['options'];
                            $valides = array_values(array_intersect($valeurs, $optsValides));
                            if ($valides === [] || count($valides) >= count($optsValides)) {
                                $ajouter('CONDITION_VALEURS', $type, $eId, $bId, $nomType . ' · « ' . ($bLib ?: $bType) . ' » : choisissez au moins une réponse, mais pas toutes.', 'ouvrir_bloc');
                            }
                        }
                    }

                    $optIds = [];
                    if ($bType === 'choix' && is_array($reglages['options'] ?? null)) {
                        foreach ($reglages['options'] as $o) {
                            if (is_array($o) && is_string($o['id'] ?? null) && $o['id'] !== '') {
                                $optIds[] = $o['id'];
                            }
                        }
                    }
                    $blocsPrecedents[$bId] = [
                        'type' => $bType,
                        'a_si' => is_array($bloc['si'] ?? null),
                        'options' => $optIds,
                    ];
                }

                if ($estDerniere && !$aResume) {
                    $ajouter('RESUME_MANQUANT', $type, $eId, null, $nomType . ' : le bloc Résumé manque dans la dernière étape.', 'ajouter_resume');
                }
            }
        }

        if ($aUnScan) {
            $sing = trim((string) ($mots['unite']['singulier'] ?? ''));
            $plur = trim((string) ($mots['unite']['pluriel'] ?? ''));
            if ($sing === '' || $plur === '') {
                $ajouter('UNITE_NOM', null, null, null, 'Indiquez le nom au singulier et au pluriel de l’unité scannée.', 'ouvrir_types');
            }
        }

        return $erreurs;
    }

    /**
     * Crée un brouillon complet et valide depuis un modèle d'activité ou de zéro.
     *
     * @return array<string, mixed>
     */
    public static function depuisModele(?string $modele): array
    {
        if ($modele === null || $modele === '' || $modele === 'zero') {
            return self::deZero();
        }
        $def = Activites::definition($modele);
        if ($def['code'] !== $modele || $modele === Personnalise::CODE_ACTIVITE) {
            throw new \InvalidArgumentException('Modèle inconnu : ' . $modele);
        }

        $mots = [
            'magasin' => [
                'nom' => mb_substr((string) ($def['types']['magasin']['nom'] ?? 'Point principal'), 0, 30, 'UTF-8'),
                'duree' => max(1, min(240, (int) ($def['types']['magasin']['duree'] ?? 10))),
            ],
            'boutique' => [
                'nom' => mb_substr((string) ($def['types']['boutique']['nom'] ?? 'Point secondaire'), 0, 30, 'UTF-8'),
                'duree' => max(1, min(240, (int) ($def['types']['boutique']['duree'] ?? 5))),
            ],
            'unite' => [
                'singulier' => mb_substr((string) ($def['unite']['singulier'] ?? 'colis'), 0, 30, 'UTF-8'),
                'pluriel' => mb_substr((string) ($def['unite']['pluriel'] ?? 'colis'), 0, 30, 'UTF-8'),
                'genre' => in_array((string) ($def['unite']['singulier'] ?? ''), ['cagette', 'palette', 'caisse', 'unité'], true) ? 'f' : 'm',
            ],
        ];
        if (mb_strtolower($mots['magasin']['nom'], 'UTF-8') === mb_strtolower($mots['boutique']['nom'], 'UTF-8')) {
            $mots['boutique']['nom'] = mb_substr($mots['boutique']['nom'] . ' 2', 0, 30, 'UTF-8');
        }

        $motifs = [];
        foreach ($def['motifs_echec'] ?? [] as $m) {
            if (is_array($m) && !empty($m['id']) && !empty($m['label'])) {
                $motifs[] = ['id' => (string) $m['id'], 'label' => mb_substr((string) $m['label'], 0, 60, 'UTF-8')];
            }
        }
        if ($motifs === []) {
            $motifs = [
                ['id' => 'absent', 'label' => 'Absent'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'access', 'label' => 'Accès impossible'],
                ['id' => 'refused', 'label' => 'Refusé'],
                ['id' => 'other', 'label' => 'Autre'],
            ];
        }

        $deroules = [];
        foreach (['magasin', 'boutique'] as $type) {
            $codeProto = $def['protocoles'][$type] ?? null;
            $proto = is_string($codeProto) && $codeProto !== '' ? Protocoles::defaut($codeProto) : null;
            $deroules[$type] = $proto !== null ? self::convertirProtocole($proto, $type) : self::etapesDeZero($type);
        }

        return [
            'mots' => $mots,
            'motifs_echec' => $motifs,
            'deroules' => $deroules,
        ];
    }

    /** @return array<string, mixed> */
    private static function deZero(): array
    {
        return [
            'mots' => [
                'magasin' => ['nom' => 'Point principal', 'duree' => 10],
                'boutique' => ['nom' => 'Point secondaire', 'duree' => 5],
                'unite' => ['singulier' => 'colis', 'pluriel' => 'colis', 'genre' => 'm'],
            ],
            'motifs_echec' => [
                ['id' => 'absent', 'label' => 'Absent'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'access', 'label' => 'Accès impossible'],
                ['id' => 'refused', 'label' => 'Refusé'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'deroules' => [
                'magasin' => self::etapesDeZero('magasin'),
                'boutique' => self::etapesDeZero('boutique'),
            ],
        ];
    }

    /** @return list<array<string, mixed>> */
    private static function etapesDeZero(string $type): array
    {
        $p = $type === 'boutique' ? 'b' : 'm';

        return [
            [
                'id' => 'e_' . $p . '1',
                'nom' => 'Arrivée',
                'blocs' => [
                    [
                        'id' => 'b_' . $p . '1',
                        'type' => 'photo',
                        'libelle' => 'Photo de la livraison',
                        'obligatoire' => true,
                        'visible_fiche' => true,
                        'si' => null,
                        'reglages' => ['nombre' => 1],
                    ],
                ],
            ],
            [
                'id' => 'e_' . $p . '2',
                'nom' => 'Fin',
                'blocs' => [
                    [
                        'id' => 'b_' . $p . '2',
                        'type' => 'resume',
                        'libelle' => 'Résumé',
                        'obligatoire' => false,
                        'visible_fiche' => true,
                        'si' => null,
                        'reglages' => [],
                    ],
                    [
                        'id' => 'b_' . $p . '3',
                        'type' => 'signature',
                        'libelle' => 'Signature',
                        'obligatoire' => true,
                        'visible_fiche' => true,
                        'si' => null,
                        'reglages' => ['libelle_nom' => 'Nom du destinataire'],
                    ],
                ],
            ],
        ];
    }

    /**
     * Convertit un protocole livré en étapes et blocs de l'éditeur.
     *
     * @param array<string, mixed> $proto
     * @return list<array<string, mixed>>
     */
    private static function convertirProtocole(array $proto, string $type): array
    {
        $prefix = $type === 'boutique' ? 'b' : 'm';
        $etapesOut = [];
        $compteurBloc = 0;
        $uniquesVus = [];
        $mapChoix = []; // "etape:action" => ['bloc_id' => string, 'options' => [oldCode => newId]]

        foreach ($proto['etapes'] ?? [] as $eIdx => $etape) {
            $codeEtapeOrig = (string) ($etape['code'] ?? '');
            $nomEtape = mb_substr(trim((string) ($etape['nom'] ?? ('Étape ' . ($eIdx + 1)))), 0, 20, 'UTF-8');
            $blocs = [];
            $actions = is_array($etape['actions'] ?? null) ? array_values($etape['actions']) : [];
            $signatureNom = null;

            // Repère le texte lié à la signature dans une étape de clôture pour éviter un doublon.
            $aSignature = false;
            foreach ($actions as $act) {
                if (($act['bloc'] ?? '') === 'signature') {
                    $aSignature = true;
                }
            }
            if ($aSignature) {
                foreach ($actions as $act) {
                    if (($act['bloc'] ?? '') === 'texte' && ($act['format'] ?? '') !== 'email') {
                        $signatureNom = (string) ($act['code'] ?? '');
                        break;
                    }
                }
            }

            foreach ($actions as $act) {
                $bOrig = (string) ($act['bloc'] ?? '');
                $aCode = (string) ($act['code'] ?? '');
                $libelle = mb_substr(trim((string) ($act['libelle'] ?? '')), 0, 80, 'UTF-8');
                $oblig = !empty($act['obligatoire']);

                // Blocs non repris dans l'éditeur (annoncés dans S1) : ignorés.
                if (in_array($bOrig, ['saisie_produits', 'remise_surveillee', 'reprises', 'attente', 'quai', 'bordereau', 'compteur_par_point'], true)) {
                    continue;
                }
                // Mesure avec zone (Pharmacie) : non reprise.
                if ($bOrig === 'mesure' && isset($act['zone'])) {
                    continue;
                }
                // Scan d'enlèvement (Collecte) : non repris.
                if ($bOrig === 'scan_unites' && ($act['mode'] ?? '') !== 'remise') {
                    continue;
                }
                // Choix de lien (ex. « Pas de quai ici ») : non repris.
                if ($bOrig === 'choix' && ($act['emplacement'] ?? '') === 'lien') {
                    continue;
                }
                // Texte consommé par le bloc Signature (nom du responsable) : fusionné dans signature.
                if ($bOrig === 'texte' && $signatureNom !== null && $aCode === $signatureNom) {
                    continue;
                }
                // Texte e-mail du bordereau : non repris.
                if ($bOrig === 'texte' && ($act['format'] ?? '') === 'email') {
                    continue;
                }

                // Conversion condition « si » si elle vise un choix déjà converti.
                $si = null;
                if (is_array($act['si'] ?? null)) {
                    $cleCible = (string) ($act['si']['etape'] ?? '') . ':' . (string) ($act['si']['action'] ?? '');
                    if (isset($mapChoix[$cleCible]) && !$mapChoix[$cleCible]['a_si']) {
                        $vals = [];
                        foreach ((array) ($act['si']['valeurs'] ?? []) as $v) {
                            if (isset($mapChoix[$cleCible]['options'][(string) $v])) {
                                $vals[] = $mapChoix[$cleCible]['options'][(string) $v];
                            }
                        }
                        if ($vals !== [] && count($vals) < count($mapChoix[$cleCible]['options'])) {
                            $si = ['bloc_id' => $mapChoix[$cleCible]['bloc_id'], 'valeurs' => array_values(array_unique($vals))];
                        }
                    }
                }

                $compteurBloc++;
                $bId = 'b_' . $prefix . $compteurBloc;
                $converti = null;

                if ($bOrig === 'photo' && !empty($act['temperature'])) {
                    // Produits frais : photo avec température -> Température avec photo.
                    $converti = [
                        'id' => $bId,
                        'type' => 'mesure',
                        'libelle' => $libelle ?: 'Température',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => ['seuil_max' => 4, 'photo_obligatoire' => true],
                    ];
                } elseif ($bOrig === 'photo') {
                    $converti = [
                        'id' => $bId,
                        'type' => 'photo',
                        'libelle' => $libelle ?: 'Photo',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => ['nombre' => 1],
                    ];
                } elseif ($bOrig === 'scelles') {
                    // Pharmacie : scellés -> case à cocher.
                    $converti = [
                        'id' => $bId,
                        'type' => 'case',
                        'libelle' => $libelle ?: 'Scellés vérifiés',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => [],
                    ];
                } elseif ($bOrig === 'case') {
                    $converti = [
                        'id' => $bId,
                        'type' => 'case',
                        'libelle' => $libelle ?: 'Vérification effectuée',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => [],
                    ];
                } elseif ($bOrig === 'choix') {
                    $options = [];
                    $optMap = [];
                    foreach (array_slice(is_array($act['options'] ?? null) ? $act['options'] : [], 0, 8) as $oIdx => $opt) {
                        $oLbl = mb_substr(trim((string) ($opt['libelle'] ?? '')), 0, 40, 'UTF-8');
                        if ($oLbl === '') {
                            continue;
                        }
                        $oId = 'o' . ($oIdx + 1);
                        $options[] = ['id' => $oId, 'label' => $oLbl];
                        $optMap[(string) ($opt['code'] ?? '')] = $oId;
                    }
                    if (count($options) >= 2) {
                        $converti = [
                            'id' => $bId,
                            'type' => 'choix',
                            'libelle' => $libelle ?: 'Choix',
                            'obligatoire' => $oblig,
                            'visible_fiche' => true,
                            'si' => $si,
                            'reglages' => ['options' => $options],
                        ];
                        $mapChoix[$codeEtapeOrig . ':' . $aCode] = [
                            'bloc_id' => $bId,
                            'options' => $optMap,
                            'a_si' => $si !== null,
                        ];
                    }
                } elseif ($bOrig === 'texte') {
                    $converti = [
                        'id' => $bId,
                        'type' => 'texte',
                        'libelle' => $libelle ?: 'Précision',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => ['exemple' => ''],
                    ];
                } elseif ($bOrig === 'mesure') {
                    $converti = [
                        'id' => $bId,
                        'type' => 'mesure',
                        'libelle' => $libelle ?: 'Température',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => [
                            'seuil_max' => isset($act['seuil_max']) ? round(max(-40.0, min(25.0, (float) $act['seuil_max'])), 1) : 4.0,
                            'photo_obligatoire' => !empty($act['photo_obligatoire']),
                        ],
                    ];
                } elseif ($bOrig === 'compteur_liste') {
                    $lignes = [];
                    foreach (array_slice(is_array($act['articles'] ?? null) ? $act['articles'] : [], 0, 12) as $lIdx => $art) {
                        if (isset($art['actif']) && !$art['actif']) {
                            continue;
                        }
                        $lLbl = mb_substr(trim((string) ($art['libelle'] ?? '')), 0, 40, 'UTF-8');
                        if ($lLbl !== '') {
                            $lignes[] = ['id' => 'l' . ($lIdx + 1), 'label' => $lLbl];
                        }
                    }
                    if ($lignes !== []) {
                        $converti = [
                            'id' => $bId,
                            'type' => 'compteur',
                            'libelle' => $libelle ?: 'Compteur',
                            'obligatoire' => $oblig,
                            'visible_fiche' => true,
                            'si' => $si,
                            'reglages' => ['lignes' => $lignes, 'colonnes' => ['Livré', 'Repris'], 'max' => 99],
                        ];
                    }
                } elseif ($bOrig === 'liste_bl_modifiable' && empty($uniquesVus['liste_bl_modifiable'])) {
                    $uniquesVus['liste_bl_modifiable'] = true;
                    $converti = [
                        'id' => $bId,
                        'type' => 'liste_bl_modifiable',
                        'libelle' => $libelle ?: 'Bon de livraison',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => [],
                    ];
                } elseif ($bOrig === 'scan_unites' && empty($uniquesVus['scan_unites'])) {
                    $uniquesVus['scan_unites'] = true;
                    $converti = [
                        'id' => $bId,
                        'type' => 'scan_unites',
                        'libelle' => $libelle ?: 'Scan des unités',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => [],
                    ];
                } elseif ($bOrig === 'reserves' && empty($uniquesVus['reserves'])) {
                    $uniquesVus['reserves'] = true;
                    $typesRes = [];
                    foreach (array_slice(is_array($act['types'] ?? null) ? $act['types'] : [], 0, 12) as $t) {
                        $tLbl = mb_substr(trim((string) ($t['libelle'] ?? '')), 0, 40, 'UTF-8');
                        if ($tLbl !== '') {
                            $typesRes[] = $tLbl;
                        }
                    }
                    $converti = [
                        'id' => $bId,
                        'type' => 'reserves',
                        'libelle' => $libelle ?: 'Réserves',
                        'obligatoire' => false,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => [
                            'types' => $typesRes ?: ['Manquant', 'Endommagé', 'Autre'],
                            'photo_obligatoire' => !empty($act['photo_obligatoire']),
                            'description_precise' => !empty($act['description_precise']),
                        ],
                    ];
                } elseif ($bOrig === 'resume' && empty($uniquesVus['resume'])) {
                    $uniquesVus['resume'] = true;
                    $converti = [
                        'id' => $bId,
                        'type' => 'resume',
                        'libelle' => 'Résumé',
                        'obligatoire' => false,
                        'visible_fiche' => true,
                        'si' => null,
                        'reglages' => [],
                    ];
                } elseif ($bOrig === 'signature' && empty($uniquesVus['signature'])) {
                    $uniquesVus['signature'] = true;
                    $nomLbl = 'Nom du destinataire';
                    foreach ($actions as $tAct) {
                        if (($tAct['code'] ?? '') === $signatureNom && !empty($tAct['libelle'])) {
                            $nomLbl = mb_substr(trim((string) $tAct['libelle']), 0, 80, 'UTF-8');
                        }
                    }
                    $converti = [
                        'id' => $bId,
                        'type' => 'signature',
                        'libelle' => 'Signature',
                        'obligatoire' => $oblig,
                        'visible_fiche' => true,
                        'si' => $si,
                        'reglages' => ['libelle_nom' => $nomLbl],
                    ];
                }

                if ($converti !== null && count($blocs) < self::BLOCS_MAX_PAR_ETAPE) {
                    $blocs[] = $converti;
                }
            }

            // Une étape vidée disparaît.
            if ($blocs !== []) {
                $etapesOut[] = [
                    'id' => 'e_' . $prefix . (count($etapesOut) + 1),
                    'nom' => $nomEtape ?: ('Étape ' . (count($etapesOut) + 1)),
                    'blocs' => $blocs,
                ];
            }
        }

        // Garantit au moins 2 étapes et un bloc Résumé dans la dernière.
        if (count($etapesOut) < 2) {
            return self::etapesDeZero($type);
        }
        $etapesOut = array_slice($etapesOut, 0, self::ETAPES_MAX);
        $lastIdx = count($etapesOut) - 1;
        $aResume = false;
        foreach ($etapesOut[$lastIdx]['blocs'] as $b) {
            if ($b['type'] === 'resume') {
                $aResume = true;
            }
        }
        if (!$aResume) {
            array_unshift($etapesOut[$lastIdx]['blocs'], [
                'id' => 'b_' . $prefix . 'res',
                'type' => 'resume',
                'libelle' => 'Résumé',
                'obligatoire' => false,
                'visible_fiche' => true,
                'si' => null,
                'reglages' => [],
            ]);
            $etapesOut[$lastIdx]['blocs'] = array_slice($etapesOut[$lastIdx]['blocs'], 0, self::BLOCS_MAX_PAR_ETAPE);
        }

        return $etapesOut;
    }

    /** @return array<string, mixed> */
    private static function nettoyerMots(mixed $brut): array
    {
        if (!is_array($brut)) {
            throw new \InvalidArgumentException('Section « mots » invalide.');
        }
        self::verifierCles($brut, ['magasin', 'boutique', 'unite'], 'mots');
        $out = [];
        foreach (['magasin', 'boutique'] as $t) {
            $p = $brut[$t] ?? null;
            if (!is_array($p)) {
                throw new \InvalidArgumentException('Type de point « ' . $t . ' » invalide.');
            }
            self::verifierCles($p, ['nom', 'duree'], 'mots.' . $t);
            $nom = self::texte($p['nom'] ?? '', 30);
            $duree = $p['duree'] ?? 10;
            if (!is_int($duree) && !(is_numeric($duree) && (float) $duree == (int) $duree)) {
                throw new \InvalidArgumentException('Durée invalide pour ' . $t . '.');
            }
            $dureeInt = (int) $duree;
            if ($dureeInt < 1 || $dureeInt > 240) {
                throw new \InvalidArgumentException('La durée doit être comprise entre 1 et 240 minutes.');
            }
            $out[$t] = ['nom' => $nom, 'duree' => $dureeInt];
        }
        $u = $brut['unite'] ?? ['singulier' => 'colis', 'pluriel' => 'colis', 'genre' => 'm'];
        if (!is_array($u)) {
            throw new \InvalidArgumentException('Section « unite » invalide.');
        }
        self::verifierCles($u, ['singulier', 'pluriel', 'genre'], 'mots.unite');
        $genre = (string) ($u['genre'] ?? 'm');
        if ($genre !== 'm' && $genre !== 'f') {
            throw new \InvalidArgumentException('Genre d’unité invalide.');
        }
        $out['unite'] = [
            'singulier' => self::texte($u['singulier'] ?? '', 30),
            'pluriel' => self::texte($u['pluriel'] ?? '', 30),
            'genre' => $genre,
        ];

        return $out;
    }

    /** @return list<array{id: string, label: string}> */
    private static function nettoyerMotifsEchec(mixed $brut): array
    {
        if (!is_array($brut) || count($brut) > 10) {
            throw new \InvalidArgumentException('Liste des motifs d’échec invalide (10 maximum).');
        }
        $out = [];
        $vus = [];
        $ids = [];
        foreach (array_values($brut) as $m) {
            if (!is_array($m)) {
                throw new \InvalidArgumentException('Motif d’échec invalide.');
            }
            self::verifierCles($m, ['id', 'label'], 'motifs_echec');
            $label = self::texte($m['label'] ?? '', 60);
            if ($label === '') {
                continue;
            }
            $cle = mb_strtolower($label, 'UTF-8');
            if (isset($vus[$cle])) {
                continue;
            }
            $vus[$cle] = true;
            $id = is_string($m['id'] ?? null) ? trim($m['id']) : '';
            if ($cle === 'autre' || $id === 'other') {
                $id = 'other';
                $label = 'Autre';
            } elseif (preg_match('/^[a-z0-9_]{1,40}$/', $id) !== 1 || isset($ids[$id])) {
                $id = 'm_' . (count($out) + 1);
            }
            $ids[$id] = true;
            $out[] = ['id' => $id, 'label' => $label];
        }
        if (!isset($ids['other'])) {
            $out[] = ['id' => 'other', 'label' => 'Autre'];
        }
        if (count($out) > 10) {
            throw new \InvalidArgumentException('Dix motifs d’échec au maximum.');
        }

        return $out;
    }

    /** @return list<array<string, mixed>> */
    private static function nettoyerEtapes(mixed $brut): array
    {
        if (!is_array($brut) || count($brut) > self::ETAPES_MAX) {
            throw new \InvalidArgumentException('Six étapes au maximum par type de point.');
        }
        $out = [];
        $idsEtapes = [];
        $idsBlocs = [];
        foreach (array_values($brut) as $idx => $etape) {
            if (!is_array($etape)) {
                throw new \InvalidArgumentException('Étape invalide.');
            }
            self::verifierCles($etape, self::CLES_ETAPE, 'etape');
            $eId = is_string($etape['id'] ?? null) && preg_match('/^[a-zA-Z0-9_-]{1,32}$/', $etape['id']) === 1
                ? $etape['id'] : ('e_' . ($idx + 1));
            if (isset($idsEtapes[$eId])) {
                throw new \InvalidArgumentException('Identifiant d’étape en double : ' . $eId);
            }
            $idsEtapes[$eId] = true;
            $nom = self::texte($etape['nom'] ?? '', 20);
            $blocsBruts = $etape['blocs'] ?? [];
            if (!is_array($blocsBruts) || count($blocsBruts) > self::BLOCS_MAX_PAR_ETAPE) {
                throw new \InvalidArgumentException('Huit blocs au maximum par étape.');
            }
            $blocs = [];
            foreach (array_values($blocsBruts) as $b) {
                $propre = self::nettoyerBloc($b, $idsBlocs);
                $idsBlocs[$propre['id']] = true;
                $blocs[] = $propre;
            }
            $out[] = ['id' => $eId, 'nom' => $nom, 'blocs' => $blocs];
        }

        return $out;
    }

    /**
     * @param array<string, bool> $idsBlocs
     * @return array<string, mixed>
     */
    private static function nettoyerBloc(mixed $brut, array $idsBlocs): array
    {
        if (!is_array($brut)) {
            throw new \InvalidArgumentException('Bloc invalide.');
        }
        self::verifierCles($brut, self::CLES_BLOC, 'bloc');
        $type = is_string($brut['type'] ?? null) ? $brut['type'] : '';
        if (!in_array($type, Personnalise::TYPES_BLOCS, true)) {
            throw new \InvalidArgumentException('Type de bloc inconnu : ' . $type);
        }
        $id = is_string($brut['id'] ?? null) && preg_match('/^[a-zA-Z0-9_-]{1,32}$/', $brut['id']) === 1 ? $brut['id'] : '';
        if ($id === '' || isset($idsBlocs[$id])) {
            throw new \InvalidArgumentException('Identifiant de bloc manquant ou en double.');
        }
        $libelle = self::texte($brut['libelle'] ?? '', 80);
        $obligatoire = !empty($brut['obligatoire']);
        $visibleFiche = array_key_exists('visible_fiche', $brut) ? (bool) $brut['visible_fiche'] : true;

        $si = null;
        if (($brut['si'] ?? null) !== null) {
            if (!is_array($brut['si'])) {
                throw new \InvalidArgumentException('Condition « si » invalide.');
            }
            self::verifierCles($brut['si'], ['bloc_id', 'valeurs'], 'si');
            $cible = is_string($brut['si']['bloc_id'] ?? null) ? trim($brut['si']['bloc_id']) : '';
            $vals = is_array($brut['si']['valeurs'] ?? null)
                ? array_values(array_unique(array_filter(array_map('strval', $brut['si']['valeurs']), static fn (string $v): bool => $v !== '')))
                : [];
            if ($cible !== '' && $vals !== []) {
                $si = ['bloc_id' => $cible, 'valeurs' => $vals];
            }
        }

        $reglagesBruts = $brut['reglages'] ?? [];
        if (!is_array($reglagesBruts)) {
            throw new \InvalidArgumentException('Réglages de bloc invalides.');
        }
        $reglages = self::nettoyerReglages($type, $reglagesBruts);

        return [
            'id' => $id,
            'type' => $type,
            'libelle' => $libelle,
            'obligatoire' => $obligatoire,
            'visible_fiche' => $visibleFiche,
            'si' => $si,
            'reglages' => $reglages,
        ];
    }

    /**
     * @param array<string, mixed> $reg
     * @return array<string, mixed>
     */
    private static function nettoyerReglages(string $type, array $reg): array
    {
        if ($type === 'photo') {
            self::verifierCles($reg, ['nombre'], 'reglages.photo');
            $n = (int) ($reg['nombre'] ?? 1);
            if ($n < 1 || $n > 4) {
                throw new \InvalidArgumentException('Nombre de photos autorisé : 1 à 4.');
            }

            return ['nombre' => $n];
        }
        if ($type === 'choix') {
            self::verifierCles($reg, ['options'], 'reglages.choix');
            $opts = $reg['options'] ?? [];
            if (!is_array($opts) || count($opts) > 8) {
                throw new \InvalidArgumentException('Huit réponses au maximum par choix.');
            }
            $propres = [];
            foreach (array_values($opts) as $idx => $o) {
                if (!is_array($o)) {
                    throw new \InvalidArgumentException('Option de choix invalide.');
                }
                self::verifierCles($o, ['id', 'label'], 'reglages.choix.options');
                $oId = is_string($o['id'] ?? null) && preg_match('/^o[1-9][0-9]*$/', $o['id']) === 1 ? $o['id'] : ('o' . ($idx + 1));
                $propres[] = ['id' => $oId, 'label' => self::texte($o['label'] ?? '', 40)];
            }

            return ['options' => $propres];
        }
        if ($type === 'texte') {
            self::verifierCles($reg, ['exemple'], 'reglages.texte');

            return ['exemple' => self::texte($reg['exemple'] ?? '', 60)];
        }
        if ($type === 'mesure') {
            self::verifierCles($reg, ['seuil_max', 'photo_obligatoire'], 'reglages.mesure');
            $seuil = $reg['seuil_max'] ?? 4;
            if (!is_numeric($seuil) || (float) $seuil < -40 || (float) $seuil > 25) {
                throw new \InvalidArgumentException('Le seuil maximal doit être compris entre −40 et 25 °C.');
            }

            return ['seuil_max' => round((float) $seuil, 1), 'photo_obligatoire' => !empty($reg['photo_obligatoire'])];
        }
        if ($type === 'compteur') {
            self::verifierCles($reg, ['lignes', 'colonnes', 'max'], 'reglages.compteur');
            $lignes = $reg['lignes'] ?? [];
            if (!is_array($lignes) || count($lignes) > 12) {
                throw new \InvalidArgumentException('Douze lignes au maximum par compteur.');
            }
            $lPropres = [];
            foreach (array_values($lignes) as $idx => $l) {
                if (!is_array($l)) {
                    throw new \InvalidArgumentException('Ligne de compteur invalide.');
                }
                self::verifierCles($l, ['id', 'label'], 'reglages.compteur.lignes');
                $lId = is_string($l['id'] ?? null) && preg_match('/^[a-z0-9_]{1,24}$/', $l['id']) === 1 ? $l['id'] : ('l' . ($idx + 1));
                $lPropres[] = ['id' => $lId, 'label' => self::texte($l['label'] ?? '', 40)];
            }
            $cols = $reg['colonnes'] ?? ['Quantité'];
            if (!is_array($cols) || count($cols) < 1 || count($cols) > 2) {
                throw new \InvalidArgumentException('Une ou deux colonnes par compteur.');
            }
            $cPropres = array_map(static fn (mixed $c): string => self::texte($c, 24), array_values($cols));
            $max = (int) ($reg['max'] ?? 99);
            if ($max < 1 || $max > 999) {
                throw new \InvalidArgumentException('Le maximum du compteur doit être compris entre 1 et 999.');
            }

            return ['lignes' => $lPropres, 'colonnes' => $cPropres, 'max' => $max];
        }
        if ($type === 'reserves') {
            self::verifierCles($reg, ['types', 'photo_obligatoire', 'description_precise'], 'reglages.reserves');
            $types = $reg['types'] ?? [];
            if (!is_array($types) || count($types) > 12) {
                throw new \InvalidArgumentException('Douze types de réserve au maximum.');
            }
            $tPropres = [];
            foreach (array_values($types) as $t) {
                $propre = self::texte($t, 40);
                if ($propre !== '') {
                    $tPropres[] = $propre;
                }
            }

            return [
                'types' => $tPropres,
                'photo_obligatoire' => !empty($reg['photo_obligatoire']),
                'description_precise' => !empty($reg['description_precise']),
            ];
        }
        if ($type === 'signature') {
            self::verifierCles($reg, ['libelle_nom'], 'reglages.signature');

            return ['libelle_nom' => self::texte($reg['libelle_nom'] ?? '', 80)];
        }
        if ($reg !== []) {
            self::verifierCles($reg, [], 'reglages.' . $type);
        }

        return [];
    }

    /**
     * @param array<mixed> $obj
     * @param list<string> $autorisees
     */
    private static function verifierCles(array $obj, array $autorisees, string $contexte): void
    {
        foreach (array_keys($obj) as $cle) {
            if (!is_string($cle) || !in_array($cle, $autorisees, true)) {
                throw new \InvalidArgumentException('Clé inconnue dans ' . $contexte . ' : ' . (string) $cle);
            }
        }
    }

    private static function texte(mixed $valeur, int $max): string
    {
        if (!is_string($valeur)) {
            return '';
        }
        $propre = trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', $valeur));

        return mb_substr($propre, 0, $max, 'UTF-8');
    }
}
