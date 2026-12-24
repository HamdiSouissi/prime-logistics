<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Forfaits;

use PrimeLogistics\Security\Roles;

/**
 * Garde de l'API après rôles et CSRF : fonction du forfait, lecture seule,
 * entreprise désactivée. Règle : aucune donnée d'une tournée commencée n'est
 * jamais refusée (le téléphone abandonne un envoi qui reçoit une réponse 4xx).
 */
final class GardeForfait
{
    /** Envois de terrain : jamais refusés à cause du forfait, d'une date ou d'une désactivation. */
    private const TERRAIN = [
        'tours.sync', 'tours.position', 'chargement.enregistrer', 'livraison.enregistrer',
        'livraison.verrouiller', 'medias.upload', 'compte.domicile', 'signalements.envoyer', 'unites.rendre',
    ];
    /** Envois du chauffeur gardés dans la file du téléphone : même protection. */
    private const TERRAIN_CHAUFFEUR = ['affectations.reorder', 'affectations.reorder.reset', 'produits.save'];
    /** Lectures dont une tournée commencée a encore besoin après un changement de forfait. */
    private const LECTURES_TOURNEE = ['livraison.preparation', 'produits.catalogue', 'unites.tournee', 'consignes.tournee'];
    private const LECTURE_SEULE_AUSSI = [
        'optimize', 'scan_address', 'parse-addresses', 'summary', 'import', 'import.localiser', 'stats.recommandations',
    ];
    private const TOUJOURS_PREFIXES = ['auth.', 'push.', 'forfait.', 'facture.', 'entreprise.', 'proprio.'];
    private const TOUJOURS = ['compte.domicile', 'client.erreur', 'notifications.read', 'users.deactivate', 'users.reset_password'];

    /**
     * @return array{code: string, message: string, details: array<string, mixed>}|null  null = autorisé
     */
    public static function verifier(\PDO $pdo, array $session, string $action): ?array
    {
        $role = (string) $session['utilisateur']['role'];
        $chauffeur = $role === 'chauffeur';
        if (in_array($action, self::TERRAIN, true) || ($chauffeur && in_array($action, self::TERRAIN_CHAUFFEUR, true))) {
            return null;
        }

        $ligne = $session['forfaitLigne'] ?? ForfaitService::ligneInterne((string) $session['entreprise_id']);
        $statut = ForfaitService::statut($ligne);
        $tourEnCours = null;
        $tour = static function () use (&$tourEnCours, $pdo, $session): bool {
            return $tourEnCours ??= (new ForfaitService($pdo))->tourEnCours(
                (string) $session['entreprise_id'],
                (string) $session['utilisateur']['id']
            );
        };

        if ($statut === 'desactivee') {
            if (str_starts_with($action, 'auth.') || $action === 'client.erreur') {
                return null;
            }
            if ($role === 'admin' && (str_starts_with($action, 'forfait.') || str_starts_with($action, 'facture.'))) {
                return null;
            }
            // Un chauffeur qui a une tournée commencée la termine normalement.
            if ($chauffeur && (!Roles::ecrit($action) || $action === 'optimize') && $tour()) {
                return null;
            }

            return [
                'code' => 'ENTREPRISE_DESACTIVEE',
                'message' => 'L’accès de votre entreprise est désactivé.',
                'details' => [],
            ];
        }

        $forfait = (string) ($ligne['forfait'] ?? 'interne');
        $fonction = CatalogueForfaits::fonctionPourAction($action);
        if ($fonction !== null && !CatalogueForfaits::aFonction($forfait, $fonction)
            && !($chauffeur && in_array($action, self::LECTURES_TOURNEE, true) && $tour())
        ) {
            $requis = CatalogueForfaits::forfaitRequis($fonction);

            return [
                'code' => 'FORFAIT_FONCTION',
                'message' => 'Cette fonction demande le forfait ' . CatalogueForfaits::nom($requis) . '.',
                'details' => ['fonction' => $fonction, 'forfait' => $requis],
            ];
        }

        if ($statut === 'lecture_seule'
            && (Roles::ecrit($action) || in_array($action, self::LECTURE_SEULE_AUSSI, true))
            && !self::toujoursPermis($action)
            && !($action === 'optimize' && $chauffeur && $tour())
        ) {
            return [
                'code' => 'FORFAIT_LECTURE_SEULE',
                'message' => 'Essai terminé : consultation et export seulement.',
                'details' => [],
            ];
        }

        return null;
    }

    private static function toujoursPermis(string $action): bool
    {
        if (in_array($action, self::TOUJOURS, true)) {
            return true;
        }
        foreach (self::TOUJOURS_PREFIXES as $prefixe) {
            if (str_starts_with($action, $prefixe)) {
                return true;
            }
        }

        return false;
    }
}
