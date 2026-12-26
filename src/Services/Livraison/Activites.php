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

    /** @var array<string, array<string, mixed>|null> cache par requête (pdo:entreprise) de la dernière version publiée */
    private static array $cacheVersion = [];

    /** Vide le cache mémoire (à appeler après une publication dans la même requête). */
    public static function viderCache(): void
    {
        self::$cacheVersion = [];
    }

    /** @return list<array<string,mixed>> toutes les activités, dans l'ordre de l'écran */
    public static function toutes(): array
    {
        return [
            self::produitsFrais(),
            self::colis(),
            self::restauration(),
            self::pharmacie(),
            self::palettes(),
            self::collecte(),
            self::depose(),
            self::personnalise(),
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
            $protocoles['retour'] ?? null,
        ])));
    }

    public static function estProtocoleChargement(string $codeProtocole): bool
    {
        foreach (self::toutes() as $activite) {
            if (($activite['protocoles']['chargement'] ?? null) === $codeProtocole
                || ($activite['protocoles']['retour'] ?? null) === $codeProtocole) {
                return true;
            }
        }

        return false;
    }

    public static function estProtocoleRetour(string $codeProtocole): bool
    {
        foreach (self::toutes() as $activite) {
            if (($activite['protocoles']['retour'] ?? null) === $codeProtocole) {
                return true;
            }
        }

        return false;
    }

    /** Sens des unités de l'activité : « collecte » ou « livraison ». */
    public static function sens(?string $code): string
    {
        return (string) (self::definition($code)['unite']['sens'] ?? 'livraison');
    }

    /**
     * Définition complétée avec la version publiée de « Personnalisé » pour cette entreprise.
     * Une lecture en base par requête au plus (mise en cache mémoire par entreprise).
     *
     * @return array<string, mixed>
     */
    public static function pourEntreprise(\PDO $pdo, string $entrepriseId, ?string $code): array
    {
        $base = self::definition($code);
        if ($base['code'] !== Definitions\Personnalise::CODE_ACTIVITE || $entrepriseId === '') {
            return $base;
        }

        $cle = spl_object_id($pdo) . ':' . $entrepriseId;
        if (!array_key_exists($cle, self::$cacheVersion)) {
            self::$cacheVersion[$cle] = null;
            try {
                $st = $pdo->prepare(
                    'SELECT numero, contenu FROM deroules_versions WHERE entreprise_id = ? ORDER BY numero DESC LIMIT 1'
                );
                $st->execute([$entrepriseId]);
                $ligne = $st->fetch(\PDO::FETCH_ASSOC);
                if (is_array($ligne) && is_string($ligne['contenu'] ?? null)) {
                    $contenu = json_decode($ligne['contenu'], true);
                    if (is_array($contenu)) {
                        self::$cacheVersion[$cle] = [
                            'numero' => (int) $ligne['numero'],
                            'contenu' => $contenu,
                        ];
                    }
                }
            } catch (\Throwable) {
                // Table pas encore créée avant migration 032 : on reste sur les valeurs par défaut.
            }
        }

        $version = self::$cacheVersion[$cle];
        if ($version === null) {
            return $base;
        }

        $contenu = $version['contenu'];
        $mots = Definitions\Personnalise::normaliserMots(is_array($contenu['mots'] ?? null) ? $contenu['mots'] : []);
        $base['types'] = [
            'magasin' => $mots['magasin'],
            'boutique' => $mots['boutique'],
        ];
        $genre = $mots['unite']['genre'];
        $base['unite'] = [
            'nature' => 'colis',
            'singulier' => $mots['unite']['singulier'],
            'pluriel' => $mots['unite']['pluriel'],
            'genre' => $genre,
            'colonne' => mb_strtoupper(mb_substr($mots['unite']['pluriel'], 0, 1, 'UTF-8'), 'UTF-8')
                . mb_substr($mots['unite']['pluriel'], 1, 10, 'UTF-8'),
            'statuts' => $genre === 'f' ? [
                'attendu' => 'Attendue',
                'charge' => 'Chargée',
                'manquant' => 'Manquante',
                'livre' => 'Livrée',
                'refuse' => 'Refusée',
                'avarie' => 'Abîmée',
                'retour' => 'À ramener',
                'collecte' => 'Collectée',
            ] : [
                'attendu' => 'Attendu',
                'charge' => 'Chargé',
                'manquant' => 'Manquant',
                'livre' => 'Remis',
                'refuse' => 'Refusé',
                'avarie' => 'Abîmé',
                'retour' => 'À ramener',
                'collecte' => 'Collecté',
            ],
        ];
        $motifs = Definitions\Personnalise::motifsEchecDepuisContenu($contenu);
        if ($motifs !== []) {
            $base['motifs_echec'] = $motifs;
        }
        $base['modules'] = Definitions\Personnalise::modulesDepuisContenu($contenu);
        $base['version_deroule'] = $version['numero'];

        return $base;
    }

    /** Sens des unités de l'activité pour une entreprise. */
    public static function sensPourEntreprise(\PDO $pdo, string $entrepriseId, ?string $code): string
    {
        return (string) (self::pourEntreprise($pdo, $entrepriseId, $code)['unite']['sens'] ?? 'livraison');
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
            'modules' => ['produits' => true, 'perimes' => true, 'preparation' => true, 'unites' => false, 'consignes' => false, 'signalements' => false, 'reserves' => false, 'demandes' => false],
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
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => true, 'consignes' => false, 'signalements' => false, 'reserves' => false, 'demandes' => false],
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
            'modules' => ['produits' => true, 'perimes' => false, 'preparation' => true, 'unites' => false, 'consignes' => true, 'signalements' => false, 'reserves' => false, 'demandes' => false],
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

    /** V1.7.0.3 — Officines et établissements de soins : bacs, zones de température et signalements. @return array<string,mixed> */
    private static function pharmacie(): array
    {
        return [
            'code' => 'pharmacie',
            'nom' => 'Pharmacie & santé',
            'nom_court' => 'Pharmacie',
            'sous' => 'Officines, chaîne du froid',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Officine', 'duree' => 6],
                'boutique' => ['nom' => 'Établissement de soins', 'duree' => 10],
            ],
            'enseigne' => false,
            'protocoles' => [
                'chargement' => 'chargement_pharmacie',
                'magasin' => 'pharmacie_officine',
                'boutique' => 'pharmacie_etablissement',
            ],
            'variantes' => [],
            'motifs_bl' => ['Température hors plage', 'Scellé rompu ou absent', 'Erreur de commande', 'Bac abîmé', 'Autre'],
            'motifs_proteges' => [],
            'motifs_echec' => [
                ['id' => 'closed', 'label' => 'Officine fermée', 'label_boutique' => 'Établissement fermé'],
                ['id' => 'no_receiver', 'label' => 'Pas de réceptionnaire'],
                ['id' => 'refused', 'label' => 'Livraison refusée'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'echec' => ['titre' => 'Livraison impossible', 'encadre' => 'Aucun dépôt sans réceptionnaire', 'photo' => 'Photo de la devanture'],
            'conservation_longue' => true,
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => true, 'consignes' => false, 'signalements' => true, 'reserves' => false, 'demandes' => false],
            'unite' => ['nature' => 'bac', 'singulier' => 'bac', 'pluriel' => 'bacs', 'colonne' => 'Bacs'],
            'type_defaut' => 'magasin',
            'inclus' => [
                'Bacs scannés au chargement et à la remise',
                'Températures par zone, avec plages réglables',
                'Scellés vérifiés et signalements suivis',
                'Bacs surveillés, avec signature séparée',
                'Nom, qualité et signature du réceptionnaire',
            ],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves', 'preuves', 'preuves'],
        ];
    }

    /** V1.7.0.4 — Palettes scannées, attente à quai, réserves et supports. @return array<string,mixed> */
    private static function palettes(): array
    {
        return [
            'code' => 'palettes',
            'nom' => 'Messagerie palettes',
            'nom_court' => 'Palettes',
            'sous' => 'Palettes et quais de livraison',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Quai', 'duree' => 30],
                'boutique' => ['nom' => 'Sans quai (hayon)', 'duree' => 20],
            ],
            'enseigne' => false,
            'protocoles' => [
                'chargement' => 'chargement_palettes',
                'magasin' => 'palettes_quai',
                'boutique' => 'palettes_sans_quai',
            ],
            'variantes' => [],
            'motifs_bl' => ['Abîmée', 'Erreur de commande', 'Manque de place', 'Refusée par le client', 'Autre'],
            'motifs_proteges' => [],
            'motifs_echec' => [
                ['id' => 'closed', 'label' => 'Site fermé'],
                ['id' => 'no_dock', 'label' => 'Quai indisponible'],
                ['id' => 'refused', 'label' => 'Livraison refusée'],
                ['id' => 'address', 'label' => 'Adresse introuvable'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => true, 'consignes' => true, 'signalements' => false, 'reserves' => true, 'demandes' => false],
            // Les supports s'affichent dans la fenêtre des palettes : pas de fenêtre « Consignes » à part.
            'consignes_dans_unites' => true,
            'unite' => [
                'nature' => 'palette', 'singulier' => 'palette', 'pluriel' => 'palettes', 'colonne' => 'Pal.', 'genre' => 'f', 'poids' => true,
                'a_remettre' => 'À décharger',
                'statuts' => [
                    'attendu' => 'À charger', 'charge' => 'Chargée', 'manquant' => 'Manquante', 'livre' => 'Livrée',
                    'refuse' => 'Refusée', 'avarie' => 'Abîmée', 'retour' => 'À ramener', 'collecte' => 'Collectée',
                ],
            ],
            'type_defaut' => 'magasin',
            'inclus' => [
                'Palettes scannées au chargement et au déchargement',
                'Attente à quai mesurée, avec alerte',
                'Réserves précises avec photo, suivies jusqu’à leur clôture',
                'Palettes Europe et rolls : livrés, rendus et dus par client',
                'Réserves reportées sur la lettre de voiture',
            ],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves', 'preuves', 'lettre_voiture'],
        ];
    }

    /** V1.7.0.5 — Collecte & enlèvement : demandes, enlèvement, bordereau, retour au dépôt. @return array<string,mixed> */
    private static function collecte(): array
    {
        return [
            'code' => 'collecte',
            'nom' => 'Collecte & enlèvement',
            'nom_court' => 'Collectes',
            'sous' => 'Ramassage chez le client',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Professionnel', 'duree' => 15],
                'boutique' => ['nom' => 'Particulier', 'duree' => 10],
            ],
            'enseigne' => false,
            'type_defaut' => 'magasin',
            'protocoles' => [
                'chargement' => null,
                'magasin' => 'collecte_enlevement',
                'boutique' => 'collecte_enlevement',
                'retour' => 'collecte_depot',
            ],
            'variantes' => [],
            'motifs_bl' => [],
            'motifs_proteges' => [],
            'motifs_echec' => [
                ['id' => 'nothing', 'label' => 'Rien à enlever'],
                ['id' => 'not_ready', 'label' => 'Pas prêt'],
                ['id' => 'closed', 'label' => 'Fermé'],
                ['id' => 'packaging', 'label' => 'Emballage non conforme'],
                ['id' => 'absent', 'label' => 'Absent'],
                ['id' => 'other', 'label' => 'Autre'],
            ],
            'modules' => [
                'produits' => false,
                'perimes' => false,
                'preparation' => false,
                'unites' => true,
                'consignes' => false,
                'signalements' => false,
                'reserves' => false,
                'demandes' => true,
            ],
            'unite' => [
                'nature' => 'colis',
                'singulier' => 'unité',
                'pluriel' => 'unités',
                'colonne' => 'Un.',
                'genre' => 'f',
                'poids' => true,
                'sens' => 'collecte',
                'statut_fait' => 'collecte',
                'statuts' => [
                    'attendu' => 'À enlever',
                    'collecte' => 'Enlevée',
                    'manquant' => 'Pas prête',
                ],
            ],
            'echec' => [
                'titre' => 'Enlèvement impossible',
                'photo' => 'Photo facultative',
                'sans_camion' => true,
            ],
            'libelles' => [
                'valider_terminer' => 'Valider et terminer la collecte',
                'terminer' => 'Terminer la collecte',
                'echec' => 'Enlèvement impossible',
                'verrouillee' => 'Une fois terminée, la collecte ne peut plus être modifiée.',
                'fait_singulier' => 'Enlevée',
                'fait_pluriel' => 'Enlevées',
            ],
            'inclus' => [
                'Demandes avec créneau, répétées chaque semaine',
                'Unités scannées ou pointées à l’enlèvement',
                'Photo, état de l’emballage et signature',
                'Bordereau PDF envoyé à l’expéditeur',
                'Déchargement contrôlé au dépôt, écarts suivis',
            ],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves', 'preuves', 'preuves'],
        ];
    }

    /** Codes des activités dont les fiches suivent la durée longue de conservation. @return list<string> */
    public static function codesConservationLongue(): array
    {
        return array_values(array_column(array_filter(self::toutes(), static fn (array $a): bool => !empty($a['conservation_longue'])), 'code'));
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
            'modules' => ['produits' => true, 'perimes' => false, 'preparation' => false, 'unites' => false, 'consignes' => false, 'signalements' => false, 'reserves' => false, 'demandes' => false],
            'unite' => self::CAGETTE,
            'type_defaut' => 'magasin',
            'inclus' => ['Photo du dépôt', 'Bon de livraison modifiable avec motif', 'Signature du client'],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves'],
        ];
    }

    /** Activité « Personnalisé » : déroulé libre fabriqué par l'administrateur. @return array<string,mixed> */
    private static function personnalise(): array
    {
        return [
            'code' => Definitions\Personnalise::CODE_ACTIVITE,
            'nom' => 'Personnalisé',
            'sous' => 'Votre propre déroulé',
            'disponible' => true,
            'types' => [
                'magasin' => ['nom' => 'Point principal', 'duree' => 10],
                'boutique' => ['nom' => 'Point secondaire', 'duree' => 5],
            ],
            'enseigne' => false,
            'protocoles' => [
                'chargement' => null,
                'magasin' => Definitions\Personnalise::CODE_MAGASIN,
                'boutique' => Definitions\Personnalise::CODE_BOUTIQUE,
            ],
            'variantes' => [],
            'motifs_bl' => Protocoles::MOTIFS_BL_DEFAUT,
            'motifs_echec' => self::MOTIFS_ECHEC,
            'motifs_proteges' => [],
            'modules' => [
                'produits' => false,
                'perimes' => false,
                'preparation' => false,
                'unites' => false,
                'consignes' => false,
                'signalements' => false,
                'reserves' => false,
                'demandes' => false,
            ],
            'unite' => ['nature' => 'colis', 'singulier' => 'colis', 'pluriel' => 'colis', 'genre' => 'm', 'colonne' => 'Colis'],
            'type_defaut' => 'magasin',
            'inclus' => [
                'Étapes et blocs choisis par vos soins',
                'Questions et conditions selon les réponses',
                'Vérification guidée avant publication',
                'Versions archivées et reprises à tout moment',
            ],
            'inclus_fonctions' => ['preuves', 'preuves', 'preuves', 'preuves'],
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
            'modules' => ['produits' => false, 'perimes' => false, 'preparation' => false, 'unites' => false, 'consignes' => false, 'signalements' => false, 'reserves' => false, 'demandes' => false],
            'unite' => ['nature' => 'colis', 'singulier' => 'colis', 'pluriel' => 'colis', 'colonne' => 'Colis'],
            'type_defaut' => 'magasin',
            'inclus' => [],
            'inclus_fonctions' => [],
        ];
    }
}
