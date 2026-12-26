<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Definitions;

/** V1.7.0.3 — Protocoles par défaut de l'activité « Pharmacie & santé ». */
final class Pharmacie
{
    public const ZONES = [
        ['code' => 'froid', 'libelle' => 'Froid', 'min' => 2, 'max' => 8, 'actif' => true],
        ['code' => 'ambiant', 'libelle' => 'Ambiant', 'min' => 15, 'max' => 25, 'actif' => true],
    ];

    /** @return array<string, array<string, mixed>> indexés par code */
    public static function protocoles(): array
    {
        return [
            'chargement_pharmacie' => self::avecZones(self::chargement(), self::ZONES),
            'pharmacie_officine' => self::avecZones(self::livraison('pharmacie_officine', 'Officine', 'Responsable de l’officine', [
                ['code' => 'pharmacien', 'libelle' => 'Pharmacien'],
                ['code' => 'preparateur', 'libelle' => 'Préparateur'],
                ['code' => 'autre', 'libelle' => 'Autre'],
            ]), self::ZONES),
            'pharmacie_etablissement' => self::avecZones(self::livraison('pharmacie_etablissement', 'Établissement de soins', 'Réceptionnaire', [
                ['code' => 'pharmacien', 'libelle' => 'Pharmacien'],
                ['code' => 'infirmier', 'libelle' => 'Infirmier'],
                ['code' => 'autre', 'libelle' => 'Autre'],
            ]), self::ZONES),
        ];
    }

    /**
     * Seule fabrique des actions de température (`temp_<zone>`) : sert au modèle, au réglage
     * des zones et à la mise à jour du modèle. Les actions existantes gardent leurs réglages.
     *
     * @param array<string, mixed> $def
     * @param list<array<string, mixed>> $zones
     * @return array<string, mixed>
     */
    public static function avecZones(array $def, array $zones): array
    {
        $def['zones'] = array_values($zones);
        $chargement = count($def['etapes']) === 1;
        foreach ($def['etapes'] as $e => $etape) {
            if (($etape['code'] ?? '') !== ($chargement ? 'CH' : 'A')) {
                continue;
            }
            $anciennes = [];
            $autres = [];
            $position = null;
            foreach ($etape['actions'] as $action) {
                if (($action['bloc'] ?? '') === 'mesure' && isset($action['zone'])) {
                    $anciennes[$action['zone']] = $action;
                    $position ??= count($autres);
                } else {
                    $autres[] = $action;
                }
            }
            // Sans action de température encore : après le scan au chargement, en tête à la livraison.
            $position ??= $chargement ? min(1, count($autres)) : 0;
            $mesures = [];
            foreach ($zones as $zone) {
                if (empty($zone['actif'])) {
                    continue;
                }
                $mesures[] = [
                    'code' => 'temp_' . $zone['code'], 'bloc' => 'mesure', 'zone' => $zone['code'],
                    'libelle' => $zone['libelle'], 'libelle_court' => $zone['libelle'],
                    'seuil_min' => $zone['min'], 'seuil_max' => $zone['max'],
                    'obligatoire' => (bool) ($anciennes[$zone['code']]['obligatoire'] ?? true),
                    'photo_obligatoire' => (bool) ($anciennes[$zone['code']]['photo_obligatoire'] ?? true),
                    'decision' => !$chargement, 'peut_absent' => false,
                ] + ($chargement ? [] : [
                    'question' => 'Que s’est-il passé ?',
                    'choix' => ['refuse' => 'Bacs refusés', 'accepte' => 'Bacs acceptés avec signalement'],
                ]);
            }
            array_splice($autres, $position, 0, $mesures);
            $def['etapes'][$e]['actions'] = $autres;
        }

        return $def;
    }

    /** @return array<string, mixed> */
    private static function chargement(): array
    {
        return [
            'code' => 'chargement_pharmacie',
            'nom' => 'Chargement au dépôt',
            'presentation' => 'cartes',
            'aide' => null,
            'aide_etapes' => [],
            'etapes' => [[
                'code' => 'CH',
                'nom' => 'Chargement',
                'regle' => 'ouverture',
                'presentation' => 'blocs',
                'libelle_validation' => 'Valider le chargement',
                'aide' => 'Scannez chaque bac, puis relevez la température de chaque zone avec une photo du thermomètre.',
                'actions' => [
                    ['code' => 'bacs', 'bloc' => 'scan_unites', 'libelle' => 'Bacs', 'obligatoire' => true, 'mode' => 'chargement'],
                    ['code' => 'coffre', 'bloc' => 'case', 'libelle' => 'Coffre des bacs surveillés fermé', 'obligatoire' => true, 'si_surveille' => true],
                ],
            ]],
        ];
    }

    /**
     * @param list<array{code: string, libelle: string}> $qualites
     * @return array<string, mixed>
     */
    private static function livraison(string $code, string $nom, string $responsable, array $qualites): array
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
                    'aide' => 'Relevez chaque zone avec une photo du thermomètre, puis vérifiez le scellé de chaque bac.',
                    'actions' => [
                        ['code' => 'scelles', 'bloc' => 'scelles', 'libelle' => 'Scellés', 'obligatoire' => true],
                    ],
                ],
                [
                    'code' => 'B',
                    'nom' => 'Bacs',
                    'regle' => 'sequence',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider les bacs',
                    'aide' => 'Scannez chaque bac remis. Un bac surveillé demande sa propre signature.',
                    'actions' => [
                        ['code' => 'bacs', 'bloc' => 'scan_unites', 'libelle' => 'Bacs', 'obligatoire' => true, 'mode' => 'remise'],
                        ['code' => 'surveilles', 'bloc' => 'remise_surveillee', 'libelle' => 'Bacs surveillés', 'obligatoire' => true, 'confirmation' => true, 'signature' => true],
                        ['code' => 'reprises', 'bloc' => 'reprises', 'libelle' => 'Repris à l’officine', 'obligatoire' => false],
                    ],
                ],
                [
                    'code' => 'C',
                    'nom' => 'Remise',
                    'regle' => 'cloture',
                    'presentation' => 'blocs',
                    'aide' => 'Saisissez le nom et la qualité du réceptionnaire, puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
                    'actions' => [
                        ['code' => 'receptionnaire', 'bloc' => 'texte', 'libelle' => 'Nom du réceptionnaire', 'titre' => 'RÉCEPTIONNAIRE', 'obligatoire' => true, 'emplacement' => 'resume'],
                        ['code' => 'qualite', 'bloc' => 'choix', 'libelle' => 'Qualité', 'titre' => 'QUALITÉ', 'obligatoire' => true, 'emplacement' => 'resume', 'options' => $qualites],
                        ['code' => 'qualite_precision', 'bloc' => 'texte', 'libelle' => 'Précisez la qualité', 'obligatoire' => true, 'emplacement' => 'resume',
                            'si' => ['etape' => 'C', 'action' => 'qualite', 'valeurs' => ['autre']]],
                        ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['unites', 'temperatures', 'reprises']],
                        ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true],
                    ],
                ],
            ],
        ];
    }
}
