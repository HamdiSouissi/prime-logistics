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

    /** @return list<array<string,mixed>> toutes les activités, dans l'ordre de l'écran */
    public static function toutes(): array
    {
        return [
            self::produitsFrais(),
            self::colis(),
            self::aVenir('chr', 'Restauration / CHR', 'Livraison de restaurants et cafés', 'Établissement ouvert', 'Dépose sans présence'),
            self::aVenir('pharmacie', 'Pharmacie & santé', 'Officines, chaîne du froid', 'Officine', 'Établissement de soins'),
            self::aVenir('palettes', 'Messagerie palettes', 'Palettes et quais de livraison', 'Quai', 'Sans quai (hayon)'),
            self::aVenir('collecte', 'Collecte & enlèvement', 'Ramassage chez le client', 'Professionnel', 'Particulier'),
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
            'fonction' => 'magasin',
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
            'motifs_bl' => Protocoles::MOTIFS_BL_DEFAUT,
            'motifs_echec' => [
                ['id' => 'absent', 'label' => 'Absent'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'access', 'label' => 'Accès impossible'],
                ['id' => 'refused', 'label' => 'Refusé'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'modules' => ['produits' => true, 'perimes' => true, 'preparation' => true, 'unites' => false],
            'unite' => null,
            'inclus' => [
                'Chargement au dépôt : cagettes par point et 3 photos',
                'Périmés retirés, photos de la vitrine',
                'Mise en rayon et BL modifiable avec motif',
                'Signature du responsable, livraison verrouillée',
                'Rôle Préparateur et catalogue de produits',
            ],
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
            'fonction' => 'preuves',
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
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => true],
            'unite' => ['nature' => 'colis', 'singulier' => 'colis', 'pluriel' => 'colis'],
            'inclus' => [
                'Scan de chaque colis au chargement et à la remise',
                'Six modes de remise, dont la boîte aux lettres et le lieu sûr',
                'Photo du dépôt, nom et signature selon le mode',
                'Colis refusés, abîmés ou à ramener, avec replanification',
                'Import d’un fichier de colis et ajout manuel',
            ],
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
            'fonction' => 'preuves',
            'types' => [
                'magasin' => ['nom' => $typeMagasin, 'duree' => 20],
                'boutique' => ['nom' => $typeBoutique, 'duree' => 5],
            ],
            'enseigne' => false,
            'protocoles' => ['chargement' => null, 'magasin' => null, 'boutique' => null],
            'motifs_bl' => [],
            'motifs_echec' => [],
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => false],
            'unite' => null,
            'inclus' => [],
        ];
    }
}
