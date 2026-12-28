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
    public const PREPARATION = ['admin', 'dispatcher', 'preparateur'];
    public const CATALOGUE = ['admin', 'dispatcher', 'preparateur', 'chauffeur'];
    private const SESSION_BASE = ['admin', 'dispatcher', 'chauffeur', 'preparateur'];

    /**
     * Actions sans session (garde sautée) : santé, connexion, déconnexion.
     * Elles restent soumises à OriginGuard et au RateLimiter.
     */
    public const PUBLIQUES = [
        'ping', 'auth.login', 'auth.logout',
        // V1.7 : inscription et mot de passe oublié.
        'inscription.etat', 'inscription.siren', 'inscription.adresse', 'inscription.envoyer', 'inscription.renvoyer', 'inscription.valider', 'auth.mdp.demander', 'auth.mdp.lien', 'auth.mdp.changer',
    ];

    /**
     * Audit SEC-04 : TOUTE action routée doit figurer ici. Une action absente
     * est refusée (fail-closed) — un oubli lors d'un ajout de route ne peut
     * plus exposer une action d'administration aux chauffeurs.
     *
     * @var array<string, list<string>>
     */
    public const ACTIONS = [
        // Compte et session (public/api/index.php). Pour « Voir en tant que »,
        // le rôle réellement connecté est vérifié dans le gestionnaire.
        'ping' => self::SESSION_BASE,
        'auth.login' => self::SESSION_BASE,
        'auth.logout' => self::SESSION_BASE,
        'auth.me' => self::SESSION_BASE,
        'auth.password' => self::SESSION_BASE,
        'inscription.etat' => self::SESSION_BASE,
        'inscription.siren' => self::SESSION_BASE,
        'inscription.adresse' => self::SESSION_BASE,
        'inscription.envoyer' => self::SESSION_BASE,
        'inscription.renvoyer' => self::SESSION_BASE,
        'inscription.valider' => self::SESSION_BASE,
        'auth.mdp.demander' => self::SESSION_BASE,
        'auth.mdp.lien' => self::SESSION_BASE,
        'auth.mdp.changer' => self::SESSION_BASE,
        'compte.domicile' => self::TOUS,
        'auth.apercu.comptes' => self::TOUS,
        'auth.apercu.start' => self::TOUS,
        'auth.apercu.stop' => self::TOUS,
        // Géographie, routage et IA (proxys serveur : clés jamais exposées).
        'geocode' => self::TOUS,
        'reverse-geocode' => self::TOUS,
        'autocomplete' => self::TOUS,
        'search_addresses' => self::TOUS,
        'resolve_address' => self::TOUS,
        'scan_address' => self::TOUS,
        'optimize' => self::TOUS,
        'predict' => self::TOUS,
        'route' => self::TOUS,
        'parse-addresses' => self::TOUS,
        'summary' => self::TOUS,
        // Import / export de fichiers de tournées (mise en forme côté serveur).
        'import' => self::TOUS,
        'import.localiser' => self::TOUS,
        'model' => self::TOUS,
        'export' => self::TOUS,
        // Remontée des erreurs JS du navigateur (journal serveur uniquement).
        'client.erreur' => self::SESSION_BASE,
        'places.list' => self::ENCADREMENT,
        'places.usage' => self::ENCADREMENT,
        'places.save' => self::ENCADREMENT,
        'places.type' => self::ENCADREMENT,
        'places.import' => self::ENCADREMENT,
        'places.archive' => self::ENCADREMENT,
        'places.delete' => self::ENCADREMENT,
        'tourtypes.list' => self::ENCADREMENT,
        'tourtypes.get' => self::ENCADREMENT,
        'tourtypes.stats' => self::ENCADREMENT,
        'stats.apercu' => self::ENCADREMENT,
        'stats.tournees' => self::ENCADREMENT,
        'stats.chauffeurs' => self::ENCADREMENT,
        'stats.magasins' => self::ENCADREMENT,
        'stats.produits' => self::ENCADREMENT,
        'stats.recommandations' => self::ENCADREMENT,
        'stats.reco.ignorer' => self::ENCADREMENT,
        'tourtypes.save' => self::ENCADREMENT,
        'tourtypes.move_places' => self::ENCADREMENT,
        'tourtypes.delete' => self::ENCADREMENT,
        'planning.week' => self::ENCADREMENT,
        'planning.verifier' => self::ENCADREMENT,
        'planning.problemes' => self::ENCADREMENT,
        'planning.ignorer_probleme' => self::ENCADREMENT,
        'planning.assign' => self::ENCADREMENT,
        'planning.modifier' => self::ENCADREMENT,
        'planning.unassign' => self::ENCADREMENT,
        'planning.exclure' => self::ENCADREMENT,
        'planning.retablir' => self::ENCADREMENT,
        'planning.copy_previous_week' => self::ENCADREMENT,
        'bureau.compteurs' => self::ENCADREMENT,
        // V1.3.2 : calendrier du chauffeur, ses propres affectations + réorganisation.
        'planning.mine' => ['chauffeur'],
        'affectations.reorder' => ['chauffeur'],
        'affectations.reorder.reset' => ['chauffeur'],
        'notifications.unread' => ['chauffeur'],
        'notifications.read' => ['chauffeur'],
        'push.cle' => self::SESSION_BASE,
        'push.abonner' => self::SESSION_BASE,
        'push.desabonner' => self::SESSION_BASE,
        'push.diagnostic' => ['admin'],
        'push.test' => self::SESSION_BASE,
        'tours.today' => self::TOUS,
        'tours.sync' => self::TOUS,
        // V1.3.x : réouverture d'une tournée terminée (jamais par le chauffeur).
        'tours.reopen' => self::ENCADREMENT,
        // V1.3 suivi en direct : position de sa propre tournée, lecture encadrement.
        'tours.position' => self::TOUS,
        'live.today' => self::ENCADREMENT,
        'map.infos_jour' => self::ENCADREMENT,
        'meteo.depot' => self::ENCADREMENT,
        'traffic.tile' => self::ENCADREMENT,
        // Tracé routier des tronçons (OSRM, lecture seule) : cartes de toute l'application.
        'route.legs' => self::TOUS,
        'history.list' => self::TOUS,
        // V1.3.x : détail d'une tournée par id (chauffeur : les siennes ; encadrement : toutes).
        'history.detail' => self::TOUS,
        // V1.3.x : page Historique de l'encadrement (filtres, détail, export).
        'historique.tournees' => self::ENCADREMENT,
        'historique.detail' => self::ENCADREMENT,
        // V1.3.x : suppression d'une ou plusieurs tournées depuis l'Historique.
        'historique.supprimer' => self::ENCADREMENT,
        'users.list' => ['admin'],
        'users.create' => ['admin'],
        'users.update' => ['admin'],
        'users.reset_password' => ['admin'],
        'users.deactivate' => ['admin'],
        'users.invitation.renvoyer' => ['admin'],
        // V1.7 : forfait et données de l'entreprise (celle de la session uniquement).
        'forfait.etat' => ['admin', 'dispatcher'],
        'forfait.demarrage.fermer' => ['admin'],
        'forfait.payer' => ['admin'],
        'forfait.changement.apercu' => ['admin'],
        'forfait.changer' => ['admin'],
        'forfait.changement.annuler' => ['admin'],
        'forfait.resilier' => ['admin'],
        'forfait.reprendre' => ['admin'],
        'forfait.portail' => ['admin'],
        'forfait.regler' => ['admin'],
        'facture.liste' => ['admin'],
        'facture.pdf' => ['admin'],
        'facture.email' => ['admin'],
        'proprio.entreprises' => ['admin'],
        'proprio.entreprise' => ['admin'],
        'proprio.entreprise.modifier' => ['admin'],
        'proprio.entreprise.creer' => ['admin'],
        'proprio.entreprise.desactiver' => ['admin'],
        'proprio.entreprise.reactiver' => ['admin'],
        'proprio.stripe.arreter' => ['admin'],
        'proprio.siren' => ['admin'],
        'proprio.essai.prolonger' => ['admin'],
        'proprio.forfait.offrir' => ['admin'],
        'proprio.utilisateurs' => ['admin'],
        'proprio.compte.ajouter' => ['admin'],
        'proprio.compte.lien' => ['admin'],
        'proprio.compte.desactiver' => ['admin'],
        'proprio.compte.reactiver' => ['admin'],
        'proprio.compte.deplacer' => ['admin'],
        'proprio.email.renvoyer' => ['admin'],
        'entreprise.lire' => ['admin'],
        'entreprise.modifier' => ['admin'],
        'settings.company.save' => self::ENCADREMENT,
        // V1.3.1 : répartition automatique (admin et dispatcher).
        'repartition.disponibles' => self::ENCADREMENT,
        'repartition.calculer' => self::ENCADREMENT,
        'repartition.evaluer' => self::ENCADREMENT,
        'repartition.affecter' => self::ENCADREMENT,
        // V1.3.x : tournée libre ponctuelle (admin et dispatcher).
        'tourneelibre.creer' => self::ENCADREMENT,
        'tourneelibre.reutiliser' => self::ENCADREMENT,
        'tourneelibre.renommer' => self::ENCADREMENT,
        'tourneelibre.supprimer' => self::ENCADREMENT,
        // Actions M6 : import du téléphone, réservé à l'encadrement.
        'migration.import_device' => self::ENCADREMENT,
        // V1.4 : livraison & preuves, catalogue produits, préparation.
        'livraison.config' => self::SESSION_BASE,
        'activite.choisir' => ['admin'],
        'protocoles.parametres' => ['admin'],
        'protocoles.parametres.save' => ['admin'],
        'deroule.lire' => ['admin'],
        'deroule.creer' => ['admin'],
        'deroule.enregistrer' => ['admin'],
        'deroule.publier' => ['admin'],
        'deroule.reprendre' => ['admin'],
        'deroule.version' => ['admin'],
        'chargement.enregistrer' => ['chauffeur'],
        'livraison.enregistrer' => ['chauffeur'],
        'livraison.verrouiller' => ['chauffeur'],
        'livraison.preparation' => ['chauffeur'],
        'unites.liste' => self::ENCADREMENT,
        'unites.save' => self::ENCADREMENT,
        'unites.supprimer' => self::ENCADREMENT,
        'unites.replanifier' => self::ENCADREMENT,
        'unites.tournee' => ['chauffeur'],
        'unites.rendre' => ['chauffeur'],
        'demandes.liste' => self::ENCADREMENT,
        'demandes.save' => self::ENCADREMENT,
        'demandes.supprimer' => self::ENCADREMENT,
        'demandes.reprogrammer' => self::ENCADREMENT,
        'demandes.modele' => self::ENCADREMENT,
        'demandes.importer' => self::ENCADREMENT,
        'bordereaux.detail' => self::TOUS,
        'bordereaux.pdf' => self::TOUS,
        'bordereaux.envoyer' => self::TOUS,
        'ecarts.retrouver' => self::ENCADREMENT,
        'signalements.envoyer' => ['chauffeur'],
        'signalements.liste' => self::ENCADREMENT,
        'signalements.ouvrir' => self::ENCADREMENT,
        'signalements.clore' => self::ENCADREMENT,
        'signalements.export' => self::ENCADREMENT,
        'consignes.soldes' => self::ENCADREMENT,
        'consignes.client' => self::ENCADREMENT,
        'consignes.corriger' => self::ENCADREMENT,
        'consignes.export' => self::ENCADREMENT,
        'consignes.tournee' => ['chauffeur'],
        'livraison.fiche' => self::TOUS,
        'medias.upload' => ['chauffeur'],
        'medias.get' => self::TOUS,
        // V1.6 : déplacement de points entre tournées (bureau) et relecture des points (chauffeur).
        'points.tournees_cibles' => self::ENCADREMENT,
        'points.deplacer' => self::ENCADREMENT,
        'tours.points' => ['chauffeur'],
        // V1.6 : lettre de voiture (le préparateur n'y a pas accès ; le chauffeur seulement à ses tournées).
        'transport.profil' => ['admin', 'dispatcher', 'chauffeur'],
        'transport.profil.save' => ['admin', 'dispatcher', 'chauffeur'],
        'transport.defaut' => self::ENCADREMENT,
        'transport.defaut.save' => self::ENCADREMENT,
        'lettrevoiture.apercu' => ['admin', 'dispatcher', 'chauffeur'],
        'lettrevoiture.generer' => ['admin', 'dispatcher', 'chauffeur'],
        'lettrevoiture.liste' => ['admin', 'dispatcher', 'chauffeur'],
        'lettrevoiture.pdf' => ['admin', 'dispatcher', 'chauffeur'],
        'produits.catalogue' => self::CATALOGUE,
        'produits.save' => self::CATALOGUE,
        'produits.desactiver' => self::PREPARATION,
        'produits.import.analyser' => self::PREPARATION,
        'produits.import.valider' => self::PREPARATION,
        'produits.modele' => self::PREPARATION,
        'produits.dernier_import' => self::PREPARATION,
        'preparation.semaine' => self::PREPARATION,
        'preparation.point' => self::PREPARATION,
        'preparation.point.save' => self::PREPARATION,
    ];

    /** Actions qui écrivent : jeton CSRF exigé dans X-CSRF-Token. */
    public const ECRITURE = [
        'points.deplacer',
        'transport.profil.save',
        'transport.defaut.save',
        'lettrevoiture.generer',
        // Audit SEC-09 : la déconnexion modifie l'état serveur → CSRF exigé
        // (le cookie est retiré même si la session a déjà expiré).
        'auth.logout',
        'client.erreur',
        'inscription.envoyer', 'inscription.renvoyer', 'inscription.valider',
        'auth.mdp.demander', 'auth.mdp.changer',
        'stats.reco.ignorer',
        'auth.password',
        'compte.domicile',
        'auth.apercu.start',
        'auth.apercu.stop',
        'places.save',
        'places.type',
        'places.import',
        'places.archive',
        'places.delete',
        'tourtypes.save',
        'tourtypes.move_places',
        'tourtypes.delete',
        'planning.assign',
        'planning.modifier',
        'planning.unassign',
        'planning.exclure',
        'planning.retablir',
        'planning.copy_previous_week',
        'planning.ignorer_probleme',
        'affectations.reorder',
        'affectations.reorder.reset',
        'notifications.read',
        'push.abonner',
        'push.desabonner',
        'push.test',
        'tours.sync',
        'tours.position',
        'tours.reopen',
        'users.create',
        'users.update',
        'users.reset_password',
        'users.deactivate',
        'users.invitation.renvoyer', 'forfait.demarrage.fermer', 'entreprise.modifier', 'facture.email',
        'proprio.entreprise.modifier', 'proprio.entreprise.creer', 'proprio.entreprise.desactiver', 'proprio.entreprise.reactiver', 'proprio.stripe.arreter', 'proprio.essai.prolonger', 'proprio.forfait.offrir', 'proprio.compte.ajouter', 'proprio.compte.lien', 'proprio.compte.desactiver', 'proprio.compte.reactiver', 'proprio.compte.deplacer', 'proprio.email.renvoyer',
        'forfait.payer', 'forfait.changement.apercu', 'forfait.changer', 'forfait.changement.annuler', 'forfait.resilier', 'forfait.reprendre', 'forfait.portail', 'forfait.regler',
        'settings.company.save',
        'repartition.disponibles',
        'repartition.calculer',
        'repartition.evaluer',
        'repartition.affecter',
        'tourneelibre.creer',
        'tourneelibre.reutiliser',
        'tourneelibre.renommer',
        'tourneelibre.supprimer',
        'historique.supprimer',
        'migration.import_device',
        'activite.choisir',
        'protocoles.parametres.save',
        'deroule.creer',
        'deroule.enregistrer',
        'deroule.publier',
        'deroule.reprendre',
        'chargement.enregistrer',
        'livraison.enregistrer',
        'livraison.verrouiller',
        'unites.save',
        'unites.supprimer',
        'unites.replanifier',
        'demandes.save',
        'demandes.supprimer',
        'demandes.reprogrammer',
        'demandes.importer',
        'bordereaux.envoyer',
        'ecarts.retrouver',
        'consignes.corriger',
        'signalements.envoyer',
        'signalements.clore',
        'unites.rendre',
        'medias.upload',
        'produits.save',
        'produits.desactiver',
        'produits.import.analyser',
        'produits.import.valider',
        'preparation.point.save',
    ];

    public static function permis(string $action, string $role): bool
    {
        $roles = self::ACTIONS[$action] ?? null;
        if ($roles === null) {
            return false; // Fail-closed : toute action non déclarée est refusée.
        }

        return in_array($role, $roles, true);
    }

    public static function declaree(string $action): bool
    {
        return array_key_exists($action, self::ACTIONS);
    }

    public static function publique(string $action): bool
    {
        return in_array($action, self::PUBLIQUES, true);
    }

    public static function ecrit(string $action): bool
    {
        return in_array($action, self::ECRITURE, true);
    }
}
