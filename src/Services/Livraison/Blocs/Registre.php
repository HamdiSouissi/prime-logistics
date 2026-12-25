<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison\Blocs;

/** Liste des blocs connus : ajouter un bloc = un fichier ici et une ligne dans ce registre. */
final class Registre
{
    public const CLASSES = [
        'photo' => Photo::class,
        'compteur_par_point' => CompteurParPoint::class,
        'saisie_produits' => SaisieProduits::class,
        'liste_bl_modifiable' => ListeBlModifiable::class,
        'resume' => Resume::class,
        'texte' => Texte::class,
        'signature' => Signature::class,
        'choix' => Choix::class,
        'scan_unites' => ScanUnites::class,
        'mesure' => Mesure::class,
        'compteur_liste' => CompteurListe::class,
        'compteur' => Compteur::class,
        'case' => CaseACocher::class,
        'scelles' => Scelles::class,
        'remise_surveillee' => RemiseSurveillee::class,
        'reprises' => Reprises::class,
        'attente' => Attente::class,
        'quai' => Quai::class,
        'reserves' => Reserves::class,
        'bordereau' => Bordereau::class,
    ];

    public const TYPES = [
        'photo', 'compteur_par_point', 'saisie_produits', 'liste_bl_modifiable',
        'resume', 'texte', 'signature', 'choix', 'scan_unites', 'mesure', 'compteur_liste', 'compteur',
        'case', 'scelles', 'remise_surveillee', 'reprises',
        'attente', 'quai', 'reserves', 'bordereau',
    ];

    /** @return class-string<Bloc>|null */
    public static function classe(string $type): ?string
    {
        return self::CLASSES[$type] ?? null;
    }
}
