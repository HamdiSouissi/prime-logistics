<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

/**
 * V1.7.0.1 — Registre des types d'activité : libellés, durées, protocoles, motifs
 * et modules. Aucun écran ne teste un code d'activité : tout vient d'ici.
 */
final class Activites
{
    public const DEFAUT = 'produits_frais';

    private const CAGETTE = ['nature' => 'cagette', 'singulier' => 'cagette', 'pluriel' => 'cagettes', 'colonne' => 'Cag.'];

    private const MOTIFS_ECHEC = [
        ['id' => 'absent', 'label' => 'Absent'],
        ['id' => 'address', 'label' => 'Adresse introuvable'],
        ['id' => 'access', 'label' => 'Accès impossible'],
        ['id' => 'refused', 'label' => 'Refusé'],
        ['id' => 'other', 'label' => 'Autre'],
    ];

    /** @return list<array<string,mixed>> toutes les activités, dans l'ordre de l'écran */
    public static function toutes(): array
    {
        return [
            self::produitsFrais(),
            self::colis(),
            self::restauration(),
            self::aVenir('pharmacie', 'Pharmacie & santé', 'Officines, chaîne du froid', 'Officine', 'Établissement de soins'),
            self::aVenir('palettes', 'Messagerie palettes', 'Palettes et quais de livraison', 'Quai', 'Sans quai (hayon)'),
            self::aVenir('collecte', 'Collecte & enlèvement', 'Ramassage chez le client', 'Professionnel', 'Particulier'),
            self::depose(),
            self::aVenir('personnalise', 'Personnalisé', 'Votre propre déroulé', 'Magasin', 'Boutique'),
        ];
    }

    /** @return array<string,mixed> définition ; code inconnu ou null => produits_frais */
    public static function definition(?string $code): array
    {
        foreach (self::toutes() as $activite) {
            if ($activite['code'] === $code) {
                return $activite;
            }
        }

        return self::produitsFrais();
    }

    public static function disponible(string $code): bool
    {
        foreach (self::toutes() as $activite) {
            if ($activite['code'] === $code) {
                return (bool) $activite['disponible'];
            }
        }

        return false;
    }

    /** @return list<string> codes de protocoles de l'activité, chargement compris */
    public static function codesProtocoles(string $code): array
    {
        $protocoles = self::definition($code)['protocoles'];

        return array_values(array_unique(array_filter([
            $protocoles['chargement'] ?? null,
            $protocoles['magasin'] ?? null,
            $protocoles['boutique'] ?? null,
        ])));
    }

    public static function estProtocoleChargement(string $codeProtocole): bool
    {
        foreach (self::toutes() as $activite) {
            if (($activite['protocoles']['chargement'] ?? null) === $codeProtocole) {
                return true;
            }
        }

        return false;
    }

    /** @return array<string,mixed> */
    private static function produitsFrais(): array
    {
        return [
            'code' => 'produits_frais',
            'nom' => 'Produits frais en magasin',
            'sous' => 'Franprix, Monoprix, G20, restauration…',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Magasin', 'duree' => 20],
                'boutique' => ['nom' => 'Boutique', 'duree' => 5],
            ],
            'enseigne' => true,
            'protocoles' => [
                'chargement' => 'chargement_depot',
                'magasin' => 'produits_frais_magasin',
                'boutique' => 'depose_boutique',
            ],
            // Sans la fonction « magasin » : le déroulé de dépose, sans chargement.
            'variantes' => [
                'magasin' => ['chargement' => null, 'magasin' => 'depose_boutique', 'boutique' => 'depose_boutique'],
            ],
            'motifs_bl' => Protocoles::MOTIFS_BL_DEFAUT,
            'motifs_echec' => self::MOTIFS_ECHEC,
            'motifs_proteges' => [],
            'modules' => ['produits' => true, 'perimes' => true, 'preparation' => true, 'unites' => false, 'consignes' => false],
            'unite' => self::CAGETTE,
            'type_defaut' => 'magasin',
            'inclus' => [
                'Chargement au dépôt : cagettes par point et 3 photos',
                'Périmés retirés, photos de la vitrine',
                'Mise en rayon et BL modifiable avec motif',
                'Signature du responsable, livraison verrouillée',
                'Rôle Préparateur et catalogue de produits',
            ],
            'inclus_fonctions' => ['magasin', 'magasin', 'magasin', 'preuves', 'preparation'],
        ];
    }

    /** @return array<string,mixed> */
    private static function colis(): array
    {
        return [
            'code' => 'colis',
            'nom' => 'Colis · dernier kilomètre',
            'sous' => 'Scan de colis, preuve de dépôt',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Professionnel', 'duree' => 4],
                'boutique' => ['nom' => 'Particulier', 'duree' => 3],
            ],
            'enseigne' => false,
            'protocoles' => [
                'chargement' => 'chargement_colis',
                'magasin' => 'colis_professionnel',
                'boutique' => 'colis_particulier',
            ],
            'motifs_bl' => ['Refusé par le destinataire', 'Emballage abîmé', 'Erreur de commande', 'Autre'],
            'motifs_echec' => [
                ['id' => 'absent', 'label' => 'Absent'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'access', 'label' => 'Accès impossible'],
                ['id' => 'refused', 'label' => 'Refusé'],
                ['id' => 'damaged', 'label' => 'Colis endommagé'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'variantes' => [],
            'motifs_proteges' => [],
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => true, 'consignes' => false],
            'unite' => ['nature' => 'colis', 'singulier' => 'colis', 'pluriel' => 'colis', 'colonne' => 'Colis'],
            'type_defaut' => 'boutique',
            'inclus' => [
                'Scan de chaque colis au chargement et à la remise',
                'Six modes de remise, dont la boîte aux lettres et le lieu sûr',
                'Photo du dépôt, nom et signature selon le mode',
                'Colis refusés, abîmés ou à ramener, avec replanification',
                'Import d’un fichier de colis et ajout manuel',
            ],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves', 'preuves', 'preuves'],
        ];
    }

    /** @return array<string,mixed> */
    private static function restauration(): array
    {
        return [
            'code' => 'chr',
            'nom' => 'Restauration / CHR',
            'nom_court' => 'Restauration',
            'sous' => 'Livraison de restaurants et cafés',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Établissement ouvert', 'duree' => 10],
                'boutique' => ['nom' => 'Dépose sans présence', 'duree' => 6],
            ],
            'enseigne' => false,
            'protocoles' => [
                'chargement' => 'chargement_chr',
                'magasin' => 'chr_ouvert',
                'boutique' => 'chr_sans_presence',
            ],
            // Même déroulé en Pro et en Frais & Magasins : la préparation seule reste cadenassée.
            'variantes' => [],
            'motifs_bl' => ['Manquant', 'Abîmé', 'DLC trop courte', 'Température', 'Refusé', 'Autre'],
            // Le refus pour température s'appuie sur ce motif : il ne se supprime pas.
            'motifs_proteges' => ['Température'],
            'motifs_echec' => [
                ['id' => 'absent', 'label' => 'Absent'],
                ['id' => 'closed', 'label' => 'Fermé'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'access', 'label' => 'Accès impossible'],
                ['id' => 'refused', 'label' => 'Refusé'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'modules' => ['produits' => true, 'perimes' => false, 'preparation' => true, 'unites' => false, 'consignes' => true],
            'unite' => self::CAGETTE,
            'type_defaut' => 'magasin',
            'inclus' => [
                'Températures froid et surgelé, avec seuils réglables',
                'Bon de livraison modifiable avec motif',
                'Consignes livrées, reprises et solde par client',
                'Dépose sans présence, avec deux photos',
                'Signature, livraison verrouillée',
            ],
            'inclus_fonctions' => ['preuves', 'produits_saisie', 'preuves', 'preuves', 'preuves'],
        ];
    }

    /** Dépose avec bon de livraison : une activité comme les autres. @return array<string,mixed> */
    private static function depose(): array
    {
        return [
            'code' => 'depose',
            'nom' => 'Dépose avec bon de livraison',
            'nom_court' => 'Dépose',
            'sous' => 'Photo, bon de livraison et signature',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Magasin', 'duree' => 20],
                'boutique' => ['nom' => 'Boutique', 'duree' => 5],
            ],
            'enseigne' => true,
            'protocoles' => ['chargement' => null, 'magasin' => 'depose_boutique', 'boutique' => 'depose_boutique'],
            'variantes' => [],
            'motifs_bl' => Protocoles::MOTIFS_BL_DEFAUT,
            'motifs_echec' => self::MOTIFS_ECHEC,
            'motifs_proteges' => [],
            'modules' => ['produits' => true, 'perimes' => false, 'preparation' => false, 'unites' => false, 'consignes' => false],
            'unite' => self::CAGETTE,
            'type_defaut' => 'magasin',
            'inclus' => ['Photo du dépôt', 'Bon de livraison modifiable avec motif', 'Signature du client'],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves'],
        ];
    }

    /** Activité annoncée mais pas encore disponible. @return array<string,mixed> */
    private static function aVenir(string $code, string $nom, string $sous, string $typeMagasin, string $typeBoutique): array
    {
        return [
            'code' => $code,
            'nom' => $nom,
            'sous' => $sous,
            'disponible' => false,
            'types' => [
                'magasin' => ['nom' => $typeMagasin, 'duree' => 20],
                'boutique' => ['nom' => $typeBoutique, 'duree' => 5],
            ],
            'enseigne' => false,
            'protocoles' => ['chargement' => null, 'magasin' => null, 'boutique' => null],
            'motifs_bl' => [],
            'motifs_echec' => [],
            'motifs_proteges' => [],
            'variantes' => [],
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => false, 'consignes' => false],
            'unite' => ['nature' => 'colis', 'singulier' => 'colis', 'pluriel' => 'colis', 'colonne' => 'Colis'],
            'type_defaut' => 'magasin',
            'inclus' => [],
            'inclus_fonctions' => [],
        ];
    }
}
