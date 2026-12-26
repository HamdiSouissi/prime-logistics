<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Definitions;

/** V1.7.0.5 — Protocoles par défaut de l'activité « Collecte & enlèvement ». */
final class Collecte
{
    /** @return array<string, array<string, mixed>> indexés par code */
    public static function protocoles(): array
    {
        return [
            'collecte_enlevement' => self::enlevement(),
            'collecte_depot' => self::depot(),
        ];
    }

    /** @return array<string, mixed> */
    private static function enlevement(): array
    {
        return [
            'code' => 'collecte_enlevement',
            'nom' => 'Collecte chez l’expéditeur',
            'presentation' => 'cartes',
            'resume_en_premier' => true,
            'aide' => null,
            'aide_etapes' => [],
            'etapes' => [
                [
                    'code' => 'A',
                    'nom' => 'Enlèvement',
                    'regle' => 'ouverture',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider l’enlèvement',
                    'annonce_restant' => true,
                    'aide' => 'Scannez ou touchez chaque unité enlevée. Ajoutez une unité imprévue si l’expéditeur en confie davantage.',
                    'actions' => [
                        [
                            'code' => 'unites',
                            'bloc' => 'scan_unites',
                            'libelle' => 'Unités à enlever',
                            'obligatoire' => true,
                            'mode' => 'enlevement',
                            'scan_unites_attendues' => true,
                            'imprevues' => true,
                        ],
                    ],
                ],
                [
                    'code' => 'B',
                    'nom' => 'État',
                    'regle' => 'sequence',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider l’état',
                    'aide' => 'Photographiez l’ensemble des unités, puis indiquez l’état de l’emballage.',
                    'actions' => [
                        [
                            'code' => 'photo_ensemble',
                            'bloc' => 'photo',
                            'libelle' => 'Photo de l’ensemble',
                            'libelle_court' => 'Ensemble',
                            'libelle_fiche' => 'Ensemble',
                            'titre' => 'PHOTO DE L’ENSEMBLE',
                            'titre_photo' => 'PHOTO DE L’ENSEMBLE',
                            'invite_photo' => 'Photographier l’ensemble',
                            'obligatoire' => true,
                            'temperature' => false,
                        ],
                        [
                            'code' => 'emballage',
                            'bloc' => 'choix',
                            'libelle' => 'État de l’emballage',
                            'titre' => 'ÉTAT DE L’EMBALLAGE',
                            'obligatoire' => true,
                            'emplacement' => 'etape',
                            'confirmation' => [
                                'titre' => 'Changer l’état de l’emballage ?',
                                'texte' => 'La description et la photo du défaut seront effacées.',
                            ],
                            'options' => [
                                ['code' => 'bon', 'libelle' => 'Bon état'],
                                ['code' => 'insuffisant', 'libelle' => 'Emballage insuffisant'],
                                ['code' => 'abime', 'libelle' => 'Déjà abîmé'],
                            ],
                        ],
                        [
                            'code' => 'defaut',
                            'bloc' => 'texte',
                            'libelle' => 'Qu’est-ce qui est abîmé ?',
                            'titre' => 'QU’EST-CE QUI EST ABÎMÉ ?',
                            'obligatoire' => true,
                            'puces_unites' => true,
                            'si' => ['etape' => 'B', 'action' => 'emballage', 'valeurs' => ['abime']],
                        ],
                        [
                            'code' => 'photo_defaut',
                            'bloc' => 'photo',
                            'libelle' => 'Photo du défaut',
                            'libelle_court' => 'Défaut',
                            'libelle_fiche' => 'Défaut',
                            'titre' => 'PHOTO DU DÉFAUT',
                            'titre_photo' => 'PHOTO DU DÉFAUT',
                            'invite_photo' => 'Photographier le défaut',
                            'obligatoire' => true,
                            'temperature' => false,
                            'si' => ['etape' => 'B', 'action' => 'emballage', 'valeurs' => ['abime']],
                        ],
                    ],
                ],
                [
                    'code' => 'C',
                    'nom' => 'Remise',
                    'regle' => 'cloture',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Signer et envoyer le bordereau',
                    'aide' => 'Relisez le résumé avec l’expéditeur, saisissez son nom puis faites-le signer.',
                    'actions' => [
                        ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['unites']],
                        [
                            'code' => 'expediteur',
                            'bloc' => 'texte',
                            'libelle' => 'Nom de l’expéditeur',
                            'titre' => 'NOM DE L’EXPÉDITEUR',
                            'emplacement' => 'resume',
                            'obligatoire' => true,
                        ],
                        [
                            'code' => 'email',
                            'bloc' => 'texte',
                            'libelle' => 'E-mail du bordereau',
                            'titre' => 'E-MAIL POUR LE BORDEREAU',
                            'emplacement' => 'resume',
                            'format' => 'email',
                            'obligatoire' => false,
                        ],
                        ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true],
                        [
                            'code' => 'bordereau',
                            'bloc' => 'bordereau',
                            'libelle' => 'Bordereau de collecte',
                            'obligatoire' => false,
                            'envoi_email' => true,
                            'photos_pdf' => false,
                        ],
                    ],
                ],
            ],
        ];
    }

    /** @return array<string, mixed> */
    private static function depot(): array
    {
        return [
            'code' => 'collecte_depot',
            'nom' => 'Déchargement au dépôt',
            'presentation' => 'cartes',
            'aide' => null,
            'aide_etapes' => [],
            'etapes' => [
                [
                    'code' => 'RD',
                    'nom' => 'Déchargement au dépôt',
                    'regle' => 'ouverture',
                    'presentation' => 'blocs',
                    'libelle_validation' => 'Valider le déchargement',
                    'aide' => 'Scannez ou pointez chaque unité enlevée pour confirmer son retour au dépôt.',
                    'actions' => [
                        [
                            'code' => 'depot',
                            'bloc' => 'scan_unites',
                            'libelle' => 'Unités au dépôt',
                            'obligatoire' => true,
                            'mode' => 'depot',
                            'prevenir_bureau' => true,
                        ],
                    ],
                ],
            ],
        ];
    }
}
