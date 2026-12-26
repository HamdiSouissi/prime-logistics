<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * Moteur serveur d'évaluation des obligations d'un protocole de livraison (V1.4).
 */
final class MoteurProtocole
{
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

        $contexte = new Blocs\Contexte($lignes, $arretsTournee, $mediasDeclares, $unites, $reponses);
        $manquantes = [];
        $repEtape = is_array($reponses[$etape] ?? null) ? $reponses[$etape] : [];

        foreach ($etapeDef['actions'] ?? [] as $action) {
            // Une mesure à zone facultative est quand même jugée (voir Mesure).
            // Un bon de livraison facultatif est aussi jugé (vide il passe, mais tout écart exige un motif).
            $toujoursJuge = (($action['bloc'] ?? '') === 'mesure' && isset($action['zone']))
                || ($action['bloc'] ?? '') === 'liste_bl_modifiable';
            if ((empty($action['obligatoire']) && !$toujoursJuge) || !self::actionApplicable($action, $reponses)) {
                continue;
            }
            $code = (string) ($action['code'] ?? '');
            $bloc = (string) ($action['bloc'] ?? '');
            $val = is_array($repEtape[$code] ?? null) ? $repEtape[$code] : [];

            // Un bloc inconnu d'une version plus récente ne peut pas être jugé satisfait.
            $classe = Blocs\Registre::classe($bloc);
            if ($classe === null || !$classe::satisfait($action, $val, $contexte)) {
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
