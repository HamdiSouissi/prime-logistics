<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Administration;

use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\Comptes\Siren;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;
use PrimeLogistics\Services\Forfaits\ForfaitService;
use PrimeLogistics\Services\Forfaits\Limites;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeErreur;

/**
 * Administration Prime Logistics : entreprises, comptes et forfaits. Jamais les données
 * métier d'un client. Le droit « propriétaire » est vérifié par l'appelant à chaque action.
 * Chaque écriture : transaction, journal, puis e-mail après validation.
 */
final class Administration
{
    private const PAR_PAGE = 50;
    private const ROLES = ['admin', 'dispatcher', 'chauffeur', 'preparateur'];
    private const MOTIFS = ['paiement' => 'Paiement non reçu', 'demande' => 'Demande du client', 'usage' => 'Usage non conforme', 'autre' => 'Autre motif'];
    private const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

    /** @param array{id: ?string, nom: string} $auteur */
    public function __construct(private readonly \PDO $pdo, private readonly array $auteur)
    {
    }

    public static function estProprietaire(\PDO $pdo, string $utilisateurId): bool
    {
        try {
            $requete = $pdo->prepare('SELECT proprietaire FROM utilisateurs WHERE id = ? AND actif = 1');
            $requete->execute([$utilisateurId]);

            return (int) $requete->fetchColumn() === 1;
        } catch (\PDOException) {
            return false; // Migration 025 pas encore passée.
        }
    }

    private function une(string $sql, array $valeurs): ?array
    {
        $requete = $this->pdo->prepare($sql);
        $requete->execute($valeurs);

        return $requete->fetch(\PDO::FETCH_ASSOC) ?: null;
    }

    private function toutes(string $sql, array $valeurs = []): array
    {
        $requete = $this->pdo->prepare($sql);
        $requete->execute($valeurs);

        return $requete->fetchAll(\PDO::FETCH_ASSOC);
    }

    private function valeur(string $sql, array $valeurs = []): int
    {
        $requete = $this->pdo->prepare($sql);
        $requete->execute($valeurs);

        return (int) $requete->fetchColumn();
    }

    private function executer(string $sql, array $valeurs): void
    {
        $this->pdo->prepare($sql)->execute($valeurs);
    }

    private function transaction(callable $travail): mixed
    {
        return Repository::enTransaction($this->pdo, $travail);
    }

    private static function dateCourte(?string $valeur): string
    {
        if (empty($valeur)) {
            return '';
        }
        $d = new \DateTimeImmutable($valeur);
        $jour = (int) $d->format('j');

        return ($jour === 1 ? '1er' : (string) $jour) . ' ' . self::MOIS[(int) $d->format('n') - 1]
            . ($d->format('Y') === date('Y') ? '' : ' ' . $d->format('Y'));
    }

    private static function visite(?string $valeur): string
    {
        if (empty($valeur)) {
            return 'Jamais';
        }
        $jour = substr($valeur, 0, 10);

        return match ($jour) {
            date('Y-m-d') => 'Aujourd’hui',
            date('Y-m-d', strtotime('-1 day')) => 'Hier',
            default => self::dateCourte($valeur),
        };
    }

    // ------------------------------------------------------------------ Lecture

    private function entreprise(string $id): array
    {
        return $this->une('SELECT * FROM entreprises WHERE id = ?', [$id]) ?? throw new \DomainException('Entreprise inconnue.');
    }

    private function abonnement(string $id, bool $verrou = false): array
    {
        return (new ForfaitService($this->pdo))->ligne($id, $verrou);
    }

    private function aProprietaire(string $entrepriseId): bool
    {
        return $this->valeur('SELECT COUNT(*) FROM utilisateurs WHERE entreprise_id = ? AND proprietaire = 1', [$entrepriseId]) > 0;
    }

    private static function stripeActif(array $a): bool
    {
        return !empty($a['stripe_abonnement']) && !in_array((string) ($a['stripe_statut'] ?? ''), ['canceled', 'incomplete_expired'], true);
    }

    /** Catégorie de filtre, libellé d'état et couleur (G, N, B, O, R). */
    private static function situation(array $a): array
    {
        $statut = ForfaitService::statut($a);
        if ($statut === 'desactivee') {
            return ['desactivee', 'Désactivée', 'R'];
        }
        if ($a['forfait'] === 'interne') {
            return ['interne', 'Interne', 'N'];
        }
        if ($a['forfait'] === 'essai') {
            if ($statut !== 'actif') {
                return ['essai', 'Essai terminé', 'O'];
            }
            $jours = max(1, (int) ceil((strtotime((string) $a['fin_le']) - time()) / 86400));

            return ['essai', 'Essai, ' . $jours . ' jour' . ($jours > 1 ? 's' : ''), 'N'];
        }
        if ($a['mode'] === 'offert' || $a['mode'] === 'aucun') {
            return $statut === 'actif' ? ['gratuit', 'Gratuit', 'B'] : ['gratuit', 'Offre terminée', 'O'];
        }

        return $statut === 'actif' ? ['payant', 'Payant', 'G'] : ['regler', 'Paiement à régler', 'O'];
    }

    public function entreprises(string $recherche, string $filtre, int $page): array
    {
        $lignes = $this->toutes(
            "SELECT e.id AS eid, e.nom AS enom, e.siren,
                    (SELECT u.email FROM utilisateurs u WHERE u.entreprise_id = e.id AND u.role = 'admin' AND u.actif = 1 ORDER BY u.cree_le LIMIT 1) AS contact,
                    (SELECT COUNT(*) FROM utilisateurs u WHERE u.entreprise_id = e.id AND u.role = 'chauffeur' AND u.actif = 1) AS chauffeurs,
                    (SELECT MAX(u.derniere_connexion) FROM utilisateurs u WHERE u.entreprise_id = e.id) AS visite,
                    a.*
             FROM entreprises e LEFT JOIN abonnements a ON a.entreprise_id = e.id ORDER BY e.nom"
        );
        $compteurs = ['toutes' => 0, 'essai' => 0, 'payant' => 0, 'gratuit' => 0, 'regler' => 0, 'desactivee' => 0];
        $liste = [];
        $recherche = mb_strtolower(trim($recherche));
        foreach ($lignes as $l) {
            $a = $l['entreprise_id'] === null ? ForfaitService::ligneInterne((string) $l['eid']) : $l;
            [$categorie, $etat, $couleur] = self::situation($a);
            $compteurs['toutes']++;
            if (isset($compteurs[$categorie])) {
                $compteurs[$categorie]++;
            }
            if (($filtre !== 'toutes' && $filtre !== $categorie)
                || ($recherche !== '' && !str_contains(mb_strtolower($l['enom'] . ' ' . $l['contact'] . ' ' . $l['siren']), $recherche))
            ) {
                continue;
            }
            $interne = $a['forfait'] === 'interne';
            $max = ForfaitService::limites($a)['chauffeurs'] ?? null;
            $liste[] = [
                'id' => $l['eid'],
                'nom' => $l['enom'],
                'contact' => (string) $l['contact'],
                'forfait' => $a['forfait'] === 'essai' ? 'Essai gratuit' : CatalogueForfaits::nom((string) $a['forfait']),
                'etat' => $etat,
                'couleur' => $couleur,
                'echeance' => !empty($a['fin_le']) ? self::dateCourte((string) $a['fin_le']) : 'Illimité',
                'chauffeurs' => $interne || $max === null ? (int) $l['chauffeurs'] . ', illimité' : (int) $l['chauffeurs'] . ' sur ' . $max,
                'visite' => self::visite($l['visite']),
            ];
        }

        return [
            'compteurs' => $compteurs,
            'total' => count($liste),
            'parPage' => self::PAR_PAGE,
            'entreprises' => array_slice($liste, (max(1, $page) - 1) * self::PAR_PAGE, self::PAR_PAGE),
        ];
    }

    private static function etatCompte(array $u): array
    {
        if ((int) $u['actif'] !== 1) {
            return ['Désactivé', 'R'];
        }

        return empty($u['derniere_connexion']) ? ['Jamais venu', 'O'] : ['Actif', 'G'];
    }

    public function fiche(string $id): array
    {
        $e = $this->entreprise($id);
        $a = $this->abonnement($id);
        [, $etat, $couleur] = self::situation($a);
        $comptes = $this->toutes(
            'SELECT id, nom, email, telephone, role, actif, derniere_connexion, proprietaire FROM utilisateurs
             WHERE entreprise_id = ? AND (actif = 1 OR deplace_vers IS NULL) ORDER BY actif DESC, nom',
            [$id]
        );
        $actifs = count(array_filter($comptes, static fn (array $u): bool => $u['role'] === 'chauffeur' && (int) $u['actif'] === 1));
        $contact = null;
        foreach ($comptes as $u) {
            if ($u['role'] === 'admin' && (int) $u['actif'] === 1) {
                $contact = $u;
                break;
            }
        }
        $interne = $a['forfait'] === 'interne';
        $max = ForfaitService::limites($a)['chauffeurs'] ?? null;
        $chauffeurs = $actifs . ' chauffeur' . ($actifs > 1 ? 's' : '') . ($max === null ? '' : ' sur ' . $max);
        $nom = CatalogueForfaits::nom((string) $a['forfait']);
        if (!empty($a['desactive_le'])) {
            $titre = 'Désactivée';
            $detail = 'Depuis le ' . Courriels::date((string) $a['desactive_le']) . '. Motif : ' . mb_strtolower(self::MOTIFS[$a['desactive_motif']] ?? 'autre') . '.';
        } elseif ($a['forfait'] === 'essai') {
            $titre = str_replace('Essai, ', 'Essai gratuit, ', $etat);
            $detail = $chauffeurs . ', fin le ' . Courriels::date((string) $a['fin_le']);
        } else {
            $titre = $interne ? 'Interne' : $nom . (($a['mode'] ?? '') === 'offert' ? ', gratuit' : '');
            $detail = $chauffeurs . (empty($a['fin_le']) ? ', sans date de fin' : ', échéance : ' . Courriels::date((string) $a['fin_le']));
        }
        $journal = $this->toutes(
            'SELECT id, action, apres, cree_le, email_statut FROM administration_journal WHERE entreprise_id = ? ORDER BY cree_le DESC, id DESC LIMIT 20',
            [$id]
        );

        return [
            'id' => $id,
            'nom' => $e['nom'],
            'siren' => $e['siren'],
            'adresse' => $e['adresse_siege'],
            'telephone' => $e['telephone'],
            'emailFacturation' => $e['email_facturation'],
            'tva' => $e['tva_intra'],
            'contact' => $contact === null ? null : ['nom' => $contact['nom'], 'email' => $contact['email'], 'telephone' => $contact['telephone']],
            'titre' => $titre,
            'detail' => $detail,
            'couleur' => $couleur,
            'forfait' => $a['forfait'],
            'chauffeursActifs' => $actifs,
            'chauffeursMax' => $max,
            'essaiProlongeable' => $a['forfait'] === 'essai' && empty($a['prolonge']) && empty($a['desactive_le']),
            'desactivee' => !empty($a['desactive_le']),
            'proprietaire' => $this->aProprietaire($id),
            'stripeActif' => self::stripeActif($a),
            'comptes' => array_map(static fn (array $u): array => [
                'id' => $u['id'], 'nom' => $u['nom'], 'email' => $u['email'], 'role' => $u['role'],
                'roleNom' => Courriels::role((string) $u['role']),
                'etat' => self::etatCompte($u)[0], 'couleur' => self::etatCompte($u)[1],
                'actif' => (int) $u['actif'] === 1,
            ], $comptes),
            'historique' => array_map(static function (array $j): array {
                $apres = json_decode((string) $j['apres'], true) ?: [];

                return [
                    'date' => self::dateCourte((string) $j['cree_le']),
                    'texte' => (string) ($apres['texte'] ?? ($j['action'] === 'inscription' ? 'Compte créé, essai ouvert' : $j['action'])),
                    'renvoyer' => $j['email_statut'] === 'echec' ? (int) $j['id'] : null,
                ];
            }, $journal),
        ];
    }

    public function utilisateurs(string $recherche, int $page): array
    {
        $motif = '%' . addcslashes(trim($recherche), '%_\\') . '%';
        $condition = 'FROM utilisateurs u JOIN entreprises e ON e.id = u.entreprise_id
             WHERE (u.actif = 1 OR u.deplace_vers IS NULL) AND (u.nom LIKE ? OR u.email LIKE ?)';
        $total = $this->valeur('SELECT COUNT(*) ' . $condition, [$motif, $motif]);
        $lignes = $this->toutes(
            'SELECT u.id, u.nom, u.email, u.role, u.actif, u.derniere_connexion, u.proprietaire, u.entreprise_id, e.nom AS enom '
            . $condition . ' ORDER BY u.nom LIMIT ' . self::PAR_PAGE . ' OFFSET ' . ((max(1, $page) - 1) * self::PAR_PAGE),
            [$motif, $motif]
        );

        return [
            'total' => $total,
            'parPage' => self::PAR_PAGE,
            'utilisateurs' => array_map(static fn (array $u): array => [
                'id' => $u['id'], 'nom' => $u['nom'], 'email' => $u['email'],
                'entreprise' => $u['enom'], 'entrepriseId' => $u['entreprise_id'],
                'role' => $u['role'], 'roleNom' => Courriels::role((string) $u['role']),
                'etat' => self::etatCompte($u)[0], 'couleur' => self::etatCompte($u)[1],
                'actif' => (int) $u['actif'] === 1,
                'proprietaire' => (int) $u['proprietaire'] === 1,
                'visite' => empty($u['derniere_connexion']) ? 'Jamais venu' : 'Dernière visite : ' . mb_strtolower(self::visite($u['derniere_connexion'])),
            ], $lignes),
            'entreprises' => $this->toutes('SELECT id, nom FROM entreprises ORDER BY nom'),
        ];
    }

    // ------------------------------------------------------------------ Journal et e-mails

    /** À appeler dans la transaction de l'écriture. @param list<array<string, mixed>> $messages */
    private function consigner(string $action, ?string $entrepriseId, ?string $utilisateurId, string $texte, array $messages = [], array $avant = [], array $apres = []): int
    {
        $this->executer(
            'INSERT INTO administration_journal (auteur_id, auteur_nom, action, entreprise_id, utilisateur_id, avant, apres, email_donnees)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [
                $this->auteur['id'], $this->auteur['nom'], $action, $entrepriseId, $utilisateurId,
                $avant === [] ? null : json_encode($avant, JSON_UNESCAPED_UNICODE),
                json_encode($apres + ['texte' => $texte], JSON_UNESCAPED_UNICODE),
                $messages === [] ? null : json_encode($messages, JSON_UNESCAPED_UNICODE),
            ]
        );

        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Envoie (ou renvoie) les e-mails d'une ligne du journal, après la validation.
     * Seuls ceux qui échouent sont gardés pour « Renvoyer ».
     *
     * @return array{journal: int, email: bool}
     */
    public function expedier(int $journalId): array
    {
        $ligne = $this->une('SELECT email_donnees FROM administration_journal WHERE id = ?', [$journalId]);
        $messages = json_decode((string) ($ligne['email_donnees'] ?? ''), true) ?: [];
        if ($messages === []) {
            return ['journal' => $journalId, 'email' => true];
        }
        $courriels = new Courriels($this->pdo);
        $echecs = [];
        foreach ($messages as $m) {
            try {
                $parti = false;
                if ($m['type'] === 'message') {
                    $parti = $courriels->envoyer($m['a'], $m['sujet'], $m['titre'], $m['phrase'], $m['lignes'] ?? [], $m['bouton'] ?? 'Ouvrir Prime Logistics', $m['lien'] ?? null, $m['note'] ?? '');
                } else {
                    $u = $this->une('SELECT u.id, u.nom, u.email, u.role, e.nom AS enom FROM utilisateurs u JOIN entreprises e ON e.id = u.entreprise_id WHERE u.id = ? AND u.actif = 1', [$m['id']]);
                    $parti = $u === null || ($m['type'] === 'invitation'
                        ? $courriels->invitation($u, (string) $u['enom'], $m['forfait'] ?? null, $m['duree'] ?? null)
                        : $courriels->motDePasse((string) $u['id'], (string) $u['email'], 'administration'));
                }
            } catch (\Throwable $erreur) {
                error_log('E-mail d’administration : ' . $erreur->getMessage());
                $parti = false;
            }
            if (!$parti) {
                $echecs[] = $m;
            }
        }
        $this->executer(
            'UPDATE administration_journal SET email_statut = ?, email_donnees = ? WHERE id = ?',
            [$echecs === [] ? 'envoye' : 'echec', json_encode($echecs === [] ? $messages : $echecs, JSON_UNESCAPED_UNICODE), $journalId]
        );

        return ['journal' => $journalId, 'email' => $echecs === []];
    }

    /** Même message à tous les administrateurs actifs ; `{prenom}` est remplacé. */
    private function auxAdmins(string $entrepriseId, string $sujet, string $titre, string $phrase, array $lignes = [], string $bouton = 'Ouvrir Prime Logistics', ?string $lien = null, string $note = ''): array
    {
        return array_map(static fn (array $admin): array => [
            'type' => 'message', 'a' => $admin['email'], 'sujet' => $sujet,
            'titre' => str_replace('{prenom}', explode(' ', trim((string) $admin['nom']))[0], $titre),
            'phrase' => $phrase, 'lignes' => $lignes, 'bouton' => $bouton, 'lien' => $lien, 'note' => $note,
        ], (new Courriels($this->pdo))->admins($entrepriseId));
    }

    // ------------------------------------------------------------------ Entreprise

    private static function donnees(array $d): array
    {
        $texte = static fn (string $cle, int $max): string => mb_substr(trim((string) (is_scalar($d[$cle] ?? null) ? $d[$cle] : '')), 0, $max);
        $valeurs = [
            'nom' => $texte('nom', 120),
            'siren' => Siren::normaliser($texte('siren', 20)),
            'adresse' => $texte('adresse', 200),
            'telephone' => $texte('telephone', 40),
            'emailFacturation' => $texte('emailFacturation', 190),
            'tva' => $texte('tva', 20),
        ];
        if ($valeurs['nom'] === '') {
            throw new \DomainException('Le nom de l’entreprise est obligatoire.');
        }
        if ($valeurs['siren'] !== '' && !Siren::valide($valeurs['siren'])) {
            throw new \DomainException('Le numéro SIREN n’est pas valide.');
        }
        if ($valeurs['emailFacturation'] !== '' && !filter_var($valeurs['emailFacturation'], FILTER_VALIDATE_EMAIL)) {
            throw new \DomainException('L’e-mail des factures n’est pas valide.');
        }

        return $valeurs;
    }

    private function sirenLibre(string $siren, ?string $sauf = null): void
    {
        if ($siren !== '' && $this->valeur('SELECT COUNT(*) FROM entreprises WHERE siren = ? AND id <> ?', [$siren, (string) $sauf]) > 0) {
            throw new \DomainException('Une entreprise a déjà ce numéro SIREN.');
        }
    }

    private function ecrireDonnees(string $id, array $v): void
    {
        $this->executer(
            'UPDATE entreprises SET nom = ?, siren = ?, adresse_siege = ?, telephone = ?, email_facturation = ?, tva_intra = ? WHERE id = ?',
            [$v['nom'], $v['siren'] ?: null, $v['adresse'] ?: null, $v['telephone'] ?: null, $v['emailFacturation'] ?: null, $v['tva'] ?: null, $id]
        );
    }

    public function modifier(string $id, array $demande): array
    {
        $v = self::donnees($demande);
        $journal = $this->transaction(function () use ($id, $v): int {
            $avant = $this->entreprise($id);
            $this->sirenLibre($v['siren'], $id);
            $this->ecrireDonnees($id, $v);
            $champs = [];
            foreach (['nom' => ['nom', 'Nom'], 'siren' => ['siren', 'SIREN'], 'adresse' => ['adresse_siege', 'Adresse'], 'telephone' => ['telephone', 'Téléphone'], 'emailFacturation' => ['email_facturation', 'E-mail des factures'], 'tva' => ['tva_intra', 'TVA']] as $cle => [$colonne, $libelle]) {
                if ((string) ($avant[$colonne] ?? '') !== $v[$cle]) {
                    $champs[] = [$libelle, $v[$cle] !== '' ? $v[$cle] : 'Effacé'];
                }
            }
            $messages = $champs === [] ? [] : $this->auxAdmins(
                $id,
                'Les données de votre entreprise ont changé',
                'Vos données ont changé.',
                'Prime Logistics a mis à jour les données de votre entreprise.',
                $champs
            );
            $ancienne = (string) ($avant['email_facturation'] ?? '');
            if ($messages !== [] && $ancienne !== '' && $ancienne !== $v['emailFacturation'] && !in_array($ancienne, array_column($messages, 'a'), true)) {
                $messages[] = ['a' => $ancienne] + $messages[0];
            }

            return $this->consigner('entreprise.modifiee', $id, null, 'Données modifiées', $messages, $avant, $v);
        });
        try {
            AbonnementStripe::depuisConfig($this->pdo)->majClient($id);
        } catch (StripeErreur $erreur) {
            error_log('Client Stripe non mis à jour : ' . $erreur->getMessage());
        }

        return $this->expedier($journal);
    }

    // ------------------------------------------------------------------ Forfait

    public function prolonger(string $id): array
    {
        $journal = $this->transaction(function () use ($id): int {
            $a = $this->abonnement($id, true);
            if ($a['forfait'] !== 'essai' || !empty($a['prolonge'])) {
                throw new \DomainException('Cet essai ne peut plus être prolongé.');
            }
            $base = max(time(), strtotime((string) $a['fin_le']));
            $fin = date('Y-m-d H:i:s', strtotime('+7 days', $base));
            $this->executer(
                'UPDATE abonnements SET fin_le = ?, prolonge = 1, rappel_j10_le = NULL, rappel_j13_le = NULL, rappel_fin_le = NULL, rappel_suppression_le = NULL WHERE entreprise_id = ?',
                [$fin, $id]
            );

            return $this->consigner('essai.prolonge', $id, null, 'Essai prolongé de 7 jours', $this->auxAdmins(
                $id,
                'Votre essai est prolongé',
                'Sept jours de plus.',
                'Votre essai est prolongé. Vos points, vos tournées et vos comptes restent en place.',
                [['Fin de l’essai', Courriels::date($fin)]]
            ));
        });

        return $this->expedier($journal);
    }

    /** Fin du forfait offert : durée en mois, date précise ou illimité (null). */
    private static function fin(array $demande): ?string
    {
        $duree = (string) ($demande['duree'] ?? '');
        if ($duree === 'illimite') {
            return null;
        }
        if (in_array($duree, ['1', '3', '6', '12'], true)) {
            return date('Y-m-d 23:59:59', strtotime('+' . $duree . ' months'));
        }
        $date = \DateTimeImmutable::createFromFormat('!Y-m-d', (string) ($demande['date'] ?? ''));
        if ($duree !== 'date' || $date === false || $date < new \DateTimeImmutable('today')) {
            throw new \DomainException('Choisissez une durée ou une date à venir.');
        }

        return $date->format('Y-m-d 23:59:59');
    }

    private static function plan(array $demande, int $actifs): array
    {
        $forfait = (string) ($demande['forfait'] ?? '');
        if (!in_array($forfait, CatalogueForfaits::PAYANTS, true)) {
            throw new \DomainException('Forfait inconnu.');
        }
        $chauffeurs = (int) ($demande['chauffeurs'] ?? 0);
        if ($chauffeurs < max(1, $actifs) || $chauffeurs > max($actifs, CatalogueForfaits::CHAUFFEURS_MAX)) {
            throw new \DomainException('Choisissez au moins ' . max(1, $actifs) . ' chauffeur' . ($actifs > 1 ? 's' : '') . ', au plus ' . CatalogueForfaits::CHAUFFEURS_MAX . '.');
        }

        return [$forfait, $chauffeurs, self::fin($demande)];
    }

    private function ecrireOffre(string $id, string $forfait, int $chauffeurs, ?string $fin): void
    {
        $this->executer('INSERT IGNORE INTO abonnements (entreprise_id) VALUES (?)', [$id]);
        $this->executer(
            "UPDATE abonnements SET forfait = ?, chauffeurs_max = ?, mode = 'offert', debut_le = NOW(), fin_le = ?, impaye_depuis = NULL,
                forfait_prevu = NULL, periodicite_prevue = NULL, chauffeurs_prevus = NULL, prevu_le = NULL,
                rappel_echeance_15_le = NULL, rappel_echeance_3_le = NULL WHERE entreprise_id = ?",
            [$forfait, $chauffeurs, $fin, $id]
        );
    }

    public function offrir(string $id, array $demande): array
    {
        $entreprise = $this->entreprise($id);
        if ($this->aProprietaire($id)) {
            throw new \DomainException('Votre entreprise a déjà un accès illimité.');
        }
        $actifs = $this->valeur("SELECT COUNT(*) FROM utilisateurs WHERE entreprise_id = ? AND role = 'chauffeur' AND actif = 1", [$id]);
        [$forfait, $chauffeurs, $fin] = self::plan($demande, $actifs);
        $a = $this->abonnement($id);
        if (self::stripeActif($a) && empty($a['resiliation_le'])) {
            if (empty($demande['confirmerStripe'])) {
                $le = !empty($a['fin_le']) ? Courriels::date((string) $a['fin_le']) : 'à la fin de la période';

                return ['confirmation' => 'Cette entreprise paie déjà par Stripe. Son abonnement s’arrêtera le ' . $le . ' et ne sera pas renouvelé.'];
            }
            // Stripe d'abord : sans son accord, rien n'est offert et personne n'est débité sans le savoir.
            AbonnementStripe::depuisConfig($this->pdo)->resilier($id);
        }
        $nom = CatalogueForfaits::nom($forfait);
        $journal = $this->transaction(function () use ($id, $entreprise, $forfait, $chauffeurs, $fin, $nom): int {
            $avant = $this->abonnement($id, true);
            $this->ecrireOffre($id, $forfait, $chauffeurs, $fin);
            $lignes = [['Forfait', $nom], ['Chauffeurs', (string) $chauffeurs], ['Prix', 'Gratuit'], $fin === null ? ['Durée', 'Illimitée'] : ['Jusqu’au', Courriels::date($fin)]];

            return $this->consigner('forfait.offert', $id, null, 'Forfait offert : ' . $nom, $this->auxAdmins(
                $id,
                'Le forfait ' . $nom . ' est offert à ' . $entreprise['nom'],
                $nom . ' est à vous.',
                'Le forfait est déjà actif. Vos points, vos tournées et vos comptes restent en place.',
                $lignes,
                'Ouvrir Prime Logistics',
                null,
                $fin === null ? '' : 'Nous vous écrirons avant la fin. Aucun paiement ne démarre tout seul.'
            ), ['forfait' => $avant['forfait'], 'mode' => $avant['mode'] ?? 'aucun', 'fin_le' => $avant['fin_le']], ['forfait' => $forfait, 'fin_le' => $fin]);
        });

        return $this->expedier($journal);
    }

    public function desactiver(string $id, array $demande): array
    {
        $entreprise = $this->entreprise($id);
        $motif = (string) ($demande['motif'] ?? '');
        if (!isset(self::MOTIFS[$motif])) {
            throw new \DomainException('Choisissez un motif.');
        }
        if ($this->aProprietaire($id)) {
            throw new \DomainException('Votre entreprise ne peut pas être désactivée.');
        }
        $message = mb_substr(trim((string) ($demande['message'] ?? '')), 0, 500);
        $journal = $this->transaction(function () use ($id, $entreprise, $motif, $message): int {
            $this->abonnement($id, true);
            $this->executer('INSERT IGNORE INTO abonnements (entreprise_id) VALUES (?)', [$id]);
            $this->executer(
                'UPDATE abonnements SET desactive_le = NOW(), desactive_motif = ?, desactive_message = ? WHERE entreprise_id = ?',
                [$motif, $message ?: null, $id]
            );
            $lignes = [['Entreprise', (string) $entreprise['nom']], ['Motif', self::MOTIFS[$motif]], ['Depuis le', Courriels::date(date('Y-m-d'))]];
            if ($message !== '') {
                $lignes[] = ['Message', $message];
            }
            $paiement = $motif === 'paiement';

            return $this->consigner('entreprise.desactivee', $id, null, 'Désactivée : ' . mb_strtolower(self::MOTIFS[$motif]), $this->auxAdmins(
                $id,
                'L’accès ' . (preg_match('/^[aàâeéèêëiîïoôuùûyh]/iu', (string) $entreprise['nom']) ? 'd’' : 'de ') . $entreprise['nom'] . ' est désactivé',
                'Votre accès est en pause.',
                'Les comptes de votre entreprise ne peuvent plus ouvrir l’application. Vos données sont gardées.',
                $lignes,
                $paiement ? 'Régler le paiement' : 'Nous écrire',
                $paiement ? null : 'mailto:contact@primevisionsolutions.fr',
                'Déjà payé ? Répondez à cet e-mail, nous vérifions.'
            ));
        });
        $stripeEchec = false;
        if (!empty($demande['arreterStripe']) && self::stripeActif($this->abonnement($id))) {
            $stripeEchec = !$this->arreterStripe($id);
        }

        return $this->expedier($journal) + ['stripeEchec' => $stripeEchec];
    }

    public function arreterStripe(string $id): bool
    {
        try {
            AbonnementStripe::depuisConfig($this->pdo)->arreter($id);

            return true;
        } catch (StripeErreur $erreur) {
            error_log('Abonnement Stripe non arrêté : ' . $erreur->getMessage());

            return false;
        }
    }

    public function reactiver(string $id): array
    {
        $entreprise = $this->entreprise($id);
        $journal = $this->transaction(function () use ($id, $entreprise): int {
            $a = $this->abonnement($id, true);
            if (empty($a['desactive_le'])) {
                throw new \DomainException('Cette entreprise n’est pas désactivée.');
            }
            return $this->lever($id, (string) $entreprise['nom'], 'Réactivée');
        });

        return $this->expedier($journal);
    }

    /** Paiement confirmé par Stripe : à appeler dans la transaction ; renvoie la ligne du journal à expédier. */
    public function leverApresPaiement(string $id): int
    {
        return $this->lever($id, (string) $this->entreprise($id)['nom'], 'Réactivée après paiement');
    }

    private function lever(string $id, string $nom, string $texte): int
    {
        $this->executer('UPDATE abonnements SET desactive_le = NULL, desactive_motif = NULL, desactive_message = NULL WHERE entreprise_id = ?', [$id]);

        return $this->consigner('entreprise.reactivee', $id, null, $texte, $this->auxAdmins(
            $id,
            $nom . ' est de nouveau active',
            'C’est reparti, {prenom}.',
            'Tous les comptes de votre entreprise peuvent se connecter. Rien n’a été perdu.'
        ));
    }

    // ------------------------------------------------------------------ Comptes

    private function compte(string $id, bool $verrou = false): array
    {
        return $this->une('SELECT * FROM utilisateurs WHERE id = ?' . ($verrou ? ' FOR UPDATE' : ''), [$id])
            ?? throw new \DomainException('Compte inconnu.');
    }

    private function autreAdmin(array $u): void
    {
        if ($u['role'] === 'admin' && (int) $u['actif'] === 1 && $this->valeur(
            "SELECT COUNT(*) FROM utilisateurs WHERE entreprise_id = ? AND role = 'admin' AND actif = 1 AND id <> ?",
            [$u['entreprise_id'], $u['id']]
        ) === 0) {
            throw new \DomainException('C’est le dernier administrateur actif de son entreprise.');
        }
    }

    private function fermerAcces(string $utilisateurId): void
    {
        $this->executer('DELETE FROM sessions WHERE utilisateur_id = ?', [$utilisateurId]);
        $this->executer('DELETE FROM push_abonnements WHERE user_id = ?', [$utilisateurId]);
    }

    public function lien(string $utilisateurId): array
    {
        $u = $this->compte($utilisateurId);
        if ((int) $u['actif'] !== 1) {
            throw new \DomainException('Ce compte est désactivé.');
        }
        if ($this->valeur("SELECT COUNT(*) FROM liens_mdp WHERE utilisateur_id = ? AND origine = 'administration' AND cree_le > (NOW() - INTERVAL 1 HOUR)", [$utilisateurId]) >= 5) {
            throw new \DomainException('Cinq liens ont déjà été envoyés depuis une heure.');
        }
        $journal = $this->transaction(fn (): int => $this->consigner(
            'compte.lien',
            (string) $u['entreprise_id'],
            $utilisateurId,
            'Lien de mot de passe envoyé à ' . $u['nom'],
            [['type' => 'lien', 'id' => $utilisateurId]]
        ));

        return $this->expedier($journal) + ['adresse' => $u['email']];
    }

    public function activer(string $utilisateurId, bool $actif): array
    {
        $journal = $this->transaction(function () use ($utilisateurId, $actif): int {
            $u = $this->compte($utilisateurId, true);
            if ((int) $u['proprietaire'] === 1) {
                throw new \DomainException('Ce compte ne peut pas être désactivé.');
            }
            $entrepriseId = (string) $u['entreprise_id'];
            if ($actif) {
                if (!empty($u['deplace_vers']) && $this->valeur('SELECT COUNT(*) FROM utilisateurs WHERE id = ? AND actif = 1', [$u['deplace_vers']]) > 0) {
                    throw new \DomainException('Ce compte a changé d’entreprise : son nouveau compte est actif.');
                }
                $a = $this->abonnement($entrepriseId, true);
                $this->executer('UPDATE utilisateurs SET actif = 1, deplace_vers = NULL WHERE id = ?', [$utilisateurId]);
                Limites::verifierComptes($this->pdo, $entrepriseId, $a, (string) $u['role']);
            } else {
                $this->autreAdmin($u);
                $this->executer('UPDATE utilisateurs SET actif = 0 WHERE id = ?', [$utilisateurId]);
                $this->fermerAcces($utilisateurId);
            }

            return $this->consigner(
                $actif ? 'compte.reactive' : 'compte.desactive',
                $entrepriseId,
                $utilisateurId,
                ($actif ? 'Compte réactivé : ' : 'Compte désactivé : ') . $u['nom'],
                [[
                    'type' => 'message', 'a' => $u['email'],
                    'sujet' => $actif ? 'Votre compte est de nouveau actif' : 'Votre compte est désactivé',
                    'titre' => $actif ? 'Votre compte est de nouveau actif.' : 'Votre compte est désactivé.',
                    'phrase' => $actif ? 'Connectez-vous avec votre mot de passe habituel.' : 'Vous ne pouvez plus ouvrir l’application avec ce compte.',
                    'lignes' => [['Compte', $u['email']]],
                ]]
            );
        });

        return $this->expedier($journal);
    }

    /** E-mail utilisable : aucun compte, actif ou non, dans aucune entreprise. */
    private function emailLibre(string $email): void
    {
        if ($this->valeur('SELECT COUNT(*) FROM utilisateurs WHERE email = ?', [$email]) > 0) {
            throw new \DomainException('L’adresse ' . $email . ' a déjà un compte.');
        }
    }

    /** Nouveau compte sans mot de passe connu : il le choisit par le lien d'invitation. Dans une transaction. */
    private function creerCompte(string $entrepriseId, array $demande): string
    {
        $nom = mb_substr(trim((string) ($demande['nom'] ?? '')), 0, 120);
        $email = mb_strtolower(trim((string) ($demande['email'] ?? '')));
        $role = (string) ($demande['role'] ?? '');
        if ($nom === '' || !filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 190 || !in_array($role, self::ROLES, true)) {
            throw new \DomainException('Vérifiez le nom, l’e-mail et le rôle.');
        }
        $a = $this->abonnement($entrepriseId, true);
        $this->exigerRole($a, $role);
        $this->emailLibre($email);
        $id = (new UtilisateursRepository($this->pdo, $entrepriseId))->create([
            'nom' => $nom, 'email' => $email, 'role' => $role, 'actif' => 1, 'doit_changer_mdp' => 0,
            'password_hash' => password_hash(bin2hex(random_bytes(24)), PASSWORD_DEFAULT),
        ]);
        Limites::verifierComptes($this->pdo, $entrepriseId, $a, $role);

        return $id;
    }

    private function exigerRole(array $abonnement, string $role): void
    {
        if ($role === 'preparateur' && !CatalogueForfaits::aFonction((string) $abonnement['forfait'], 'preparation')) {
            throw new \DomainException('Le rôle préparateur demande le forfait Frais & Magasins.');
        }
    }

    public function ajouterCompte(string $entrepriseId, array $demande): array
    {
        $journal = $this->transaction(function () use ($entrepriseId, $demande): int {
            $this->entreprise($entrepriseId);
            $id = $this->creerCompte($entrepriseId, $demande);

            return $this->consigner('compte.ajoute', $entrepriseId, $id, 'Compte ajouté : ' . trim((string) $demande['nom']), [['type' => 'invitation', 'id' => $id]]);
        });

        return $this->expedier($journal);
    }

    /**
     * Change un compte d'entreprise : un NOUVEAU compte est créé, l'ancien est désactivé.
     * `entreprise_id` n'est jamais modifié sur un compte existant. Dans une transaction.
     *
     * @return array{id: string, message: array<string, mixed>, aVenir: int, nom: string}
     */
    private function transferer(string $utilisateurId, string $cibleId, string $role): array
    {
        $u = $this->compte($utilisateurId, true);
        $source = (string) $u['entreprise_id'];
        if ((int) $u['proprietaire'] === 1) {
            throw new \DomainException('Ce compte ne peut pas changer d’entreprise.');
        }
        if ((int) $u['actif'] !== 1 || $source === $cibleId || !in_array($role, self::ROLES, true)) {
            throw new \DomainException('Ce changement n’est pas possible pour ce compte.');
        }
        if ($this->valeur("SELECT COUNT(*) FROM tournees WHERE chauffeur_id = ? AND statut = 'en_cours'", [$utilisateurId]) > 0) {
            throw new \DomainException($u['nom'] . ' a une tournée en cours. Attendez la fin.');
        }
        $this->autreAdmin($u);
        $cible = $this->entreprise($cibleId);
        $a = $this->abonnement($cibleId, true);
        $this->exigerRole($a, $role);
        $aVenir = $this->valeur("SELECT COUNT(*) FROM tournees WHERE chauffeur_id = ? AND date >= CURDATE() AND statut <> 'terminee'", [$utilisateurId]);

        $ancienDeLaCible = $this->une('SELECT id, actif FROM utilisateurs WHERE entreprise_id = ? AND email = ? FOR UPDATE', [$cibleId, $u['email']]);
        if ($ancienDeLaCible !== null && (int) $ancienDeLaCible['actif'] === 1) {
            throw new \DomainException('Ce compte existe déjà dans cette entreprise.');
        }
        $domicile = [$u['domicile_libelle'] ?? null, $u['domicile_lat'] ?? null, $u['domicile_lng'] ?? null];
        if ($ancienDeLaCible !== null) {
            // Retour dans une ancienne entreprise : son ancien compte y est repris.
            $nouveau = (string) $ancienDeLaCible['id'];
            $this->executer(
                'UPDATE utilisateurs SET nom = ?, telephone = ?, password_hash = ?, role = ?, actif = 1, doit_changer_mdp = ?, deplace_vers = NULL WHERE id = ?',
                [$u['nom'], $u['telephone'], $u['password_hash'], $role, $u['doit_changer_mdp'], $nouveau]
            );
        } else {
            $nouveau = (new UtilisateursRepository($this->pdo, $cibleId))->create([
                'nom' => $u['nom'], 'email' => $u['email'], 'telephone' => $u['telephone'], 'password_hash' => $u['password_hash'],
                'role' => $role, 'actif' => 1, 'doit_changer_mdp' => (int) $u['doit_changer_mdp'],
            ]);
        }
        $this->executer('UPDATE utilisateurs SET domicile_libelle = ?, domicile_lat = ?, domicile_lng = ? WHERE id = ?', [...$domicile, $nouveau]);
        Limites::verifierComptes($this->pdo, $cibleId, $a, $role);
        $this->executer('UPDATE utilisateurs SET actif = 0, deplace_vers = ? WHERE id = ?', [$nouveau, $utilisateurId]);
        $this->fermerAcces($utilisateurId);
        $avant = (string) $this->entreprise($source)['nom'];

        return [
            'id' => $nouveau,
            'nom' => (string) $u['nom'],
            'aVenir' => $aVenir,
            'message' => [
                'type' => 'message', 'a' => $u['email'],
                'sujet' => 'Vous rejoignez ' . $cible['nom'],
                'titre' => 'Vous changez d’entreprise.',
                'phrase' => 'Votre compte est maintenant rattaché à ' . $cible['nom'] . '. Votre mot de passe ne change pas.',
                'lignes' => [['Avant', $avant], ['Maintenant', (string) $cible['nom']], ['Votre rôle', Courriels::role($role)]],
                'note' => 'Ce changement est une erreur ? Répondez à cet e-mail.',
            ],
        ];
    }

    public function deplacer(string $utilisateurId, string $cibleId, string $role): array
    {
        $aVenir = 0;
        $journal = $this->transaction(function () use ($utilisateurId, $cibleId, $role, &$aVenir): int {
            $source = (string) $this->compte($utilisateurId)['entreprise_id'];
            $t = $this->transferer($utilisateurId, $cibleId, $role);
            $aVenir = $t['aVenir'];
            $this->consigner('compte.parti', $source, $utilisateurId, 'Compte déplacé : ' . $t['nom']);

            return $this->consigner('compte.deplace', $cibleId, $t['id'], 'Compte arrivé : ' . $t['nom'], [$t['message']]);
        });

        return $this->expedier($journal) + ['aVenir' => $aVenir];
    }

    // ------------------------------------------------------------------ Création d'une entreprise

    public function chercherSiren(string $siren): array
    {
        $siren = Siren::normaliser($siren);
        if (!Siren::valide($siren)) {
            throw new \DomainException('Le numéro SIREN n’est pas valide.');
        }
        $existante = $this->une('SELECT id, nom FROM entreprises WHERE siren = ? LIMIT 1', [$siren]);

        return ['existante' => $existante, 'fiche' => $existante === null ? Siren::chercher($siren) : null];
    }

    public function creer(array $demande): array
    {
        $v = self::donnees($demande);
        if ($v['siren'] === '') {
            throw new \DomainException('Le numéro SIREN est obligatoire.');
        }
        $comptes = array_values(array_filter((array) ($demande['comptes'] ?? []), 'is_array'));
        $chauffeursDemandes = count(array_filter($comptes, static fn (array $c): bool => ($c['role'] ?? '') === 'chauffeur'));
        if (!in_array('admin', array_column($comptes, 'role'), true)) {
            throw new \DomainException('Ajoutez au moins un administrateur.');
        }
        [$forfait, $chauffeurs, $fin] = self::plan($demande, $chauffeursDemandes);
        $nom = CatalogueForfaits::nom($forfait);

        $journal = $this->transaction(function () use ($v, $comptes, $forfait, $chauffeurs, $fin, $nom): int {
            $this->sirenLibre($v['siren']);
            $id = Repository::uuid();
            (new EntreprisesRepository($this->pdo, $id))->create($id, $v['nom']);
            $this->ecrireDonnees($id, $v);
            $this->ecrireOffre($id, $forfait, $chauffeurs, $fin);
            $this->executer('INSERT IGNORE INTO essais_siren (siren) VALUES (?)', [$v['siren']]);
            $messages = [];
            foreach ($comptes as $c) {
                if (($c['type'] ?? '') === 'existant') {
                    $messages[] = $this->transferer((string) ($c['id'] ?? ''), $id, (string) ($c['role'] ?? ''))['message'];
                } else {
                    $nouveau = $this->creerCompte($id, $c);
                    $messages[] = ['type' => 'invitation', 'id' => $nouveau, 'forfait' => $nom, 'duree' => $fin === null ? null : 'Jusqu’au ' . Courriels::date($fin)];
                }
            }

            return $this->consigner('entreprise.creee', $id, null, 'Entreprise créée, forfait ' . $nom, $messages);
        });
        $ligne = $this->une('SELECT entreprise_id FROM administration_journal WHERE id = ?', [$journal]);

        return $this->expedier($journal) + ['id' => $ligne['entreprise_id'] ?? null, 'emails' => count($comptes)];
    }
}
