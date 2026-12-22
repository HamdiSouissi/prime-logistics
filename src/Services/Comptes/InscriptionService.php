<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Comptes;

use PrimeLogistics\Config;
use PrimeLogistics\Repositories\EntreprisesRepository;
use PrimeLogistics\Repositories\Repository;
use PrimeLogistics\Repositories\UtilisateursRepository;
use PrimeLogistics\Services\Emails\Courriels;
use PrimeLogistics\Services\Forfaits\CatalogueForfaits;

/**
 * Inscription d'une entreprise : saisie, code par e-mail, puis création en une
 * seule transaction. La réponse ne révèle jamais qu'une adresse existe déjà.
 */
final class InscriptionService
{
    private const VALIDITE_CODE_S = 900;
    private const ESSAIS_MAX = 5;
    private const ENVOIS_PAR_HEURE = 3;
    private const DELAI_RENVOI_S = 60;
    private const INSCRIPTIONS_PAR_HEURE = 5;

    public function __construct(private readonly \PDO $pdo)
    {
    }

    public static function versionCgv(): string
    {
        return (string) Config::get('legal.cgv_version', '2026-12');
    }

    /**
     * @param array<string, mixed> $saisie
     * @return string identifiant de l'inscription
     * @throws \DomainException message affichable
     */
    public function demander(array $saisie, string $ip): string
    {
        $texte = static fn (string $cle, int $max): string => mb_substr(
            trim((string) preg_replace('/[\x00-\x1F\x7F]+/', ' ', is_string($saisie[$cle] ?? null) ? $saisie[$cle] : '')),
            0,
            $max
        );
        $siren = Siren::normaliser($texte('siren', 20));
        $nom = $texte('nom', 120);
        $adresse = $texte('adresse_siege', 200);
        $contact = $texte('contact_nom', 120);
        $telephone = $texte('telephone', 40);
        $email = mb_strtolower($texte('email', 190));
        $motDePasse = is_string($saisie['password'] ?? null) ? $saisie['password'] : '';
        if (!Siren::valide($siren)) {
            throw new \DomainException('Ce numéro SIREN n’est pas valide.');
        }
        if ($nom === '' || $adresse === '') {
            throw new \DomainException('Renseignez le nom et l’adresse de votre entreprise.');
        }
        if ($contact === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new \DomainException('Renseignez votre nom et un e-mail valide.');
        }
        if (mb_strlen($motDePasse) < 10 || strlen($motDePasse) > 72) {
            throw new \DomainException('Le mot de passe doit faire au moins 10 caractères et 72 au maximum.');
        }
        if (empty($saisie['cgv'])) {
            throw new \DomainException('Acceptez les conditions générales et la politique de confidentialité.');
        }
        $this->refuserSirenActif($siren);

        $ipHash = hash('sha256', $ip);
        $uneHeure = date('Y-m-d H:i:s', time() - 3600);
        if ($this->compter('SELECT COUNT(*) FROM inscriptions WHERE ip_hash = ? AND cree_le > ?', [$ipHash, $uneHeure])
            >= self::INSCRIPTIONS_PAR_HEURE
        ) {
            throw new \DomainException('Trop d’inscriptions depuis ce réseau. Réessayez dans une heure.');
        }
        $this->controlerEnvois($email);

        $depot = is_array($saisie['depot'] ?? null) ? $saisie['depot'] : null;
        $lat = is_numeric($depot['lat'] ?? null) ? (float) $depot['lat'] : null;
        $lng = is_numeric($depot['lng'] ?? null) ? (float) $depot['lng'] : null;
        $situe = $lat !== null && $lng !== null && abs($lat) <= 90 && abs($lng) <= 180;
        $label = $situe && is_string($depot['label'] ?? null) ? mb_substr(trim($depot['label']), 0, 200) : null;
        $type = in_array($saisie['type_livraison'] ?? null, ['magasins', 'boutiques', 'les_deux'], true)
            ? $saisie['type_livraison']
            : null;
        $existant = $this->compter('SELECT COUNT(*) FROM utilisateurs WHERE email = ?', [$email]) > 0;

        $id = Repository::uuid();
        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $maintenant = date('Y-m-d H:i:s');
        $this->pdo->prepare(
            'INSERT INTO inscriptions (id, siren, nom_entreprise, adresse_siege, depot_label, depot_lat, depot_lng,
                chauffeurs, type_livraison, contact_nom, telephone, email, compte_existant, code_hash, envois,
                envois_depuis, dernier_envoi, password_hash, cgv_version, cgv_acceptees_le, ip_hash, cree_le, expire_le)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)'
        )->execute([
            $id, $siren, $nom, $adresse, $label, $situe ? $lat : null, $situe ? $lng : null,
            max(1, min(99, (int) ($saisie['chauffeurs'] ?? 1))), $type, $contact, $telephone !== '' ? $telephone : null,
            $email, $existant ? 1 : 0,
            $existant ? hash('sha256', bin2hex(random_bytes(32))) : $this->empreinte($id, $code),
            $maintenant, $maintenant,
            password_hash($motDePasse, PASSWORD_DEFAULT),
            self::versionCgv(), $maintenant, $ipHash, $maintenant, date('Y-m-d H:i:s', time() + self::VALIDITE_CODE_S),
        ]);
        $this->envoyerCode($email, $code, $existant);

        return $id;
    }

    public function renvoyer(string $id): void
    {
        $inscription = $this->lire($id);
        if ($inscription === null) {
            throw new \DomainException('Cette inscription a expiré. Recommencez.');
        }
        $this->controlerEnvois((string) $inscription['email']);
        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $existant = !empty($inscription['compte_existant']);
        $maintenant = date('Y-m-d H:i:s');
        $this->pdo->prepare(
            'UPDATE inscriptions SET code_hash = ?, essais_code = 0, envois = envois + 1, dernier_envoi = ?, expire_le = ?
             WHERE id = ?'
        )->execute([
            $existant ? hash('sha256', bin2hex(random_bytes(32))) : $this->empreinte($id, $code),
            $maintenant, date('Y-m-d H:i:s', time() + self::VALIDITE_CODE_S), $id,
        ]);
        $this->envoyerCode((string) $inscription['email'], $code, $existant);
    }

    /**
     * Crée l'entreprise, le dépôt, l'administrateur et l'essai.
     *
     * @return array{entreprise_id: string, utilisateur_id: string, fin_le: string, essai_refuse: bool}
     */
    public function valider(string $id, string $code): array
    {
        // Le compteur d'essais doit rester enregistré même quand le code est faux.
        $this->pdo->prepare('UPDATE inscriptions SET essais_code = essais_code + 1 WHERE id = ? AND utilisee_le IS NULL AND essais_code < ?')
            ->execute([$id, self::ESSAIS_MAX + 1]);
        $inscription = $this->lire($id);
        if ($inscription === null || strtotime((string) $inscription['expire_le']) <= time()) {
            throw new \DomainException('Ce code a expiré. Demandez-en un nouveau.');
        }
        if ((int) $inscription['essais_code'] > self::ESSAIS_MAX) {
            throw new \DomainException('Trop d’essais. Demandez un nouveau code.');
        }
        if (!hash_equals((string) $inscription['code_hash'], $this->empreinte($id, $code))) {
            throw new \DomainException('Ce code n’est pas le bon.');
        }

        return Repository::enTransaction($this->pdo, function () use ($id): array {
            $verrou = $this->pdo->prepare('SELECT * FROM inscriptions WHERE id = ? AND utilisee_le IS NULL FOR UPDATE');
            $verrou->execute([$id]);
            $i = $verrou->fetch(\PDO::FETCH_ASSOC);
            if ($i === false
                || $this->compter('SELECT COUNT(*) FROM utilisateurs WHERE email = ?', [$i['email']]) > 0
            ) {
                throw new \DomainException('Ce code a expiré. Demandez-en un nouveau.');
            }
            $this->refuserSirenActif((string) $i['siren']);

            $entrepriseId = Repository::uuid();
            (new EntreprisesRepository($this->pdo, $entrepriseId))->create($entrepriseId, (string) $i['nom_entreprise']);
            $this->pdo->prepare(
                'UPDATE entreprises SET siren = ?, adresse_siege = ?, telephone = ?, email_facturation = ?, type_livraison = ?,
                    depot_label = ?, depot_lat = ?, depot_lng = ? WHERE id = ?'
            )->execute([
                $i['siren'], $i['adresse_siege'], $i['telephone'], $i['email'], $i['type_livraison'],
                $i['depot_label'], $i['depot_lat'], $i['depot_lng'], $entrepriseId,
            ]);
            $utilisateurId = (new UtilisateursRepository($this->pdo, $entrepriseId))->create([
                'nom' => $i['contact_nom'],
                'email' => $i['email'],
                'telephone' => $i['telephone'],
                'password_hash' => $i['password_hash'],
                'role' => 'admin',
                'actif' => 1,
                'doit_changer_mdp' => 0,
            ]);
            // Un SIREN n'a droit qu'à un essai : l'insertion dit s'il était déjà connu.
            $essai = $this->pdo->prepare('INSERT IGNORE INTO essais_siren (siren) VALUES (?)');
            $essai->execute([$i['siren']]);
            $refuse = $essai->rowCount() === 0;
            $debut = date('Y-m-d H:i:s');
            $fin = $refuse ? $debut : date('Y-m-d H:i:s', strtotime('+' . CatalogueForfaits::DUREE_ESSAI_JOURS . ' days'));
            $this->pdo->prepare(
                "INSERT INTO abonnements (entreprise_id, forfait, mode, debut_le, fin_le) VALUES (?, 'essai', 'aucun', ?, ?)"
            )->execute([$entrepriseId, $debut, $fin]);
            $this->pdo->prepare('UPDATE inscriptions SET utilisee_le = ? WHERE id = ?')->execute([$debut, $id]);
            $this->pdo->prepare(
                "INSERT INTO administration_journal (auteur_id, auteur_nom, action, entreprise_id, utilisateur_id, apres)
                 VALUES (?, ?, 'inscription', ?, ?, ?)"
            )->execute([
                $utilisateurId, $i['contact_nom'], $entrepriseId, $utilisateurId,
                json_encode(['cgv_version' => $i['cgv_version'], 'cgv_acceptees_le' => $i['cgv_acceptees_le']]),
            ]);

            return ['entreprise_id' => $entrepriseId, 'utilisateur_id' => $utilisateurId, 'fin_le' => $fin, 'essai_refuse' => $refuse];
        });
    }

    private function refuserSirenActif(string $siren): void
    {
        $n = $this->compter(
            'SELECT COUNT(*) FROM entreprises e WHERE e.siren = ?
             AND EXISTS (SELECT 1 FROM utilisateurs u WHERE u.entreprise_id = e.id AND u.actif = 1)',
            [$siren]
        );
        if ($n > 0) {
            throw new \DomainException('Cette entreprise a déjà un compte. Contactez son administrateur, ou écrivez-nous.');
        }
    }

    private function controlerEnvois(string $email): void
    {
        $statement = $this->pdo->prepare(
            'SELECT COALESCE(SUM(envois), 0) AS envois, MAX(dernier_envoi) AS dernier
             FROM inscriptions WHERE email = ? AND envois_depuis > ?'
        );
        $statement->execute([$email, date('Y-m-d H:i:s', time() - 3600)]);
        $ligne = $statement->fetch(\PDO::FETCH_ASSOC);
        if ((int) $ligne['envois'] >= self::ENVOIS_PAR_HEURE) {
            throw new \DomainException('Trois codes ont déjà été envoyés. Réessayez dans une heure.');
        }
        if ($ligne['dernier'] !== null && strtotime((string) $ligne['dernier']) > time() - self::DELAI_RENVOI_S) {
            throw new \DomainException('Patientez une minute avant de demander un nouveau code.');
        }
    }

    private function envoyerCode(string $email, string $code, bool $existant): void
    {
        $courriels = new Courriels($this->pdo);
        $parti = $existant ? $courriels->compteExistant($email) : $courriels->codeInscription($email, $code);
        if (!$parti) {
            throw new \DomainException('L’e-mail n’a pas pu partir. Réessayez dans un instant.');
        }
    }

    private function empreinte(string $id, string $code): string
    {
        return hash('sha256', $id . ':' . $code);
    }

    private function lire(string $id): ?array
    {
        $statement = $this->pdo->prepare('SELECT * FROM inscriptions WHERE id = ? AND utilisee_le IS NULL');
        $statement->execute([$id]);
        $ligne = $statement->fetch(\PDO::FETCH_ASSOC);

        return $ligne === false ? null : $ligne;
    }

    private function compter(string $sql, array $valeurs): int
    {
        $statement = $this->pdo->prepare($sql);
        $statement->execute($valeurs);

        return (int) $statement->fetchColumn();
    }
}
