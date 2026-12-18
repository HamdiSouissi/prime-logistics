<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Statistiques;

use PrimeLogistics\Support\FileCache;

/**
 * Perf : cache de 5 minutes des agrégats de la page Statistiques.
 * Clé = entreprise + section + période + filtres + date du jour + « version » de l'entreprise.
 * Toute fin de tournée, validation de livraison, préparation ou import de produits change la version
 * (invalider()) : l'ancien cache n'est plus jamais relu ; sinon il expire seul au bout de DUREE_S (5 minutes,
 * plus court que les 10 minutes de sécurité demandées : aucune valeur ne reste plus longtemps). Les recommandations gardent leur cache propre.
 */
final class CacheStatistiques
{
    public const DUREE_S = 300;

    /** Actions API qui changent les chiffres : leur succès efface le cache de l'entreprise. */
    private const ACTIONS_INVALIDANTES = [
        'tours.reopen', 'livraison.enregistrer', 'livraison.verrouiller', 'chargement.enregistrer',
        'preparation.point.save', 'produits.import.valider', 'produits.save', 'produits.desactiver',
        'tourneelibre.supprimer', 'historique.supprimer',
    ];

    /**
     * tours.sync n'invalide plus à chaque lot : seulement quand un événement REÇU change des chiffres
     * (livraison, échec, annulation d'un point, clôture). Une arrivée, un départ, une position ou un
     * trajet ne changent aucun agrégat. La réouverture passe par tours.reopen (liste ci-dessus).
     */
    private const EVENEMENTS_INVALIDANTS = ['fin_sur_place', 'echec', 'annulation', 'fin_tournee'];

    private readonly FileCache $cache;

    public function __construct(private readonly string $dossier)
    {
        $this->cache = new FileCache($dossier);
    }

    public static function dossierParDefaut(): string
    {
        return dirname(__DIR__, 3) . '/storage/cache/statistiques';
    }

    public static function actionInvalidante(string $action): bool
    {
        return in_array($action, self::ACTIONS_INVALIDANTES, true);
    }

    public static function evenementInvalidant(string $type): bool
    {
        return in_array($type, self::EVENEMENTS_INVALIDANTS, true);
    }

    /** Efface (logiquement) le cache statistiques d'une entreprise. */
    public static function invalider(string $entrepriseId, ?string $dossier = null): void
    {
        $dossier ??= self::dossierParDefaut();
        if (!is_dir($dossier) && !@mkdir($dossier, 0775, true) && !is_dir($dossier)) {
            return;
        }
        @file_put_contents(self::fichierVersion($dossier, $entrepriseId), bin2hex(random_bytes(6)), LOCK_EX);
    }

    public function lire(string $section, Filtres $f): mixed
    {
        return $this->cache->get($this->cle($section, $f));
    }

    public function ecrire(string $section, Filtres $f, mixed $valeur): void
    {
        $this->cache->set($this->cle($section, $f), $valeur, self::DUREE_S);
    }

    private function cle(string $section, Filtres $f): string
    {
        return implode('|', [$f->entrepriseId, $section, $f->cle(), date('Y-m-d'), $this->version($f->entrepriseId)]);
    }

    private function version(string $entrepriseId): string
    {
        $contenu = @file_get_contents(self::fichierVersion($this->dossier, $entrepriseId));

        return $contenu === false ? '0' : trim($contenu);
    }

    private static function fichierVersion(string $dossier, string $entrepriseId): string
    {
        return $dossier . DIRECTORY_SEPARATOR . 'version-' . preg_replace('/[^A-Za-z0-9_-]/', '', $entrepriseId) . '.ver';
    }
}
