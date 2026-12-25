<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Support\Logger;

/**
 * V1.7.0.1 — Seule porte entre l'activité (comment on livre) et le forfait (combien, et
 * avec quelles fonctions). Aucun écran ne compare un code d'activité ni un nom de forfait.
 */
final class ConfigurationLivraison
{
    /** Module d'activité => fonction du forfait qui l'ouvre. */
    public const MODULES = [
        'unites' => 'preuves',
        'consignes' => 'preuves',
        'signalements' => 'preuves',
        'reserves' => 'preuves',
        'demandes' => 'preuves',
        'produits' => 'produits_saisie',
        'preparation' => 'preparation',
        'perimes' => 'magasin',
    ];

    /** @return array<string, mixed> définition d'une activité ; null => « pas encore choisie » (libellés par défaut) */
    public static function definition(?string $code): array
    {
        return Activites::definition($code);
    }

    /** @return array<string, mixed> définition complétée pour l'entreprise (ex. Personnalisé publié) */
    public static function definitionPour(\PDO $pdo, string $entrepriseId, ?string $code): array
    {
        return Activites::pourEntreprise($pdo, $entrepriseId, $code);
    }

    /**
     * @param array<string, mixed> $definition
     * @return 'absent'|'verrouille'|'ouvert'
     */
    public static function etatModule(array $definition, string $module, string $forfait): string
    {
        if (empty($definition['modules'][$module])) {
            return 'absent';
        }

        return CatalogueForfaits::aFonction($forfait, self::MODULES[$module] ?? $module) ? 'ouvert' : 'verrouille';
    }

    /**
     * Codes des protocoles réellement suivis avec ce forfait, ou null (« Livré » ou « Échec » seulement).
     *
     * @param array<string, mixed> $definition
     * @return array{chargement: ?string, magasin: ?string, boutique: ?string, retour?: ?string}|null
     */
    public static function derouleEffectif(array $definition, string $forfait): ?array
    {
        if (!CatalogueForfaits::aFonction($forfait, 'preuves')) {
            return null;
        }
        foreach ($definition['variantes'] ?? [] as $fonction => $variante) {
            if (!CatalogueForfaits::aFonction($forfait, (string) $fonction)) {
                return $variante;
            }
        }

        return $definition['protocoles'];
    }

    /**
     * Tout ce qu'un écran doit savoir : activité, déroulés effectifs, modules et leur état.
     *
     * @return array<string, mixed>|null null si l'entreprise n'existe pas
     */
    public static function pour(\PDO $pdo, string $entrepriseId, string $forfait, bool $admin): ?array
    {
        $entreprise = (new EntreprisesRepository($pdo, $entrepriseId))->find();
        if ($entreprise === null) {
            return null;
        }
        $activite = $entreprise['activite'] ?? null;
        $activite = is_string($activite) && $activite !== '' ? $activite : null;
        $definition = Activites::pourEntreprise($pdo, $entrepriseId, $activite);
        if ($activite !== null) {
            $motifsRegles = self::motifsEchecPersonnalises($pdo, $entrepriseId, $activite);
            if ($motifsRegles !== null) {
                $definition['motifs_echec'] = $motifsRegles;
            }
        }
        $repo = new LivraisonsRepository($pdo, $entrepriseId);

        $protocoles = null;
        if ($activite !== null) {
            // Les protocoles manquants sont créés ici, quel que soit le forfait.
            try {
                $repo->initialiserProtocoles($activite);
            } catch (\Throwable $erreur) {
                (new Logger(__DIR__ . '/../../../storage/logs'))->log('error', 'Protocoles non initialisés', [
                    'entreprise' => $entrepriseId,
                    'erreur' => $erreur->getMessage(),
                ]);
                // On répond avec les protocoles déjà actifs ; sans aucun, l'erreur remonte.
                if (array_intersect_key($repo->protocolesActifs(), array_flip(Activites::codesProtocoles($activite))) === []) {
                    throw $erreur;
                }
            }
            $codes = self::derouleEffectif($definition, $forfait);
            if ($codes !== null) {
                $actifs = $repo->protocolesActifs();
                $protocoles = [];
                foreach (['chargement', 'magasin', 'boutique'] as $cle) {
                    $p = $actifs[$codes[$cle] ?? ''] ?? null;
                    $protocoles[$cle] = $p === null ? null : ['id' => $p['id'], 'version' => $p['version'], 'definition' => $p['definition']];
                }
                if (!empty($codes['retour'])) {
                    $p = $actifs[$codes['retour']] ?? null;
                    $protocoles['retour'] = $p === null ? null : ['id' => $p['id'], 'version' => $p['version'], 'definition' => $p['definition']];
                }
            }
        }

        $modules = [];
        foreach (array_keys(self::MODULES) as $module) {
            $modules[$module] = self::etatModule($definition, $module, $forfait);
        }

        $reponse = [
            'zones' => self::zones($repo, $definition),
            // Conservé pour les téléphones pas encore à jour ; plus aucun code ne le lit pour décider.
            'niveau' => CatalogueForfaits::aFonction($forfait, 'magasin')
                ? 'complet'
                : (CatalogueForfaits::aFonction($forfait, 'preuves') ? 'preuves' : 'simple'),
            'activite' => $activite,
            'protocoles' => $protocoles,
            'motifs_bl' => Protocoles::motifsPourEntreprise($entreprise, $pdo),
            'photos_conservation_j' => (int) ($entreprise['photos_conservation_j'] ?? 90),
            'modules' => $modules,
            'activite_def' => $definition,
        ];
        if ($admin) {
            $reponse['activites'] = self::liste($pdo, $entrepriseId, $repo, $forfait);
            $reponse['activites'] = self::avecClassement($pdo, $entrepriseId, $definition, $reponse['activites']);
        }

        return $reponse;
    }

    /**
     * Zones de température de l'activité, lues dans le protocole actif (liste vide sinon).
     *
     * @param array<string, mixed> $definition
     * @return list<array<string, mixed>>
     */
    public static function zones(LivraisonsRepository $repo, array $definition): array
    {
        $code = (string) ($definition['protocoles']['magasin'] ?? '');
        if ($code === '') {
            return [];
        }
        $zones = $repo->protocolesActifs()[$code]['definition']['zones'] ?? [];

        return is_array($zones) ? array_values($zones) : [];
    }

    /** @return list<array<string, mixed>> activités de l'écran « Type d'activité », avec ce que le forfait n'ouvre pas */
    private static function liste(\PDO $pdo, string $entrepriseId, LivraisonsRepository $repo, string $forfait): array
    {
        $actifs = $repo->protocolesActifs();

        return array_map(static function (array $def) use ($pdo, $entrepriseId, $forfait, $actifs): array {
            $def = Activites::pourEntreprise($pdo, $entrepriseId, (string) $def['code']);
            // Toute activité disponible se choisit ; champ gardé pour les écrans pas encore à jour.
            $def['autorisee'] = true;
            $def['inclus_forfait'] = array_map(
                static fn (string $fonction): ?string => CatalogueForfaits::aFonction($forfait, $fonction)
                    ? null
                    : CatalogueForfaits::nom(CatalogueForfaits::forfaitRequis($fonction)),
                $def['inclus_fonctions']
            );
            $codes = self::derouleEffectif($def, $forfait) ?? $def['protocoles'];
            $resume = [];
            foreach (['magasin', 'boutique'] as $type) {
                $code = $codes[$type] ?? null;
                if ($code === null) {
                    continue;
                }
                if (Definitions\Personnalise::estCodeProtocole($code)) {
                    if (!isset($actifs[$code])) {
                        continue;
                    }
                    $proto = $actifs[$code]['definition'];
                } else {
                    $proto = $actifs[$code]['definition'] ?? Protocoles::defaut($code);
                }
                $resume[$type] = ['nom' => (string) ($proto['nom'] ?? $code), 'etapes' => count($proto['etapes'] ?? [])];
            }
            $def['resume'] = $resume;

            return $def;
        }, Activites::toutes());
    }

    /**
     * Au premier passage vers une activité aux autres types de points, l'écran annonce le reclassement.
     *
     * @param array<string, mixed> $courante
     * @param list<array<string, mixed>> $activites
     * @return list<array<string, mixed>>
     */
    private static function avecClassement(\PDO $pdo, string $entrepriseId, array $courante, array $activites): array
    {
        $st = $pdo->prepare('SELECT COUNT(*) FROM lieux WHERE entreprise_id = ?');
        $st->execute([$entrepriseId]);
        $points = (int) $st->fetchColumn();

        return array_map(static function (array $def) use ($pdo, $entrepriseId, $courante, $points): array {
            $def['classement'] = $points > 0 && $def['disponible'] && ChangementActivite::reclasse($pdo, $entrepriseId, $courante, $def)
                ? ['points' => $points, 'type' => $def['types'][$def['type_defaut']]['nom']]
                : null;

            return $def;
        }, $activites);
    }

    /**
     * Motifs d'échec personnalisés de l'activité, lus dans `activites_reglages` (ou null si défaut).
     *
     * @return list<array{id: string, label: string}>|null
     */
    public static function motifsEchecPersonnalises(\PDO $pdo, string $entrepriseId, string $activite): ?array
    {
        try {
            $st = $pdo->prepare('SELECT motifs_echec FROM activites_reglages WHERE entreprise_id = ? AND activite = ?');
            $st->execute([$entrepriseId, $activite]);
            $brut = $st->fetchColumn();
        } catch (\Throwable) {
            return null;
        }
        if (!is_string($brut) || $brut === '') {
            return null;
        }
        $liste = json_decode($brut, true);
        if (!is_array($liste) || $liste === []) {
            return null;
        }
        $propres = [];
        foreach ($liste as $m) {
            if (is_array($m) && is_string($m['id'] ?? null) && $m['id'] !== '' && is_string($m['label'] ?? null) && trim($m['label']) !== '') {
                $propres[] = ['id' => $m['id'], 'label' => trim($m['label'])];
            }
        }

        return $propres !== [] ? $propres : null;
    }
}
