<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Forfaits;

/**
 * Seule source des prix, limites et fonctions des forfaits. Prix en centimes HT
 * par chauffeur. Une limite `null` signifie « illimité ».
 */
final class CatalogueForfaits
{
    public const FORFAITS = ['interne', 'essai', 'essentiel', 'pro', 'frais'];
    public const PAYANTS = ['essentiel', 'pro', 'frais'];
    public const PERIODICITES = ['mensuel', 'annuel'];
    public const CHAUFFEURS_MIN = 2;
    public const CHAUFFEURS_MAX = 20;
    public const DUREE_ESSAI_JOURS = 14;
    public const REMISE_FONDATEUR_PCT = 20;
    public const REMISE_FONDATEUR_MOIS = 12;

    private const NOMS = [
        'interne' => 'Interne',
        'essai' => 'Essai gratuit',
        'essentiel' => 'Essentiel',
        'pro' => 'Pro',
        'frais' => 'Frais & Magasins',
    ];

    /** Centimes HT par chauffeur : par mois, ou pour 12 mois (annuel, -10 %). */
    private const PRIX = [
        'essai' => ['mensuel' => 0],
        'essentiel' => ['mensuel' => 3900, 'annuel' => 42120],
        'pro' => ['mensuel' => 5500, 'annuel' => 59400],
        'frais' => ['mensuel' => 6900, 'annuel' => 74520],
    ];

    private const LIMITES = [
        'interne' => ['chauffeurs' => null, 'comptes_bureau' => null, 'tournees' => null, 'arrets' => null, 'points' => null, 'historique_mois' => null],
        'essai' => ['chauffeurs' => 3, 'comptes_bureau' => 2, 'tournees' => 30, 'arrets' => 20, 'points' => 200, 'historique_mois' => null],
        'essentiel' => ['chauffeurs' => null, 'comptes_bureau' => null, 'tournees' => null, 'arrets' => 25, 'points' => 500, 'historique_mois' => 6],
        'pro' => ['chauffeurs' => null, 'comptes_bureau' => null, 'tournees' => null, 'arrets' => 50, 'points' => 2000, 'historique_mois' => 12],
        'frais' => ['chauffeurs' => null, 'comptes_bureau' => null, 'tournees' => null, 'arrets' => 50, 'points' => null, 'historique_mois' => 24],
    ];

    /** Fonction => niveau minimal : 1 = Pro, 2 = Frais & Magasins. */
    private const FONCTIONS = [
        'repartition' => 1,
        'preuves' => 1,
        'lettre_voiture' => 1,
        'statistiques' => 1,
        'scan_adresse' => 1,
        'produits_saisie' => 1,
        'magasin' => 2,
        'preparation' => 2,
        'produits_import' => 2,
        'stats_magasin' => 2,
        'recommandations' => 2,
    ];

    private const NIVEAUX = ['essai' => 0, 'essentiel' => 0, 'pro' => 1, 'frais' => 2, 'interne' => 2];

    /** Action API => fonction requise. Les préfixes se terminent par un point. */
    private const ACTIONS = [
        'repartition.' => 'repartition',
        'chargement.' => 'preuves',
        'livraison.' => 'preuves',
        'medias.upload' => 'preuves',
        'transport.' => 'lettre_voiture',
        'lettrevoiture.apercu' => 'lettre_voiture',
        'lettrevoiture.generer' => 'lettre_voiture',
        'stats.apercu' => 'statistiques',
        'stats.tournees' => 'statistiques',
        'stats.chauffeurs' => 'statistiques',
        'scan_address' => 'scan_adresse',
        'produits.catalogue' => 'produits_saisie',
        'produits.save' => 'produits_saisie',
        'unites.' => 'preuves',
        'demandes.' => 'preuves',
        'bordereaux.' => 'preuves',
        'ecarts.' => 'preuves',
        'consignes.' => 'preuves',
        'signalements.' => 'preuves',
        'preparation.' => 'preparation',
        'produits.import.' => 'produits_import',
        'produits.modele' => 'produits_import',
        'produits.dernier_import' => 'produits_import',
        'produits.desactiver' => 'produits_import',
        'stats.magasins' => 'stats_magasin',
        'stats.produits' => 'stats_magasin',
        'stats.recommandations' => 'recommandations',
        'stats.reco.ignorer' => 'recommandations',
    ];

    /** Actions jamais bloquées par une fonction : les anciens documents restent lisibles. */
    private const ACTIONS_LIBRES = [
        'lettrevoiture.liste', 'lettrevoiture.pdf', 'medias.get', 'livraison.fiche', 'livraison.config',
    ];

    public static function nom(string $forfait): string
    {
        return self::NOMS[$forfait] ?? $forfait;
    }

    public static function connu(string $forfait): bool
    {
        return in_array($forfait, self::FORFAITS, true);
    }

    /** Prix HT en centimes pour un chauffeur (mensuel, ou 12 mois en annuel). */
    public static function prix(string $forfait, string $periodicite = 'mensuel'): int
    {
        return self::PRIX[$forfait][$periodicite] ?? 0;
    }

    /** @return array<string, ?int> */
    public static function limites(string $forfait): array
    {
        return self::LIMITES[$forfait] ?? self::LIMITES['interne'];
    }

    public static function niveau(string $forfait): int
    {
        return self::NIVEAUX[$forfait] ?? 2;
    }

    /** Fonctions ouvertes pour ce forfait. @return list<string> */
    public static function fonctions(string $forfait): array
    {
        $niveau = self::niveau($forfait);
        $liste = [];
        foreach (self::FONCTIONS as $fonction => $requis) {
            if ($niveau >= $requis) {
                $liste[] = $fonction;
            }
        }

        return $liste;
    }

    public static function aFonction(string $forfait, string $fonction): bool
    {
        return self::niveau($forfait) >= (self::FONCTIONS[$fonction] ?? 0);
    }

    /** Forfait minimal qui ouvre la fonction. */
    public static function forfaitRequis(string $fonction): string
    {
        return (self::FONCTIONS[$fonction] ?? 1) >= 2 ? 'frais' : 'pro';
    }

    /** Fonction exigée par une action API, ou null. */
    public static function fonctionPourAction(string $action): ?string
    {
        if (in_array($action, self::ACTIONS_LIBRES, true)) {
            return null;
        }
        if (isset(self::ACTIONS[$action])) {
            return self::ACTIONS[$action];
        }
        // Le préfixe le plus long gagne (produits.import. avant produits.).
        $trouve = null;
        $longueur = 0;
        foreach (self::ACTIONS as $cle => $fonction) {
            if (str_ends_with($cle, '.') && str_starts_with($action, $cle) && strlen($cle) > $longueur) {
                $trouve = $fonction;
                $longueur = strlen($cle);
            }
        }

        return $trouve;
    }
}
