<?php
declare(strict_types=1);

namespace PrimeLogistics\Security;

/**
 * Contrôle des droits côté serveur : table action → rôles autorisés, et liste
 * des actions qui écrivent (jeton CSRF exigé). Vérifié sur chaque requête
 * authentifiée par la garde de public/api/index.php.
 */
final class Roles
{
    public const TOUS = ['admin', 'dispatcher', 'chauffeur'];
    public const ENCADREMENT = ['admin', 'dispatcher'];

    /** @var array<string, list<string>> */
    public const ACTIONS = [
        'places.list' => self::ENCADREMENT,
        'places.save' => self::ENCADREMENT,
        'places.archive' => self::ENCADREMENT,
        'tourtypes.list' => self::ENCADREMENT,
        'tourtypes.stats' => self::ENCADREMENT,
        'tourtypes.save' => self::ENCADREMENT,
        'tourtypes.move_places' => self::ENCADREMENT,
        'tourtypes.delete' => self::ENCADREMENT,
        'planning.week' => self::ENCADREMENT,
        'planning.assign' => self::ENCADREMENT,
        'planning.unassign' => self::ENCADREMENT,
        'planning.copy_previous_week' => self::ENCADREMENT,
        // V1.3.2 : calendrier du chauffeur, ses propres affectations (lecture seule).
        'planning.mine' => ['chauffeur'],
        'tours.today' => self::TOUS,
        'tours.sync' => self::TOUS,
        // V1.3 suivi en direct : position de sa propre tournée, lecture encadrement.
        'tours.position' => self::TOUS,
        'live.today' => self::ENCADREMENT,
        // Tracé routier des tronçons (OSRM, lecture seule) : cartes de toute l'application.
        'route.legs' => self::TOUS,
        'history.list' => self::TOUS,
        'users.list' => ['admin'],
        'users.create' => ['admin'],
        'users.update' => ['admin'],
        'users.reset_password' => ['admin'],
        'users.deactivate' => ['admin'],
        'settings.company.save' => self::ENCADREMENT,
        // V1.3.1 : répartition automatique (admin et dispatcher).
        'repartition.disponibles' => self::ENCADREMENT,
        'repartition.calculer' => self::ENCADREMENT,
        'repartition.evaluer' => self::ENCADREMENT,
        'repartition.affecter' => self::ENCADREMENT,
        // Actions M6 : import du téléphone, réservé à l'encadrement.
        'migration.import_device' => self::ENCADREMENT,
    ];

    /** Actions qui écrivent : jeton CSRF exigé dans X-CSRF-Token. */
    public const ECRITURE = [
        'auth.password',
        'auth.apercu.start',
        'auth.apercu.stop',
        'places.save',
        'places.archive',
        'tourtypes.save',
        'tourtypes.move_places',
        'tourtypes.delete',
        'planning.assign',
        'planning.unassign',
        'planning.copy_previous_week',
        'tours.sync',
        'tours.position',
        'users.create',
        'users.update',
        'users.reset_password',
        'users.deactivate',
        'settings.company.save',
        'repartition.disponibles',
        'repartition.calculer',
        'repartition.evaluer',
        'repartition.affecter',
        'migration.import_device',
    ];

    public static function permis(string $action, string $role): bool
    {
        $roles = self::ACTIONS[$action] ?? null;
        if ($roles === null) {
            return true; // action hors carte : la garde de session s'applique seule
        }

        return in_array($role, $roles, true);
    }

    public static function ecrit(string $action): bool
    {
        return in_array($action, self::ECRITURE, true);
    }
}
