<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

use PrimeLogistics\Repositories\BordereauxRepository;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\LivraisonsRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Support\Logger;

/**
 * V1.7.0.5 — Création, préparation des données, génération PDF et envoi par e-mail
 * des bordereaux de collecte. L'envoi se fait toujours hors transaction et ne fait
 * jamais échouer un verrouillage ni un upload de média.
 */
final class BordereauService
{
    private const EMBALLAGES = [
        'bon' => 'Bon état',
        'insuffisant' => 'Emballage insuffisant',
        'abime' => 'Déjà abîmé',
    ];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $entrepriseId
    ) {
    }

    /**
     * Crée la ligne `bordereaux` dans la transaction de `livraison.verrouiller` si
     * le protocole porte un bloc `bordereau` et qu'au moins une unité a été enlevée.
     *
     * @param array<string, mixed> $definition
     * @param array<string, mixed> $reponses
     */
    public function creerPourLivraison(string $livraisonId, string $arretId, string $date, array $definition, array $reponses): ?array
    {
        if (!BordereauxRepository::tablePresente($this->pdo)) {
            return null;
        }
        if ($this->reglagesBordereau($definition) === null) {
            return null;
        }
        $unites = (new UnitesRepository($this->pdo, $this->entrepriseId))->deArret($arretId);
        $enlevees = array_filter($unites, static fn (array $u): bool => ($u['statut'] ?? '') === 'collecte');
        if ($enlevees === []) {
            return null;
        }
        $email = $this->extraireEmail($reponses);

        return (new BordereauxRepository($this->pdo, $this->entrepriseId))->creerSiAbsent($livraisonId, $date, $email);
    }

    /**
     * Vérifie si un bordereau est prêt à partir (signature reçue, et photos si activé)
     * puis tente l'envoi automatique hors transaction.
     */
    public function tenterEnvoiSiPret(string $livraisonId): bool
    {
        if (!BordereauxRepository::tablePresente($this->pdo)) {
            return false;
        }
        $repo = new BordereauxRepository($this->pdo, $this->entrepriseId);
        $bordereau = $repo->parLivraison($livraisonId);
        if ($bordereau === null || $bordereau['envoye_le'] !== null || empty($bordereau['email'])) {
            return false;
        }
        $donnees = $this->donneesParLivraison($livraisonId);
        if ($donnees === null) {
            return false;
        }
        if (!$donnees['envoi_email']) {
            return false;
        }
        if (!$donnees['pret_envoi']) {
            return false;
        }
        if (!$repo->reserverEnvoiAuto((string) $bordereau['id'])) {
            return false;
        }

        return $this->expedier((string) $bordereau['id'], (string) $bordereau['email'], $donnees);
    }

    /** Envoi manuel (« Renvoyer » ou « Envoyer à une autre adresse »). */
    public function envoyerManuellement(string $bordereauId, ?string $emailCible = null): bool
    {
        $repo = new BordereauxRepository($this->pdo, $this->entrepriseId);
        $bordereau = $repo->trouver($bordereauId);
        if ($bordereau === null) {
            return false;
        }
        $dest = $emailCible !== null && trim($emailCible) !== '' ? trim($emailCible) : (string) ($bordereau['email'] ?? '');
        if ($dest === '' || filter_var($dest, FILTER_VALIDATE_EMAIL) === false) {
            return false;
        }
        $donnees = $this->donneesParLivraison((string) $bordereau['livraison_id']);
        if ($donnees === null) {
            return false;
        }

        return $this->expedier($bordereauId, $dest, $donnees);
    }

    /** Réessaie les bordereaux en échec (appelé depuis `demandes.liste`). */
    public function reessayerEnAttente(int $limite = 1): void
    {
        if (!BordereauxRepository::tablePresente($this->pdo)) {
            return;
        }
        $repo = new BordereauxRepository($this->pdo, $this->entrepriseId);
        foreach ($repo->aReessayer($limite) as $b) {
            try {
                $this->tenterEnvoiSiPret((string) $b['livraison_id']);
            } catch (\Throwable $e) {
                (new Logger(dirname(__DIR__, 3) . '/storage/logs'))->log('warning', 'Réessai bordereau échoué', [
                    'bordereau' => $b['id'], 'erreur' => $e->getMessage(),
                ]);
            }
        }
    }

    /**
     * Rassemble toutes les données d'un bordereau pour l'aperçu, le PDF et l'e-mail.
     *
     * @return array<string, mixed>|null
     */
    public function donneesParLivraison(string $livraisonId): ?array
    {
        $bordereau = (new BordereauxRepository($this->pdo, $this->entrepriseId))->parLivraison($livraisonId);
        if ($bordereau === null) {
            return null;
        }
        $st = $this->pdo->prepare(
            'SELECT l.id, l.arret_id, l.protocole_id, l.ouverte_le, l.verrouille_le,
                    a.tournee_id, a.lieu_id, a.arrivee_reelle, a.fin_sur_place,
                    COALESCE(li.nom, a.lieu_nom) AS lieu_nom, COALESCE(li.adresse, a.lieu_adresse) AS lieu_adresse,
                    t.date AS tournee_date, u.nom AS chauffeur_nom
             FROM livraisons l
             JOIN arrets a ON a.id = l.arret_id AND a.entreprise_id = l.entreprise_id
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = l.entreprise_id
             LEFT JOIN lieux li ON li.id = a.lieu_id AND li.entreprise_id = l.entreprise_id
             LEFT JOIN utilisateurs u ON u.id = t.chauffeur_id AND u.entreprise_id = l.entreprise_id
             WHERE l.entreprise_id = ? AND l.id = ?'
        );
        $st->execute([$this->entrepriseId, $livraisonId]);
        $liv = $st->fetch(\PDO::FETCH_ASSOC);
        if ($liv === false) {
            return null;
        }

        $livRepo = new LivraisonsRepository($this->pdo, $this->entrepriseId);
        $proto = $livRepo->trouverProtocoleParId((string) $liv['protocole_id']);
        $def = is_array($proto['definition'] ?? null) ? $proto['definition'] : [];
        $reglages = $this->reglagesBordereau($def) ?? ['envoi_email' => true, 'photos_pdf' => false];

        $reponses = [];
        foreach ($livRepo->reponsesDe($livraisonId) as $row) {
            $valeur = json_decode((string) ($row['valeur'] ?? ''), true);
            if (is_array($valeur)) {
                $reponses[(string) $row['etape']][(string) $row['action']] = $valeur;
            }
        }
        $entreprise = (new EntreprisesRepository($this->pdo, $this->entrepriseId))->find() ?? [];

        // Unités enlevées uniquement
        $toutes = (new UnitesRepository($this->pdo, $this->entrepriseId))->deArret((string) $liv['arret_id']);
        $enlevees = array_values(array_filter($toutes, static fn (array $u): bool => ($u['statut'] ?? '') === 'collecte'));
        $codes = array_map(static fn (array $u): string => (string) $u['code'], $enlevees);

        // État emballage & défauts rattachés aux unités
        $emballageCode = null;
        $defautTexte = '';
        $contact = '';
        $commentaire = '';
        foreach ($reponses as $etapeRep) {
            if (!is_array($etapeRep)) {
                continue;
            }
            if (isset($etapeRep['emballage']['valeur'])) {
                $emballageCode = (string) $etapeRep['emballage']['valeur'];
            }
            if (isset($etapeRep['defaut']['texte'])) {
                $defautTexte = trim((string) $etapeRep['defaut']['texte']);
            }
            if (isset($etapeRep['expediteur']['texte'])) {
                $contact = trim((string) $etapeRep['expediteur']['texte']);
            }
            if (isset($etapeRep['_commentaire']['texte'])) {
                $commentaire = trim((string) $etapeRep['_commentaire']['texte']);
            }
        }
        $defauts = CodeCollecte::extraireDefautsParUnite($defautTexte, $codes);

        // Regroupement des imprévues ajoutées ensemble (même libellé, source scan, sans réserve propre)
        $lignes = [];
        $groupesImprevues = [];
        $poidsTotalG = 0;
        foreach ($enlevees as $u) {
            $poidsG = $u['poids_g'] !== null ? (int) $u['poids_g'] : null;
            if ($poidsG !== null) {
                $poidsTotalG += $poidsG;
            }
            $code = (string) $u['code'];
            $aRes = array_key_exists($code, $defauts['par_unite']);
            $res = $aRes
                ? (trim((string) $defauts['par_unite'][$code]) !== '' ? trim((string) $defauts['par_unite'][$code]) : 'Sans précision')
                : '';
            if (($u['source'] ?? '') === 'scan' && !$aRes) {
                $cle = mb_strtolower(trim((string) ($u['libelle'] ?? ''))) . '|' . substr((string) ($u['statut_le'] ?? ''), 0, 16);
                if (!isset($groupesImprevues[$cle])) {
                    $groupesImprevues[$cle] = [
                        'codes' => [],
                        'contenu' => $u['libelle'] ?: 'Unité imprévue',
                        'nombre' => 0,
                        'poids_g' => 0,
                        'a_poids' => false,
                        'reserve' => '',
                    ];
                }
                $groupesImprevues[$cle]['codes'][] = $code;
                $groupesImprevues[$cle]['nombre']++;
                if ($poidsG !== null) {
                    $groupesImprevues[$cle]['poids_g'] += $poidsG;
                    $groupesImprevues[$cle]['a_poids'] = true;
                }
                continue;
            }
            $lignes[] = [
                'codes' => $code,
                'contenu' => $u['libelle'] ?: 'Unité',
                'nombre' => 1,
                'poids' => $poidsG !== null ? self::formaterPoids($poidsG) : '—',
                'reserve' => $res,
            ];
        }
        foreach ($groupesImprevues as $g) {
            $codesStr = count($g['codes']) <= 2
                ? implode(', ', $g['codes'])
                : $g['codes'][0] . ' … ' . $g['codes'][count($g['codes']) - 1];
            $lignes[] = [
                'codes' => $codesStr,
                'contenu' => $g['contenu'] . ' (imprévue)',
                'nombre' => $g['nombre'],
                'poids' => $g['a_poids'] ? self::formaterPoids($g['poids_g']) : '—',
                'reserve' => '',
            ];
        }

        // Médias : signature et photos éventuelles
        $stM = $this->pdo->prepare('SELECT id, action, type, chemin, recu_le FROM medias WHERE entreprise_id = ? AND livraison_id = ?');
        $stM->execute([$this->entrepriseId, $livraisonId]);
        $medias = $stM->fetchAll(\PDO::FETCH_ASSOC);
        $racineMedias = dirname(__DIR__, 3) . '/storage/medias/';
        $signatureFichier = null;
        $signatureMediaId = null;
        $signatureRecue = false;
        $photosAttendues = 0;
        $photosRecues = 0;
        $photos = [];
        foreach ($medias as $m) {
            $recu = !empty($m['recu_le']) && !empty($m['chemin']);
            $cheminComplet = $recu ? $racineMedias . ltrim((string) $m['chemin'], '/') : null;
            if (($m['type'] ?? '') === 'signature') {
                if ($recu && $cheminComplet !== null && is_file($cheminComplet)) {
                    $signatureRecue = true;
                    $signatureFichier = $cheminComplet;
                    $signatureMediaId = (string) $m['id'];
                }
            } elseif (($m['type'] ?? '') === 'photo') {
                $photosAttendues++;
                if ($recu && $cheminComplet !== null && is_file($cheminComplet)) {
                    $photosRecues++;
                    $photos[] = [
                        'libelle' => ($m['action'] ?? '') === 'photo_defaut' ? 'Photo du défaut' : 'Photo de l’ensemble',
                        'fichier' => $cheminComplet,
                    ];
                }
            }
        }
        $pretEnvoi = $signatureRecue && (!$reglages['photos_pdf'] || $photosRecues >= $photosAttendues);

        $dateStr = (string) ($liv['tournee_date'] ?? date('Y-m-d'));
        $debutH = !empty($liv['arrivee_reelle']) ? substr((string) $liv['arrivee_reelle'], 11, 5) : (!empty($liv['ouverte_le']) ? substr((string) $liv['ouverte_le'], 11, 5) : '');
        $finH = !empty($liv['verrouille_le']) ? substr((string) $liv['verrouille_le'], 11, 5) : (!empty($liv['fin_sur_place']) ? substr((string) $liv['fin_sur_place'], 11, 5) : '');
        $heures = trim($debutH !== '' && $finH !== '' ? $debutH . ' - ' . $finH : ($finH ?: $debutH));

        return [
            'id' => (string) $bordereau['id'],
            'livraison_id' => $livraisonId,
            'numero' => (string) $bordereau['numero'],
            'email' => $bordereau['email'],
            'envoye_le' => $bordereau['envoye_le'],
            'tentatives' => (int) ($bordereau['tentatives'] ?? 0),
            'derniere_tentative_le' => $bordereau['derniere_tentative_le'],
            'envoi_email' => $reglages['envoi_email'],
            'photos_pdf' => $reglages['photos_pdf'],
            'signature_recue' => $signatureRecue,
            'signature_media_id' => $signatureMediaId,
            'pret_envoi' => $pretEnvoi,
            'date' => $dateStr,
            'date_affichage' => Courriels::date($dateStr),
            'heures' => $heures,
            'signe_le' => !empty($liv['verrouille_le']) ? date('d/m/Y H:i', (int) strtotime((string) $liv['verrouille_le'])) : '',
            'expediteur' => [
                'nom' => (string) ($liv['lieu_nom'] ?? '—'),
                'adresse' => (string) ($liv['lieu_adresse'] ?? ''),
                'contact' => $contact,
            ],
            'transporteur' => [
                'nom' => (string) ($entreprise['nom'] ?? 'Transporteur'),
                'adresse' => trim((string) ($entreprise['adresse_siege'] ?? '')) !== ''
                    ? (string) $entreprise['adresse_siege']
                    : (string) ($entreprise['depot_label'] ?? ''),
            ],
            'chauffeur' => (string) ($liv['chauffeur_nom'] ?? ''),
            'lignes' => $lignes,
            'total_unites' => count($enlevees),
            'total_poids' => $poidsTotalG > 0 ? self::formaterPoids($poidsTotalG) : '—',
            'emballage_code' => $emballageCode,
            'emballage_libelle' => $emballageCode !== null ? (self::EMBALLAGES[$emballageCode] ?? $emballageCode) : 'Non renseigné',
            'reserve_globale' => $defauts['global'],
            'reserves_unites' => $defauts['par_unite'],
            'commentaire' => $commentaire,
            'signature_fichier' => $signatureFichier,
            'photos' => $reglages['photos_pdf'] ? $photos : [],
        ];
    }

    /** @param array<string, mixed> $donnees */
    private function expedier(string $bordereauId, string $dest, array $donnees): bool
    {
        try {
            $pdf = BordereauPdf::generer($donnees);
            $transporteur = (string) ($donnees['transporteur']['nom'] ?? 'Prime Logistics');
            $numero = (string) $donnees['numero'];
            $nb = (int) $donnees['total_unites'];
            $mot = $nb > 1 ? 'unités enlevées' : 'unité enlevée';
            $ok = (new Courriels($this->pdo))->envoyer(
                $dest,
                'Bordereau de collecte ' . $numero . ' — ' . $transporteur,
                'Bordereau de collecte ' . $numero,
                $transporteur . ' vous transmet votre bordereau de collecte en pièce jointe.',
                [
                    ['Transporteur', $transporteur],
                    ['Bordereau', $numero],
                    ['Date', (string) ($donnees['date_affichage'] ?? $donnees['date'])],
                    ['Enlèvement', $nb . ' ' . $mot . ($donnees['total_poids'] !== '—' ? ' · ' . $donnees['total_poids'] : '')],
                ],
                '',
                null,
                'Conservez ce document comme preuve de prise en charge.',
                [['nom' => 'bordereau-' . $numero . '.pdf', 'type' => 'application/pdf', 'contenu' => $pdf]]
            );
            if ($ok) {
                (new BordereauxRepository($this->pdo, $this->entrepriseId))->marquerEnvoye($bordereauId, $dest);
            }

            return $ok;
        } catch (\Throwable $e) {
            (new Logger(dirname(__DIR__, 3) . '/storage/logs'))->log('warning', 'Envoi bordereau impossible', [
                'bordereau' => $bordereauId, 'erreur' => $e->getMessage(),
            ]);

            return false;
        }
    }

    /** @param array<string, mixed> $definition @return array{envoi_email: bool, photos_pdf: bool}|null */
    private function reglagesBordereau(array $definition): ?array
    {
        foreach ($definition['etapes'] ?? [] as $etape) {
            foreach ($etape['actions'] ?? [] as $action) {
                if (($action['bloc'] ?? '') === 'bordereau') {
                    return [
                        'envoi_email' => !array_key_exists('envoi_email', $action) || !empty($action['envoi_email']),
                        'photos_pdf' => !empty($action['photos_pdf']),
                    ];
                }
            }
        }

        return null;
    }

    /** @param array<string, mixed> $reponses */
    private function extraireEmail(array $reponses): ?string
    {
        foreach ($reponses as $etapeRep) {
            if (!is_array($etapeRep)) {
                continue;
            }
            $val = trim((string) ($etapeRep['email']['texte'] ?? ''));
            if ($val !== '' && filter_var($val, FILTER_VALIDATE_EMAIL) !== false) {
                return $val;
            }
        }

        return null;
    }

    private static function formaterPoids(int $grammes): string
    {
        $kg = $grammes / 1000;

        return rtrim(rtrim(number_format($kg, 2, ',', ' '), '0'), ',') . ' kg';
    }
}
