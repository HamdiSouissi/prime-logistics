<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * Définitions par défaut et validation des protocoles de livraison (V1.4).
 */
final class Protocoles
{
    public const ACTIVITE_PRODUITS_FRAIS = 'produits_frais';

    public const BLOCS_CONNUS = Blocs\Registre::TYPES;

    public const BLOCS_MODIFIABLES_OBLIGATOIRE = [
        'photo',
        'compteur_par_point',
        'saisie_produits',
        'liste_bl_modifiable',
        'compteur_liste',
    ];

    public const MOTIFS_BL_DEFAUT = [
        'Produit manquant',
        'Étagère trop pleine',
        'Refus magasin',
        'Autre',
    ];

    public const MOTIF_RESERVE = 'Ajouté sur place';

    public const MOTIFS_COURTS = [
        'Produit manquant' => 'Manquant',
        'Étagère trop pleine' => 'Étagère',
        'Refus magasin' => 'Refus',
        'Autre' => 'Autre',
        'Ajouté sur place' => 'Ajouté',
    ];

    public const CONSERVATIONS_AUTORISEES = [30, 90, 180, 365];

    /**
     * Définition par défaut d'un protocole livré avec l'application.
     *
     * @return array<string, mixed>
     */
    public static function defaut(string $code): array
    {
        $autres = Definitions\Colis::protocoles() + Definitions\Restauration::protocoles()
            + Definitions\Pharmacie::protocoles() + Definitions\Palettes::protocoles()
            + Definitions\Collecte::protocoles();
        if (isset($autres[$code])) {
            return $autres[$code];
        }

        return match ($code) {
            'chargement_depot' => [
                'code' => 'chargement_depot',
                'nom' => 'Chargement au dépôt',
                'aide' => null,
                'aide_etapes' => [],
                'etapes' => [
                    [
                        'code' => 'CH',
                        'nom' => 'Chargement',
                        'regle' => 'ouverture',
                        'aide' => 'Comptez les cagettes trouvées pour chaque point, puis prenez les 3 photos : température du camion, cagettes chargées et plaque. Tout est obligatoire avant de partir.',
                        'actions' => [
                            ['code' => 'cagettes', 'bloc' => 'compteur_par_point', 'libelle' => 'Cagettes trouvées par point', 'obligatoire' => true, 'min' => 0],
                            ['code' => 'photo_temp_camion', 'bloc' => 'photo', 'libelle' => 'Température camion', 'libelle_court' => 'Température camion', 'libelle_fiche' => 'Camion', 'obligatoire' => true, 'temperature' => true],
                            ['code' => 'photo_cagettes', 'bloc' => 'photo', 'libelle' => 'Cagettes chargées', 'libelle_court' => 'Cagettes chargées', 'libelle_fiche' => 'Cagettes', 'obligatoire' => true, 'temperature' => false],
                            ['code' => 'photo_plaque', 'bloc' => 'photo', 'libelle' => "Plaque d'immatriculation", 'libelle_court' => "Plaque d'immatriculation", 'libelle_fiche' => 'Plaque', 'obligatoire' => true, 'temperature' => false],
                        ],
                    ],
                ],
            ],
            'produits_frais_magasin' => [
                'code' => 'produits_frais_magasin',
                'nom' => 'Produits frais',
                'aide' => "B et C dans l'ordre de votre choix, puis D pour terminer.",
                'aide_etapes' => ['A'],
                'etapes' => [
                    [
                        'code' => 'A',
                        'nom' => 'Arrivée',
                        'regle' => 'ouverture',
                        'aide' => 'Avant d’ouvrir les portes, photographiez le thermomètre du camion. Saisissez la température si elle est lisible.',
                        'presentation' => 'arrivee',
                        'actions' => [
                            ['code' => 'photo_temp_camion', 'bloc' => 'photo', 'libelle' => 'Température du camion', 'libelle_court' => 'Temp. camion', 'libelle_fiche' => 'Camion', 'obligatoire' => true, 'temperature' => true],
                        ],
                    ],
                    [
                        'code' => 'B',
                        'nom' => 'Périmés',
                        'regle' => 'groupe_libre',
                        'aide' => 'Retirez les produits périmés de la vitrine. Prenez les photos demandées, puis scannez ou recherchez chaque produit retiré et indiquez sa quantité.',
                        'presentation' => 'releve',
                        'actions' => [
                            ['code' => 'photo_temp_vitrine', 'bloc' => 'photo', 'libelle' => 'Température vitrine', 'libelle_court' => 'Temp. vitrine', 'libelle_fiche' => 'Vitrine', 'obligatoire' => true, 'temperature' => true],
                            ['code' => 'photo_vitrine_avant', 'bloc' => 'photo', 'libelle' => 'Vitrine avant', 'libelle_court' => 'Vitrine avant', 'libelle_fiche' => 'Avant', 'obligatoire' => true, 'temperature' => false],
                            ['code' => 'photo_vitrine_apres_retrait', 'bloc' => 'photo', 'libelle' => 'Vitrine après retrait', 'libelle_court' => 'Après retrait', 'libelle_fiche' => 'Après retrait', 'obligatoire' => true, 'temperature' => false],
                            ['code' => 'photo_cagette_perimes', 'bloc' => 'photo', 'libelle' => 'Cagette de périmés', 'libelle_court' => 'Cagette de périmés', 'libelle_fiche' => 'Périmés', 'obligatoire' => false, 'temperature' => false],
                            ['code' => 'saisie_perimes', 'bloc' => 'saisie_produits', 'libelle' => 'Saisie des périmés', 'obligatoire' => true],
                        ],
                    ],
                    [
                        'code' => 'C',
                        'nom' => 'Mise en rayon',
                        'regle' => 'groupe_libre',
                        'aide' => 'Rangez les produits livrés et photographiez la vitrine. Vérifiez ensuite le bon de livraison : si une quantité ne correspond pas, corrigez-la et choisissez le motif.',
                        'presentation' => 'bl',
                        'actions' => [
                            ['code' => 'photo_rayon', 'bloc' => 'photo', 'libelle' => 'Vitrine après mise en rayon', 'libelle_court' => 'Mise en rayon', 'libelle_fiche' => 'Mise en rayon', 'obligatoire' => true, 'temperature' => false,
                                'titre_photo' => 'PHOTO APRÈS MISE EN RAYON', 'invite_photo' => 'Prendre la photo de la vitrine'],
                            ['code' => 'bl', 'bloc' => 'liste_bl_modifiable', 'libelle' => 'Bon de livraison', 'obligatoire' => true],
                        ],
                    ],
                    [
                        'code' => 'D',
                        'nom' => 'Clôture',
                        'regle' => 'cloture',
                        'aide' => 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
                        'actions' => [
                            ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['perimes', 'bl']],
                            ['code' => 'responsable', 'bloc' => 'texte', 'libelle' => 'Responsable du magasin', 'obligatoire' => true],
                            ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true],
                        ],
                    ],
                ],
            ],
            'depose_boutique' => [
                'code' => 'depose_boutique',
                'nom' => 'Dépose',
                'aide' => 'Ordre imposé : A, B puis C. Retour à B possible avant la signature.',
                'aide_etapes' => ['B'],
                'etapes' => [
                    [
                        'code' => 'A',
                        'nom' => 'Arrivée',
                        'regle' => 'ouverture',
                        'aide' => 'Avant d’ouvrir les portes, photographiez le thermomètre du camion. Saisissez la température si elle est lisible.',
                        'presentation' => 'arrivee',
                        'actions' => [
                            ['code' => 'photo_temp_camion', 'bloc' => 'photo', 'libelle' => 'Température du camion', 'libelle_court' => 'Temp. camion', 'libelle_fiche' => 'Camion', 'obligatoire' => true, 'temperature' => true],
                        ],
                    ],
                    [
                        'code' => 'B',
                        'nom' => 'Dépose',
                        'regle' => 'sequence',
                        'aide' => 'Déposez les cartons et photographiez-les. Vérifiez ensuite le bon de livraison : si une quantité ne correspond pas, corrigez-la et choisissez le motif.',
                        'presentation' => 'bl',
                        'actions' => [
                            ['code' => 'photo_cartons', 'bloc' => 'photo', 'libelle' => 'Photo des cartons', 'libelle_court' => 'Cartons', 'libelle_fiche' => 'Cartons', 'obligatoire' => true, 'temperature' => false],
                            ['code' => 'bl', 'bloc' => 'liste_bl_modifiable', 'libelle' => 'Bon de livraison', 'obligatoire' => true],
                        ],
                    ],
                    [
                        'code' => 'C',
                        'nom' => 'Signature',
                        'regle' => 'cloture',
                        'aide' => 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
                        'actions' => [
                            ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['bl']],
                            ['code' => 'responsable', 'bloc' => 'texte', 'libelle' => 'Responsable de la boutique', 'obligatoire' => true],
                            ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true],
                        ],
                    ],
                ],
            ],
            default => throw new \InvalidArgumentException('Protocole inconnu : ' . $code),
        };
    }

    /** Empreinte d'une définition, indépendante de l'ordre des clés (MySQL les réordonne). */
    public static function empreinte(array $def): string
    {
        $trier = static function (mixed $valeur) use (&$trier): mixed {
            if (!is_array($valeur)) {
                return $valeur;
            }
            if (!array_is_list($valeur)) {
                ksort($valeur);
            }

            return array_map($trier, $valeur);
        };

        return sha1((string) json_encode($trier($def), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    /**
     * Reporte sur le nouveau modèle les réglages de l'entreprise, par code d'action :
     * « obligatoire », seuils, photo obligatoire et contenants.
     */
    public static function reporterObligatoires(array $modele, array $actuelle): array
    {
        $choix = [];
        foreach ($actuelle['etapes'] ?? [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                $code = (string) ($etape['code'] ?? '') . ':' . (string) ($action['code'] ?? '');
                $bloc = (string) ($action['bloc'] ?? '');
                if (in_array($bloc, self::BLOCS_MODIFIABLES_OBLIGATOIRE, true)) {
                    $choix[$code]['obligatoire'] = !empty($action['obligatoire']);
                }
                if ($bloc === 'mesure') {
                    // Par zone, les bornes viennent des zones de l'entreprise (avecZones ci-dessous).
                    $choix[$code] = array_intersect_key($action, isset($action['zone'])
                        ? ['obligatoire' => true, 'photo_obligatoire' => true]
                        : ['seuil_max' => true, 'photo_obligatoire' => true]);
                }
                if (in_array($bloc, ['scelles', 'case'], true)) {
                    $choix[$code]['obligatoire'] = !empty($action['obligatoire']);
                }
                if (in_array($bloc, ['choix', 'texte'], true) && ($action['emplacement'] ?? '') === 'resume') {
                    $choix[$code]['obligatoire'] = !empty($action['obligatoire']);
                }
                if ($bloc === 'remise_surveillee') {
                    $choix[$code] = array_intersect_key($action, ['confirmation' => true, 'signature' => true]);
                }
                if ($bloc === 'attente') {
                    $choix[$code] = array_intersect_key($action, ['alerte_min' => true, 'sur_fiche' => true]);
                }
                if ($bloc === 'reserves') {
                    $choix[$code] = array_intersect_key($action, ['types' => true, 'photo_obligatoire' => true, 'description_precise' => true]);
                }
                if ($bloc === 'compteur_liste' && is_array($action['articles'] ?? null)) {
                    $choix[$code]['articles'] = $action['articles'];
                }
                if ($bloc === 'scan_unites') {
                    $choix[$code] = array_intersect_key($action, [
                        'obligatoire' => true,
                        'scan_unites_attendues' => true,
                        'imprevues' => true,
                        'prevenir_bureau' => true,
                    ]);
                }
                if ($bloc === 'bordereau') {
                    $choix[$code] = array_intersect_key($action, [
                        'envoi_email' => true,
                        'photos_pdf' => true,
                    ]);
                }
            }
        }
        // Zones réglées par l'entreprise, ajoutées comprises.
        if (isset($modele['zones']) && is_array($actuelle['zones'] ?? null) && $actuelle['zones'] !== []) {
            $modele = Definitions\Pharmacie::avecZones($modele, $actuelle['zones']);
        }
        foreach ($modele['etapes'] as $e => $etape) {
            foreach ($etape['actions'] as $a => $action) {
                $code = (string) ($etape['code'] ?? '') . ':' . (string) ($action['code'] ?? '');
                foreach ($choix[$code] ?? [] as $cle => $valeur) {
                    if ($cle === 'articles') {
                        // Un contenant ajouté depuis au modèle rejoint la liste de l'entreprise.
                        $connus = array_column($valeur, 'code');
                        foreach ($action['articles'] ?? [] as $article) {
                            if (!in_array($article['code'], $connus, true) && count($valeur) < Blocs\CompteurListe::ARTICLES_MAX) {
                                $valeur[] = $article;
                            }
                        }
                    }
                    $modele['etapes'][$e]['actions'][$a][$cle] = $valeur;
                }
            }
        }

        return $modele;
    }

    /**
     * Valide la cohérence structurelle d'une définition de protocole.
     *
     * @param array<string, mixed> $def
     */
    public static function valider(array $def): void
    {
        $etapes = $def['etapes'] ?? null;
        if (!is_array($etapes) || $etapes === []) {
            throw new \InvalidArgumentException('Le protocole doit contenir au moins une étape.');
        }

        if (($etapes[0]['regle'] ?? null) !== 'ouverture') {
            throw new \InvalidArgumentException('La première étape doit avoir la règle ouverture.');
        }

        $estChargement = Activites::estProtocoleChargement((string) ($def['code'] ?? '')) && count($etapes) === 1;
        /** Actions déjà rencontrées (« étape:action » => bloc), pour contrôler les conditions « si ». */
        $precedentes = [];
        $codesEtapes = [];
        $nbCloture = 0;
        $derniereCloture = false;

        foreach ($etapes as $idx => $etape) {
            if (!is_array($etape)) {
                throw new \InvalidArgumentException('Étape invalide.');
            }
            $codeEtape = (string) ($etape['code'] ?? '');
            if ($codeEtape === '' || isset($codesEtapes[$codeEtape])) {
                throw new \InvalidArgumentException('Code d’étape manquant ou en double : ' . $codeEtape);
            }
            $codesEtapes[$codeEtape] = true;

            $regle = (string) ($etape['regle'] ?? '');
            if ($regle === 'cloture') {
                $nbCloture++;
                $derniereCloture = ($idx === count($etapes) - 1);
            }

            $actions = $etape['actions'] ?? null;
            if (!is_array($actions) || $actions === []) {
                throw new \InvalidArgumentException('Chaque étape doit contenir au moins une action.');
            }
            $codesActions = [];
            foreach ($actions as $action) {
                if (!is_array($action)) {
                    throw new \InvalidArgumentException('Action invalide.');
                }
                $codeAction = (string) ($action['code'] ?? '');
                if ($codeAction === '' || isset($codesActions[$codeAction])) {
                    throw new \InvalidArgumentException('Code d’action manquant ou en double : ' . $codeAction);
                }
                $codesActions[$codeAction] = true;
                $bloc = (string) ($action['bloc'] ?? '');
                $classe = Blocs\Registre::classe($bloc);
                if ($classe === null) {
                    throw new \InvalidArgumentException('Bloc inconnu : ' . $bloc);
                }
                $classe::valider($action);
                $si = $action['si'] ?? null;
                if ($si !== null) {
                    $cible = is_array($si) ? ($si['etape'] ?? '') . ':' . ($si['action'] ?? '') : '';
                    if (($precedentes[$cible] ?? null) !== 'choix') {
                        throw new \InvalidArgumentException('Condition invalide sur l’action : ' . $codeAction);
                    }
                }
                $precedentes[$codeEtape . ':' . $codeAction] = $bloc;
            }
        }

        if (!$estChargement && ($nbCloture !== 1 || !$derniereCloture)) {
            throw new \InvalidArgumentException('Le protocole doit se terminer par exactement une étape cloture.');
        }
    }

    /** @return list<string> */
    public static function motifsPourEntreprise(array $entreprise, ?\PDO $pdo = null): array
    {
        $raw = $entreprise['motifs_bl'] ?? null;
        if (is_string($raw) && $raw !== '') {
            $decoded = json_decode($raw, true);
            if (is_array($decoded) && $decoded !== []) {
                return array_values(array_map('strval', $decoded));
            }
        } elseif (is_array($raw) && $raw !== []) {
            return array_values(array_map('strval', $raw));
        }

        // Aucun motif enregistré : ceux de l'activité de l'entreprise.
        $def = ($pdo !== null && !empty($entreprise['id']))
            ? Activites::pourEntreprise($pdo, (string) $entreprise['id'], $entreprise['activite'] ?? null)
            : Activites::definition($entreprise['activite'] ?? null);
        $defaut = $def['motifs_bl'];

        return $defaut !== [] ? $defaut : self::MOTIFS_BL_DEFAUT;
    }

    public static function motifCourt(?string $motif): ?string
    {
        if ($motif === null || $motif === '') {
            return null;
        }

        return self::MOTIFS_COURTS[$motif] ?? $motif;
    }
}
