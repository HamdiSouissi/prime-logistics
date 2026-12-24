<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Definitions;

/** V1.7.0.2 — Protocoles par défaut de l'activité « Restauration / CHR ». */
final class Restauration
{
    /** @return array<string, array<string, mixed>> indexés par code */
    public static function protocoles(): array
    {
        return [
            'chargement_chr' => [
                'code' => 'chargement_chr',
                'nom' => 'Chargement au dépôt',
                'presentation' => 'cartes',
                'aide' => null,
                'aide_etapes' => [],
                'etapes' => [[
                    'code' => 'CH',
                    'nom' => 'Chargement',
                    'regle' => 'ouverture',
                    'presentation' => 'blocs',
                    'aide' => 'Relevez les températures du camion, photographiez le thermomètre, puis comptez les cagettes de chaque arrêt, en commençant par le dernier.',
                    'actions' => [
                        ['code' => 'cagettes', 'bloc' => 'compteur_par_point', 'libelle' => 'Cagettes par arrêt', 'obligatoire' => true, 'min' => 0],
                        self::mesure('temp_froid', 'Froid positif', 'Froid', 4, false, false),
                        self::mesure('temp_surgele', 'Surgelé', 'Surgelé', -18, false, false),
                        self::photo('photo_thermometre', 'Photo du thermomètre', 'Thermomètre', true),
                        self::photo('photo_plaque', "Plaque d'immatriculation", 'Plaque', false),
                    ],
                ]],
            ],
            'chr_ouvert' => self::livraison('chr_ouvert', 'Établissement ouvert', [
                'aide' => 'Relisez le résumé avec le client, saisissez son nom et sa fonction, puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
                'actions' => [
                    ['code' => 'responsable', 'bloc' => 'texte', 'libelle' => 'Nom et fonction', 'obligatoire' => true],
                    ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true],
                ],
            ]),
            'chr_sans_presence' => self::sansPresence(self::livraison('chr_sans_presence', 'Dépose sans présence', [
                'aide' => 'Rangez la marchandise, refermez le local et photographiez les deux. Une fois terminée, la livraison ne peut plus être modifiée.',
                'actions' => [
                    self::photo('photo_rangee', 'Marchandise rangée', 'Rangée', true),
                    self::photo('photo_local', 'Local refermé', 'Local', true),
                ],
            ])),
        ];
    }

    /** Personne sur place : c'est le chauffeur qui décide, avec les mêmes codes. */
    private static function sansPresence(array $protocole): array
    {
        foreach ($protocole['etapes'][0]['actions'] as $i => $action) {
            $protocole['etapes'][0]['actions'][$i] = $action + [
                'question' => 'Que faites-vous ?',
                'choix' => ['reserve' => 'Déposé avec réserve', 'refuse' => 'Non déposé'],
            ];
        }

        return $protocole;
    }

    /** @param array{aide: string, actions: list<array<string, mixed>>} $fin @return array<string, mixed> */
    private static function livraison(string $code, string $nom, array $fin): array
    {
        return [
            'code' => $code,
            'nom' => $nom,
            'presentation' => 'cartes',
            'aide' => null,
            'aide_etapes' => [],
            'etapes' => [
                [
                    'code' => 'A',
                    'nom' => 'Contrôle',
                    'regle' => 'ouverture',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider le contrôle',
                    'aide' => 'Relevez la température des produits à la livraison, avec une photo du thermomètre.',
                    'actions' => [
                        self::mesure('temp_froid', 'Froid positif', 'Froid', 4, true, true),
                        self::mesure('temp_surgele', 'Surgelé', 'Surgelé', -18, true, true),
                    ],
                ],
                [
                    'code' => 'B',
                    'nom' => 'Dépose',
                    'regle' => 'sequence',
                    'presentation' => 'bl',
                    'libelle_validation' => 'Valider la dépose',
                    'aide' => 'Vérifiez les quantités avec le bon de livraison : touchez un produit pour corriger et choisir le motif.',
                    'actions' => [
                        ['code' => 'bl', 'bloc' => 'liste_bl_modifiable', 'libelle' => 'Bon de livraison', 'obligatoire' => true,
                            'saisie' => 'feuille', 'refus' => ['etape' => 'A', 'motif' => 'Température']],
                    ],
                ],
                [
                    'code' => 'C',
                    'nom' => 'Consignes',
                    'regle' => 'sequence',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider les consignes',
                    'aide' => 'Comptez les contenants laissés chez le client et ceux que vous reprenez.',
                    'actions' => [
                        ['code' => 'consignes', 'bloc' => 'compteur_liste', 'libelle' => 'Contenants consignés', 'obligatoire' => false,
                            'colonnes' => ['livre', 'repris'], 'articles' => [
                                ['code' => 'fut_30', 'libelle' => 'Fût 30 L', 'actif' => true],
                                ['code' => 'casier_verres', 'libelle' => 'Casier de verres', 'actif' => true],
                                ['code' => 'bac_plastique', 'libelle' => 'Bac plastique', 'actif' => true],
                                ['code' => 'bouteille_gaz', 'libelle' => 'Bouteille de gaz', 'actif' => false],
                            ]],
                    ],
                ],
                [
                    'code' => 'D',
                    'nom' => 'Fin',
                    'regle' => 'cloture',
                    'presentation' => 'blocs',
                    'aide' => $fin['aide'],
                    'actions' => [
                        ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['temperatures', 'bl', 'consignes']],
                        ...$fin['actions'],
                    ],
                ],
            ],
        ];
    }

    /** @return array<string, mixed> */
    private static function mesure(string $code, string $libelle, string $court, int $seuil, bool $photo, bool $decision): array
    {
        return [
            'code' => $code, 'bloc' => 'mesure', 'libelle' => $libelle, 'libelle_court' => $court,
            'libelle_absent' => 'Pas de ' . mb_strtolower($libelle) . ' dans cette livraison',
            'seuil_max' => $seuil, 'obligatoire' => true, 'photo_obligatoire' => $photo,
            'decision' => $decision, 'peut_absent' => true,
        ] + ($decision ? [] : ['photo' => 'photo_thermometre']);
    }

    /** @return array<string, mixed> */
    private static function photo(string $code, string $libelle, string $fiche, bool $obligatoire): array
    {
        return ['code' => $code, 'bloc' => 'photo', 'libelle' => $libelle, 'libelle_court' => $libelle, 'libelle_fiche' => $fiche,
            'titre_photo' => mb_strtoupper($libelle), 'obligatoire' => $obligatoire, 'temperature' => false];
    }
}
