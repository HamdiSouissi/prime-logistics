<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Definitions;

/** V1.7.0.1 — Protocoles par défaut de l'activité « Colis · dernier kilomètre ». */
final class Colis
{
    /** @return array<string, array<string, mixed>> indexés par code */
    public static function protocoles(): array
    {
        return [
            'chargement_colis' => [
                'code' => 'chargement_colis',
                'nom' => 'Chargement au dépôt',
                'presentation' => 'cartes',
                'aide' => null,
                'aide_etapes' => [],
                'etapes' => [[
                    'code' => 'CH',
                    'nom' => 'Chargement',
                    'regle' => 'ouverture',
                    'aide' => 'Scannez chaque colis en le chargeant, en commençant par le dernier arrêt. Marquez manquants ceux que vous ne trouvez pas.',
                    'actions' => [
                        ['code' => 'colis', 'bloc' => 'scan_unites', 'mode' => 'chargement', 'libelle' => 'Colis à charger', 'obligatoire' => true],
                        self::photo('photo_chargement', 'Colis chargés', 'Chargement', false),
                        self::photo('photo_plaque', "Plaque d'immatriculation", 'Plaque', false),
                    ],
                ]],
            ],
            'colis_professionnel' => self::remise(
                'colis_professionnel',
                'Colis professionnel',
                [
                    ['code' => 'accueil', 'libelle' => 'Accueil ou réception'],
                    ['code' => 'main_propre', 'libelle' => 'En main propre'],
                    ['code' => 'lieu_sur', 'libelle' => 'Lieu sûr convenu'],
                ],
                precision: ['lieu_sur'],
                photoDepot: ['lieu_sur'],
                photoLibre: ['accueil', 'main_propre'],
                signature: ['accueil', 'main_propre'],
                aideRemise: 'Indiquez où vous laissez les colis. Si c’est un lieu sûr, précisez l’endroit et photographiez le dépôt.',
            ),
            'colis_particulier' => self::remise(
                'colis_particulier',
                'Colis particulier',
                [
                    ['code' => 'main_propre', 'libelle' => 'En main propre'],
                    ['code' => 'voisin', 'libelle' => 'Voisin'],
                    ['code' => 'gardien', 'libelle' => 'Gardien'],
                    ['code' => 'boite', 'libelle' => 'Boîte aux lettres'],
                    ['code' => 'lieu_sur', 'libelle' => 'Lieu sûr'],
                    ['code' => 'relais', 'libelle' => 'Point relais'],
                ],
                precision: ['voisin', 'relais', 'lieu_sur'],
                photoDepot: ['boite', 'lieu_sur'],
                photoLibre: ['main_propre', 'voisin', 'gardien', 'relais'],
                signature: ['main_propre', 'voisin', 'gardien', 'relais'],
                aideRemise: 'Indiquez à qui ou où vous laissez les colis. Photographiez le dépôt quand personne ne le reçoit.',
            ),
        ];
    }

    /** @return array<string, mixed> */
    private static function photo(string $code, string $libelle, string $fiche, bool $obligatoire): array
    {
        return ['code' => $code, 'bloc' => 'photo', 'libelle' => $libelle, 'libelle_court' => $libelle, 'libelle_fiche' => $fiche, 'obligatoire' => $obligatoire, 'temperature' => false];
    }

    /** Condition « si » portant sur le mode de remise. @param list<string> $valeurs @return array<string, mixed> */
    private static function siMode(array $valeurs): array
    {
        return ['etape' => 'B', 'action' => 'mode', 'valeurs' => $valeurs];
    }

    /**
     * @param list<array<string, string>> $options
     * @param list<string> $precision
     * @param list<string> $photoDepot
     * @param list<string> $photoLibre
     * @param list<string> $signature
     * @return array<string, mixed>
     */
    private static function remise(string $code, string $nom, array $options, array $precision, array $photoDepot, array $photoLibre, array $signature, string $aideRemise): array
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
                    'nom' => 'Colis',
                    'regle' => 'ouverture',
                    'aide' => 'Scannez chaque colis remis. Touchez un colis pour signaler un refus, un colis abîmé ou un retour.',
                    'actions' => [
                        ['code' => 'colis', 'bloc' => 'scan_unites', 'mode' => 'remise', 'libelle' => 'Colis à remettre', 'obligatoire' => true],
                    ],
                ],
                [
                    'code' => 'B',
                    'nom' => 'Remise',
                    'regle' => 'sequence',
                    'aide' => $aideRemise,
                    'libelle_validation' => 'Valider la remise',
                    'actions' => [
                        ['code' => 'mode', 'bloc' => 'choix', 'libelle' => 'Mode de remise', 'obligatoire' => true, 'options' => $options],
                        ['code' => 'precision', 'bloc' => 'texte', 'libelle' => 'Nom du voisin, du relais ou endroit exact', 'obligatoire' => true, 'si' => self::siMode($precision)],
                        self::photo('photo_depot', 'Photo du dépôt', 'Dépôt', true) + ['si' => self::siMode($photoDepot)],
                        self::photo('photo_libre', 'Photo (facultative)', 'Photo', false) + ['si' => self::siMode($photoLibre)],
                    ],
                ],
                [
                    'code' => 'C',
                    'nom' => 'Fin',
                    'regle' => 'cloture',
                    'aide' => 'Vérifiez le résumé. Si quelqu’un reçoit les colis, saisissez son nom puis faites-le signer.',
                    'actions' => [
                        ['code' => 'resume', 'bloc' => 'resume', 'tableaux' => ['unites']],
                        ['code' => 'destinataire', 'bloc' => 'texte', 'libelle' => 'Nom de la personne qui reçoit', 'obligatoire' => true, 'si' => self::siMode($signature)],
                        ['code' => 'signature', 'bloc' => 'signature', 'obligatoire' => true, 'si' => self::siMode($signature)],
                    ],
                ],
            ],
        ];
    }
}
