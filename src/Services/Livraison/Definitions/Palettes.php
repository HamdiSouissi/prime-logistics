<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Definitions;

/** V1.7.0.4 — Protocoles par défaut de l'activité « Messagerie palettes ». */
final class Palettes
{
    public const ALERTE_MIN = 45;

    public const TYPES_RESERVE = [
        ['code' => 'manquant', 'libelle' => 'Manquant', 'actif' => true],
        ['code' => 'abimee', 'libelle' => 'Abîmée', 'actif' => true],
        ['code' => 'mouillee', 'libelle' => 'Mouillée', 'actif' => true],
        ['code' => 'film_ouvert', 'libelle' => 'Film ouvert', 'actif' => true],
        ['code' => 'autre', 'libelle' => 'Autre', 'actif' => true],
    ];

    private const SUPPORTS = [
        ['code' => 'europe', 'libelle' => 'Europe 80 × 120', 'actif' => true],
        ['code' => 'perdue', 'libelle' => 'Perdues', 'actif' => true, 'sans_retour' => true],
        ['code' => 'roll', 'libelle' => 'Rolls', 'actif' => true],
        ['code' => 'demi', 'libelle' => 'Demi-palettes', 'actif' => false],
    ];

    /** @return array<string, array<string, mixed>> indexés par code */
    public static function protocoles(): array
    {
        return [
            'chargement_palettes' => self::chargement(),
            'palettes_quai' => self::livraison('palettes_quai', 'Quai', true),
            'palettes_sans_quai' => self::livraison('palettes_sans_quai', 'Sans quai (hayon)', false),
        ];
    }

    /** @return array<string, mixed> */
    private static function chargement(): array
    {
        return [
            'code' => 'chargement_palettes',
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
                'aide' => 'Scannez chaque palette, puis photographiez l’arrimage avant de partir.',
                'actions' => [
                    ['code' => 'palettes', 'bloc' => 'scan_unites', 'libelle' => 'Palettes', 'obligatoire' => true, 'mode' => 'chargement'],
                    ['code' => 'photo_arrimage', 'bloc' => 'photo', 'libelle' => 'Photo de l’arrimage', 'libelle_court' => 'Arrimage', 'libelle_fiche' => 'Arrimage',
                        'titre' => 'ARRIMAGE', 'emplacement' => 'page', 'obligatoire' => true, 'temperature' => false],
                ],
            ]],
        ];
    }

    /** @return array<string, mixed> */
    private static function livraison(string $code, string $nom, bool $quai): array
    {
        $sansQuai = $quai ? ['si' => ['etape' => 'A', 'action' => 'acces', 'valeurs' => ['sans_quai']]] : [];
        $arrivee = $quai ? [
            ['code' => 'acces', 'bloc' => 'choix', 'libelle' => 'Accès au site', 'obligatoire' => true, 'emplacement' => 'lien', 'defaut' => 'quai',
                'confirmation' => ['titre' => 'Changer d’accès ?', 'texte' => 'La photo et les saisies de l’autre accès seront effacées.'],
                'options' => [
                    ['code' => 'quai', 'libelle' => 'Quai', 'lien' => 'Il y a un quai', 'detail' => 'Déchargement à quai'],
                    ['code' => 'sans_quai', 'libelle' => 'Sans quai', 'lien' => 'Pas de quai ici', 'detail' => 'Déchargement au hayon ou au transpalette'],
                ]],
        ] : [];
        $arrivee[] = ['code' => 'attente', 'bloc' => 'attente', 'libelle' => 'Attente', 'alerte_min' => self::ALERTE_MIN, 'sur_fiche' => true]
            + ($quai ? ['cache_si' => ['action' => 'acces', 'valeurs' => ['sans_quai']]] : ['affiche' => false]);
        if ($quai) {
            $arrivee[] = ['code' => 'quai', 'bloc' => 'quai', 'libelle' => 'Numéro de quai', 'obligatoire' => true,
                'si' => ['etape' => 'A', 'action' => 'acces', 'valeurs' => ['quai']]];
        }
        $arrivee[] = ['code' => 'dechargement', 'bloc' => 'choix', 'libelle' => 'Moyen de déchargement', 'titre' => 'COMMENT DÉCHARGEZ-VOUS ?',
            'obligatoire' => true, 'emplacement' => 'etape', 'options' => [
                ['code' => 'hayon', 'libelle' => 'Hayon du camion'],
                ['code' => 'transpalette', 'libelle' => 'Transpalette du client'],
                ['code' => 'chariot', 'libelle' => 'Chariot élévateur du client'],
            ]] + $sansQuai;
        $arrivee[] = ['code' => 'photo_depose', 'bloc' => 'photo', 'libelle' => 'Emplacement de dépose', 'libelle_court' => 'Dépose', 'libelle_fiche' => 'Dépose',
            'titre' => 'EMPLACEMENT DE DÉPOSE', 'obligatoire' => true, 'temperature' => false] + $sansQuai;
        $arrivee[] = ['code' => 'precision', 'bloc' => 'texte', 'libelle' => 'Précision', 'titre' => 'PRÉCISION', 'obligatoire' => false] + $sansQuai;

        return [
            'code' => $code,
            'nom' => $nom,
            'presentation' => 'cartes',
            'aide' => null,
            'aide_etapes' => [],
            'etapes' => [
                ['code' => 'A', 'nom' => $quai ? 'À quai' : 'Accès', 'regle' => 'ouverture', 'presentation' => 'blocs',
                    'libelle_validation' => 'Commencer le déchargement', 'actions' => $arrivee]
                    + ($quai ? ['nom_si' => ['action' => 'acces', 'valeurs' => ['sans_quai'], 'nom' => 'Accès']] : []),
                [
                    'code' => 'B',
                    'nom' => 'Palettes',
                    'regle' => 'sequence',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider les palettes',
                    'annonce_restant' => true,
                    'aide' => 'Touchez une palette pour la refuser ou noter une réserve.',
                    'actions' => [
                        ['code' => 'palettes', 'bloc' => 'scan_unites', 'libelle' => 'Palettes', 'obligatoire' => true, 'mode' => 'remise'],
                        ['code' => 'reserves', 'bloc' => 'reserves', 'libelle' => 'Réserves', 'obligatoire' => true,
                            'photo_obligatoire' => true, 'description_precise' => true, 'types' => self::TYPES_RESERVE],
                    ],
                ],
                [
                    'code' => 'C',
                    'nom' => 'Supports',
                    'regle' => 'sequence',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider les supports',
                    'actions' => [
                        ['code' => 'supports', 'bloc' => 'compteur_liste', 'libelle' => 'Palettes et supports', 'obligatoire' => true,
                            'libelle_livre' => 'Livrées', 'libelle_repris' => 'Rendues', 'libelle_solde' => 'Dues par le client',
                            'libelle_aucun' => 'Aucun support', 'libelle_ajout' => 'Ajouter un support', 'titre_resume' => 'SUPPORTS',
                            'colonne_article' => 'Support', 'colonne_solde' => 'Dues', 'bon_echange' => true,
                            'articles' => self::SUPPORTS],
                    ],
                ],
                [
                    'code' => 'D',
                    'nom' => 'Fin',
                    'regle' => 'cloture',
                    'presentation' => 'blocs',
                    'aide' => 'Aucune réserve ne peut être ajoutée après la signature.',
                    'actions' => [
                        ['code' => 'reception', 'bloc' => 'texte', 'libelle' => 'Nom et fonction', 'obligatoire' => true, 'avec_fonction' => true],
                        ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['unites', 'reserves', 'consignes']],
                        ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true],
                    ],
                ],
            ],
        ];
    }
}
