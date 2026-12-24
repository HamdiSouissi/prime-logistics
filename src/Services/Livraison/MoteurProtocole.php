<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * Moteur serveur d'évaluation des obligations d'un protocole de livraison (V1.4).
 */
final class MoteurProtocole
{
    private const STATUTS_FINAUX = ['livre', 'refuse', 'avarie', 'retour'];

    /**
     * Une action conditionnée (« si ») ne s'applique que pour les valeurs prévues du choix visé.
     *
     * @param array<string, mixed> $action
     * @param array<string, array<string, mixed>> $reponses
     */
    public static function actionApplicable(array $action, array $reponses): bool
    {
        $si = $action['si'] ?? null;
        if (!is_array($si)) {
            return true;
        }
        $valeur = $reponses[(string) ($si['etape'] ?? '')][(string) ($si['action'] ?? '')]['valeur'] ?? null;

        return is_string($valeur) && in_array($valeur, (array) ($si['valeurs'] ?? []), true);
    }

    /**
     * Vérifie si toutes les actions obligatoires d'une étape sont satisfaites.
     *
     * @param array<string, mixed> $def
     * @param array<string, array<string, mixed>> $reponses Indexées par [etape][action]
     * @param list<array<string, mixed>> $lignes
     * @param list<string> $arretsTournee Identifiants des arrêts de la tournée (pour compteur_par_point)
     * @param array<string, bool> $mediasDeclares Ensemble des media_id déclarés en base (facultatif)
     */
    public static function obligationsSatisfaites(
        array $def,
        string $etape,
        array $reponses,
        array $lignes,
        array $arretsTournee = [],
        ?array $mediasDeclares = null,
        array $unites = []
    ): bool {
        return self::actionsManquantesEtape($def, $etape, $reponses, $lignes, $arretsTournee, $mediasDeclares, $unites) === [];
    }

    /**
     * Retourne la liste des actions obligatoires non satisfaites pour une étape.
     *
     * @param array<string, mixed> $def
     * @param array<string, array<string, mixed>> $reponses
     * @param list<array<string, mixed>> $lignes
     * @param list<string> $arretsTournee
     * @param array<string, bool> $mediasDeclares
     * @return list<array{etape: string, action: string}>
     */
    public static function actionsManquantesEtape(
        array $def,
        string $etape,
        array $reponses,
        array $lignes,
        array $arretsTournee = [],
        ?array $mediasDeclares = null,
        array $unites = []
    ): array {
        $etapeDef = self::trouverEtape($def, $etape);
        if ($etapeDef === null) {
            return [];
        }

        $manquantes = [];
        $repEtape = is_array($reponses[$etape] ?? null) ? $reponses[$etape] : [];

        foreach ($etapeDef['actions'] ?? [] as $action) {
            if (empty($action['obligatoire']) || !self::actionApplicable($action, $reponses)) {
                continue;
            }
            $code = (string) ($action['code'] ?? '');
            $bloc = (string) ($action['bloc'] ?? '');
            $val = is_array($repEtape[$code] ?? null) ? $repEtape[$code] : [];

            if (!self::actionSatisfaite($bloc, $action, $val, $lignes, $arretsTournee, $mediasDeclares, $unites)) {
                $manquantes[] = ['etape' => $etape, 'action' => $code];
            }
        }

        return $manquantes;
    }

    /**
     * Vérifie si la livraison peut être verrouillée et retourne les éventuels manquements.
     *
     * @param array<string, mixed> $def
     * @param list<string> $etapesValidees
     * @param array<string, array<string, mixed>> $reponses
     * @param list<array<string, mixed>> $lignes
     * @param list<string> $arretsTournee
     * @param array<string, bool> $mediasDeclares
     * @return array{ok: bool, manquantes: list<array{etape: string, action: string}>}
     */
    public static function verifierVerrouillage(
        array $def,
        array $etapesValidees,
        array $reponses,
        array $lignes,
        array $arretsTournee = [],
        ?array $mediasDeclares = null,
        array $unites = []
    ): array {
        $manquantes = [];
        $valideesSet = array_flip($etapesValidees);

        foreach ($def['etapes'] ?? [] as $etape) {
            $code = (string) ($etape['code'] ?? '');
            $regle = (string) ($etape['regle'] ?? '');

            $manqEtape = self::actionsManquantesEtape($def, $code, $reponses, $lignes, $arretsTournee, $mediasDeclares, $unites);
            foreach ($manqEtape as $m) {
                $manquantes[] = $m;
            }

            // Toutes les étapes hors clôture doivent déjà être validées ;
            // la clôture peut être soit déjà validée soit en cours de validation par verrouiller.
            if ($regle !== 'cloture' && !isset($valideesSet[$code]) && $manqEtape === []) {
                $manquantes[] = ['etape' => $code, 'action' => '_validation_etape'];
            }
        }

        return [
            'ok' => $manquantes === [],
            'manquantes' => $manquantes,
        ];
    }

    /**
     * @param array<string, mixed> $def
     * @param list<string> $etapesValidees
     * @param array<string, array<string, mixed>> $reponses
     * @param list<array<string, mixed>> $lignes
     * @param list<string> $arretsTournee
     * @param array<string, bool> $mediasDeclares
     */
    public static function peutVerrouiller(
        array $def,
        array $etapesValidees,
        array $reponses,
        array $lignes,
        array $arretsTournee = [],
        ?array $mediasDeclares = null,
        array $unites = []
    ): bool {
        return self::verifierVerrouillage($def, $etapesValidees, $reponses, $lignes, $arretsTournee, $mediasDeclares, $unites)['ok'];
    }

    /**
     * @param array<string, mixed> $action
     * @param array<string, mixed> $val
     * @param list<array<string, mixed>> $lignes
     * @param list<string> $arretsTournee
     * @param array<string, bool> $mediasDeclares
     */
    private static function actionSatisfaite(
        string $bloc,
        array $action,
        array $val,
        array $lignes,
        array $arretsTournee,
        ?array $mediasDeclares,
        array $unites
    ): bool {
        switch ($bloc) {
            case 'photo':
            case 'signature':
                $mediaId = is_string($val['media_id'] ?? null) ? trim($val['media_id']) : '';
                if ($mediaId === '') {
                    return false;
                }

                return $mediasDeclares === null || isset($mediasDeclares[$mediaId]);

            case 'compteur_par_point':
                $min = (int) ($action['min'] ?? 0);
                if ($arretsTournee === []) {
                    return false;
                }
                foreach ($arretsTournee as $arretId) {
                    if (!array_key_exists($arretId, $val) || !is_numeric($val[$arretId])) {
                        return false;
                    }
                    if ((int) $val[$arretId] < $min) {
                        return false;
                    }
                }

                return true;

            case 'saisie_produits':
                if (($val['aucun'] ?? false) === true) {
                    return true;
                }
                foreach ($lignes as $l) {
                    if (($l['type'] ?? null) === 'perime') {
                        return true;
                    }
                }

                return false;

            case 'liste_bl_modifiable':
                $nbBl = 0;
                foreach ($lignes as $l) {
                    if (($l['type'] ?? null) !== 'bl') {
                        continue;
                    }
                    $nbBl++;
                    $qteInit = $l['qte_initiale'] ?? null;
                    $qteFin = (int) ($l['qte_finale'] ?? 0);
                    if ($qteInit !== null && $qteFin !== (int) $qteInit) {
                        $motif = trim((string) ($l['motif'] ?? ''));
                        if ($motif === '') {
                            return false;
                        }
                        if ($motif === 'Autre' && trim((string) ($l['note'] ?? '')) === '') {
                            return false;
                        }
                    }
                }

                return $nbBl > 0;

            case 'texte':
                return trim((string) ($val['texte'] ?? '')) !== '';

            case 'choix':
                return in_array($val['valeur'] ?? null, array_column((array) ($action['options'] ?? []), 'code'), true);

            case 'scan_unites':
                // Remise : un colis remis mais ignoré par le serveur ne bloque jamais la preuve.
                if (($action['mode'] ?? '') !== 'chargement' && !empty($val['ignorees'])) {
                    return true;
                }

                return self::unitesSatisfaites((string) ($action['mode'] ?? ''), $unites);

            case 'resume':
            default:
                return true;
        }
    }

    /**
     * Chargement : tout est pointé. Remise : au moins une unité remise et toutes traitées.
     *
     * @param list<array<string, mixed>> $unites
     */
    private static function unitesSatisfaites(string $mode, array $unites): bool
    {
        if ($mode === 'chargement') {
            foreach ($unites as $u) {
                if (($u['statut'] ?? null) === 'attendu') {
                    return false;
                }
            }

            return true;
        }
        $remises = 0;
        foreach ($unites as $u) {
            $statut = (string) ($u['statut'] ?? '');
            if ($statut === 'manquant') {
                continue;
            }
            if (!in_array($statut, self::STATUTS_FINAUX, true)) {
                return false;
            }
            if (($statut === 'refuse' || $statut === 'avarie')
                && trim((string) ($u['motif'] ?? '')) === '' && trim((string) ($u['note'] ?? '')) === '') {
                return false;
            }
            if ($statut === 'livre') {
                $remises++;
            }
        }

        return $remises > 0;
    }

    /** @param array<string, mixed> $def */
    private static function trouverEtape(array $def, string $code): ?array
    {
        foreach ($def['etapes'] ?? [] as $etape) {
            if (($etape['code'] ?? null) === $code) {
                return $etape;
            }
        }

        return null;
    }
}
