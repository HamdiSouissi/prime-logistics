<?php
declare(strict_types=1);

/**
 * Banc d'essai des suites V1.7 : base de TEST recréée, configuration à part (jamais de vrai
 * SMTP ni de vraie clé Stripe), faux Stripe en mémoire, e-mails relus dans storage/logs/mails/
 * et serveur HTTP de test.
 */
require_once __DIR__ . '/../../src/bootstrap.php';
require_once __DIR__ . '/test-server.php';

use PrimeLogistics\Config;
use PrimeLogistics\Services\Stripe\AbonnementStripe;
use PrimeLogistics\Services\Stripe\StripeClient;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Support\HttpClientRest;

const RACINE = __DIR__ . '/../..';

$GLOBALS['verifs'] = 0;
$GLOBALS['echecs'] = 0;
function verifier(string $libelle, bool $ok, string $detail = ''): void
{
    $GLOBALS['verifs']++;
    if (!$ok) {
        $GLOBALS['echecs']++;
    }
    echo ($ok ? 'OK ' : 'ÉCHEC ') . $libelle . (!$ok && $detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
}

/** Une section qui plante compte comme un échec, sans arrêter la suite. */
function section(string $titre, callable $travail): void
{
    echo "--- $titre\n";
    try {
        $travail();
    } catch (\Throwable $e) {
        verifier($titre . ' : exécution', false, $e::class . ' ' . $e->getMessage() . ' (' . basename($e->getFile()) . ':' . $e->getLine() . ')');
    }
}

function bilan(): never
{
    echo PHP_EOL . $GLOBALS['verifs'] . ' assertions, ' . $GLOBALS['echecs'] . ' échec(s)' . PHP_EOL;
    exit($GLOBALS['echecs'] === 0 ? 0 : 1);
}

function uuid(): string
{
    return sprintf('%04x%04x-%04x-4%03x-8%03x-%04x%04x%04x', random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff),
        random_int(0, 0xfff), random_int(0, 0xfff), random_int(0, 0xffff), random_int(0, 0xffff), random_int(0, 0xffff));
}

/** Client HTTP qui répond à la place de Stripe. */
final class FauxStripe implements HttpClientRest
{
    /** @var array<string, array<string, mixed>> objets par identifiant */
    public array $abonnements = [];
    public array $factures = [];
    public array $clients = [];
    /** @var list<array{string, string, array<mixed>}> */
    public array $appels = [];
    public array $paiements = [];
    public bool $panne = false;

    private function reponse(array $corps, int $statut = 200): array
    {
        return ['status' => $statut, 'body' => json_encode($corps), 'headers' => []];
    }

    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        return $this->traiter('GET', $url, '');
    }

    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        return $this->traiter('POST', $url, $body);
    }

    public function supprimer(string $url, array $headers = [], int $timeout = 10): array
    {
        return $this->traiter('DELETE', $url, '');
    }

    private function traiter(string $methode, string $url, string $corps): array
    {
        if ($this->panne) {
            throw new \RuntimeException('panne');
        }
        $chemin = (string) parse_url($url, PHP_URL_PATH);
        parse_str((string) parse_url($url, PHP_URL_QUERY), $requete);
        parse_str($corps, $envoi);
        $this->appels[] = [$methode, $chemin, $methode === 'POST' ? $envoi : $requete];
        if ($chemin === '/v1/prices') {
            $cle = $requete['lookup_keys'][0];

            return $this->reponse(['data' => [['id' => 'price_' . $cle]]]);
        }
        if ($chemin === '/v1/checkout/sessions') {
            return $this->reponse(['url' => 'https://checkout.test/session']);
        }
        if ($chemin === '/v1/billing_portal/sessions') {
            return $this->reponse(['url' => 'https://portail.test/']);
        }
        if ($chemin === '/v1/invoices/create_preview') {
            return $this->reponse(['amount_due' => 4200]);
        }
        if ($chemin === '/v1/invoice_payments') {
            return $this->reponse(['data' => [['invoice' => $this->paiements[$requete['payment']['payment_intent']] ?? '']]]);
        }
        if ($chemin === '/v1/customers' && $methode === 'POST') {
            $id = 'cus_' . bin2hex(random_bytes(6));
            $this->clients[$id] = ['id' => $id] + $envoi;

            return $this->reponse($this->clients[$id]);
        }
        if (preg_match('#^/v1/customers/([^/]+)$#', $chemin, $m) === 1) {
            return $this->reponse($this->clients[$m[1]] ?? ['id' => $m[1]]);
        }
        if ($chemin === '/v1/subscriptions') {
            return $this->reponse(['data' => array_values(array_filter($this->abonnements, static fn (array $a): bool => $a['customer'] === $requete['customer']))]);
        }
        if (preg_match('#^/v1/subscriptions/([^/]+)$#', $chemin, $m) === 1) {
            if ($methode === 'DELETE') {
                $this->abonnements[$m[1]]['status'] = 'canceled';
            }
            if ($methode === 'POST') {
                if (isset($envoi['cancel_at_period_end'])) {
                    $this->abonnements[$m[1]]['cancel_at_period_end'] = $envoi['cancel_at_period_end'] === 'true';
                }
                if (isset($envoi['items'][0]['quantity'])) {
                    $this->abonnements[$m[1]]['items']['data'][0]['quantity'] = (int) $envoi['items'][0]['quantity'];
                    $this->abonnements[$m[1]]['items']['data'][0]['price']['lookup_key'] = str_replace('price_', '', $envoi['items'][0]['price']);
                }
                if (isset($envoi['default_payment_method'])) {
                    $this->abonnements[$m[1]]['default_payment_method'] = $this->clients['pm'][$envoi['default_payment_method']]
                        ?? ['id' => $envoi['default_payment_method'], 'type' => 'card', 'card' => ['brand' => 'visa', 'last4' => '9999']];
                }
            }

            return $this->reponse($this->abonnements[$m[1]] ?? [], isset($this->abonnements[$m[1]]) ? 200 : 404);
        }
        if ($chemin === '/v1/invoices') {
            $liste = array_values(array_filter($this->factures, static fn (array $f): bool => $f['customer'] === $requete['customer']
                && (!isset($requete['status']) || $f['status'] === $requete['status'])));

            return $this->reponse(['data' => array_slice($liste, 0, (int) ($requete['limit'] ?? 10))]);
        }
        if (preg_match('#^/v1/invoices/([^/]+)$#', $chemin, $m) === 1) {
            return $this->reponse($this->factures[$m[1]] ?? [], isset($this->factures[$m[1]]) ? 200 : 404);
        }
        if (str_starts_with($chemin, '/v1/subscription_schedules')) {
            return $this->reponse(['id' => 'sub_sched_1', 'status' => 'active', 'phases' => [
                ['start_date' => time() - 86400, 'end_date' => time() + 86400 * 20, 'items' => [['price' => 'price_pl_pro_mensuel', 'quantity' => 3]], 'discounts' => []],
            ]]);
        }

        return $this->reponse(['error' => ['code' => 'inconnu']], 404);
    }

    /** Abonnement tel que Stripe le renvoie. */
    public function abonnement(string $client, string $forfait = 'pro', int $quantite = 3, array $plus = []): string
    {
        $id = 'sub_' . bin2hex(random_bytes(6));
        $this->abonnements[$id] = $plus + [
            'id' => $id, 'customer' => $client, 'status' => 'active', 'created' => time(),
            'cancel_at' => null, 'cancel_at_period_end' => false, 'schedule' => null,
            'default_payment_method' => ['id' => 'pm_1', 'type' => 'card', 'card' => ['brand' => 'visa', 'last4' => '4242']],
            'items' => ['data' => [['id' => 'si_1', 'quantity' => $quantite, 'current_period_end' => time() + 86400 * 25,
                'price' => ['id' => 'price_pl_' . $forfait . '_mensuel', 'lookup_key' => 'pl_' . $forfait . '_mensuel']]]],
        ];

        return $id;
    }

    /** Facture Stripe : HT 165 €, TVA 20 %. */
    public function facture(string $client, string $abonnement, string $statut = 'paid', array $plus = []): string
    {
        $id = 'in_' . bin2hex(random_bytes(6));
        $this->factures[$id] = $plus + [
            'id' => $id, 'customer' => $client, 'status' => $statut, 'total' => 19800, 'total_excluding_tax' => 16500,
            'total_taxes' => [['amount' => 3300]], 'total_discount_amounts' => [],
            'status_transitions' => ['paid_at' => $statut === 'paid' ? time() : null],
            'parent' => ['subscription_details' => ['subscription' => $abonnement]],
            'lines' => ['has_more' => false, 'data' => [['amount' => 16500, 'quantity' => 3, 'description' => '3 × Pro (à 55,00 € / mois)',
                'period' => ['start' => time(), 'end' => time() + 86400 * 30]]]],
        ];

        return $id;
    }

    public function compter(string $methode, string $motif): int
    {
        return count(array_filter($this->appels, static fn (array $a): bool => $a[0] === $methode && str_contains($a[1], $motif)));
    }
}

/** Base de test neuve, configuration de test chargée, nettoyage à la sortie. */
final class Banc
{
    public \PDO $pdo;
    public string $config;
    public array $db;
    private \PDO $racine;
    private array $mailsAvant;

    public function __construct(public readonly string $nom, public readonly int $port = 0, array $plus = [], ?string $sauterDepuis = null)
    {
        $this->db = (array) Config::get('db', []);
        try {
            $this->racine = new \PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', $this->db['host'] ?? '127.0.0.1', (int) ($this->db['port'] ?? 3306)),
                (string) ($this->db['user'] ?? 'root'), (string) ($this->db['password'] ?? ''), [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
        } catch (\Throwable $e) {
            echo 'MySQL indisponible : suite ignorée (' . $e->getMessage() . ")\n";
            exit(0);
        }
        $this->db['name'] = 'prime_logistics_test';
        $this->racine->exec('DROP DATABASE IF EXISTS `prime_logistics_test`');
        $this->racine->exec('CREATE DATABASE `prime_logistics_test` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        $this->configurer($plus);
        $this->pdo = Database::get(Config::all());
        $this->migrer(null, $sauterDepuis);
        $this->mailsAvant = glob(RACINE . '/storage/logs/mails/*.eml') ?: [];
        register_shutdown_function(function (): void {
            $this->racine->exec('DROP DATABASE IF EXISTS `prime_logistics_test`');
            @unlink($this->config);
            foreach (array_diff(glob(RACINE . '/storage/logs/mails/*.eml') ?: [], $this->mailsAvant) as $mail) {
                @unlink($mail);
            }
        });
    }

    public function migrer(?string $seulement = null, ?string $sauterDepuis = null): void
    {
        $fichiers = glob(RACINE . '/database/migrations/*.sql') ?: [];
        sort($fichiers);
        // Connexion à part : un fichier de migration contient plusieurs instructions.
        $multi = new \PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $this->db['host'] ?? '127.0.0.1', (int) ($this->db['port'] ?? 3306), $this->db['name']),
            (string) ($this->db['user'] ?? 'root'), (string) ($this->db['password'] ?? ''), [\PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION]);
        foreach ($fichiers as $fichier) {
            $version = basename($fichier);
            if (($seulement !== null && !str_starts_with($version, $seulement))
                || ($sauterDepuis !== null && strcmp($version, $sauterDepuis) >= 0)) {
                continue;
            }
            $multi->exec((string) file_get_contents($fichier));
        }
    }

    public function configurer(array $plus): void
    {
        $config = array_replace_recursive([
            'app' => ['env' => 'dev', 'allowed_origins' => ['http://127.0.0.1:' . $this->port], 'allow_test_tunnels' => false,
                'public_url' => 'http://127.0.0.1:' . $this->port, 'timezone' => 'Europe/Paris'],
            'osrm' => ['base_url' => 'http://127.0.0.1:5059', 'global_min_interval_s' => 0.0],
            'traffic' => ['provider' => 'none', 'tomtom_key' => '', 'monthly_quota' => 18000],
            'ai' => ['enabled' => false],
            'rate_limit' => ['auth' => ['login' => 500], 'default_read' => 2000, 'default_write' => 2000],
            'inscription' => ['ouverte' => true],
            'mail' => ['hote' => '', 'expediteur' => 'test@example.test', 'alerte_proprietaire' => 'alerte@example.test'],
            'stripe' => ['cle_secrete' => 'sk_test_faux', 'secret_webhook' => 'whsec_faux', 'taux_tva_id' => 'txr_faux'],
            'facturation' => ['raison_sociale' => 'PRIME VISION SOLUTIONS', 'forme' => 'SASU', 'adresse' => '25 rue de Ponthieu, 75008 Paris',
                'siret' => '13049357000019', 'tva_intra' => 'FR71130493570', 'email' => 'contact@example.test',
                'capital' => '1 000 €', 'rcs_ville' => 'Paris', 'penalites_taux' => '12 %', 'tva_taux' => 20],
            'legal' => ['cgv' => 'https://example.test/cgv', 'confidentialite' => 'https://example.test/c', 'mentions' => 'https://example.test/m'],
            'db' => ['host' => $this->db['host'] ?? '127.0.0.1', 'port' => (int) ($this->db['port'] ?? 3306), 'name' => $this->db['name'],
                'user' => $this->db['user'] ?? 'root', 'password' => $this->db['password'] ?? ''],
        ], $plus);
        $this->config = testConfigFile($this->nom, "<?php\nreturn " . var_export($config, true) . ";\n");
        Config::load($this->config);
    }

    public function sql(string $requete, array $valeurs = []): array
    {
        $s = $this->pdo->prepare($requete);
        $s->execute($valeurs);

        return $s->fetchAll(\PDO::FETCH_ASSOC);
    }

    public function un(string $requete, array $valeurs = []): mixed
    {
        $ligne = $this->sql($requete, $valeurs)[0] ?? null;

        return $ligne === null ? null : reset($ligne);
    }

    /** @return array{id: string, comptes: array<string, array{id: string, email: string}>} */
    public function entreprise(string $nom, string $forfait = 'interne', array $abonnement = [], array $roles = ['admin']): array
    {
        $id = uuid();
        $this->sql('INSERT INTO entreprises (id, nom) VALUES (?, ?)', [$id, $nom]);
        if ($forfait !== '') {
            $colonnes = ['entreprise_id' => $id, 'forfait' => $forfait] + $abonnement;
            $this->sql('INSERT INTO abonnements (' . implode(',', array_keys($colonnes)) . ') VALUES (' . rtrim(str_repeat('?,', count($colonnes)), ',') . ')', array_values($colonnes));
        }
        $comptes = [];
        foreach ($roles as $cle => $role) {
            $cle = is_string($cle) ? $cle : $role;
            $comptes[$cle] = $this->compte($id, $role, $cle . '.' . substr($id, 0, 8) . '@example.test');
        }

        return ['id' => $id, 'comptes' => $comptes];
    }

    /** @return array{id: string, email: string} */
    public function compte(string $entrepriseId, string $role, string $email): array
    {
        $id = uuid();
        $this->sql('INSERT INTO utilisateurs (id, entreprise_id, nom, email, password_hash, role, actif, doit_changer_mdp) VALUES (?, ?, ?, ?, ?, ?, 1, 0)',
            [$id, $entrepriseId, ucfirst($role) . ' Test', $email, password_hash('MotDePasse-1234', PASSWORD_DEFAULT), $role]);

        return ['id' => $id, 'email' => $email];
    }

    public function changer(string $entrepriseId, array $valeurs): void
    {
        $this->sql('UPDATE abonnements SET ' . implode(', ', array_map(static fn ($c) => "$c = ?", array_keys($valeurs))) . ' WHERE entreprise_id = ?',
            [...array_values($valeurs), $entrepriseId]);
    }

    public function abonnement(string $entrepriseId): array
    {
        return $this->sql('SELECT * FROM abonnements WHERE entreprise_id = ?', [$entrepriseId])[0] ?? [];
    }

    public function stripe(FauxStripe $faux, array $config = []): AbonnementStripe
    {
        return new AbonnementStripe($this->pdo, new StripeClient($config + (array) Config::get('stripe', []), false, $faux));
    }

    /** Repère les messages déjà écrits (plusieurs partent dans la même seconde). @return list<string> */
    public function marque(): array
    {
        return array_values(array_diff(glob(RACINE . '/storage/logs/mails/*.eml') ?: [], $this->mailsAvant));
    }

    /** Messages écrits depuis la marque, décodés. @return list<array{a: string, sujet: string, texte: string, brut: string}> */
    public function mails(array $marque = []): array
    {
        $fichiers = array_values(array_diff($this->marque(), $marque));

        return array_map(static function (string $f): array {
            $brut = (string) file_get_contents($f);
            preg_match('/^To: <([^>]+)>/m', $brut, $a);
            preg_match('/^Subject: (.+(?:\r\n .+)*)/m', $brut, $s);
            preg_match('#Content-Type: text/plain.*?base64\r\n\r\n(.*?)\r\n--#s', $brut, $t);

            return ['a' => $a[1] ?? '', 'sujet' => mb_decode_mimeheader(trim($s[1] ?? '')), 'texte' => (string) base64_decode($t[1] ?? ''), 'brut' => $brut];
        }, $fichiers);
    }

    public function nbMails(): int
    {
        return count($this->marque());
    }

    public function demarrer(): void
    {
        // Aucune requête ne doit quitter la machine : proxy mort pour le serveur de test.
        $serveur = testServerStart($this->port, ['-t', 'public'], [
            'PRIME_LOGISTICS_CONFIG' => $this->config,
            'https_proxy' => 'http://127.0.0.1:9', 'HTTPS_PROXY' => 'http://127.0.0.1:9',
            'http_proxy' => 'http://127.0.0.1:9', 'HTTP_PROXY' => 'http://127.0.0.1:9', 'NO_PROXY' => '', 'no_proxy' => '',
        ], (string) realpath(RACINE));
        if (!testServerWait($serveur)) {
            throw new \RuntimeException('Serveur de test non démarré.');
        }
    }

    /** @return array{status: int, code: string, message: string, data: array<mixed>, raw: string, cookie: ?string} */
    public function http(string $chemin, string $corps, array $entetes, string $methode = 'POST'): array
    {
        $cookie = null;
        $ch = curl_init('http://127.0.0.1:' . $this->port . $chemin);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true, CURLOPT_CUSTOMREQUEST => $methode, CURLOPT_TIMEOUT => 30, CURLOPT_PROXY => '',
            CURLOPT_HTTPHEADER => $entetes,
            CURLOPT_HEADERFUNCTION => static function ($ch, $ligne) use (&$cookie): int {
                if (preg_match('/^Set-Cookie: pl_session=([a-f0-9]{64})/i', trim($ligne), $m) === 1) {
                    $cookie = $m[1];
                }

                return strlen($ligne);
            },
        ] + ($methode === 'POST' ? [CURLOPT_POSTFIELDS => $corps] : []));
        $brut = (string) curl_exec($ch);
        $statut = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        $json = json_decode($brut, true);

        return ['status' => $statut, 'code' => (string) ($json['error']['code'] ?? ''), 'message' => (string) ($json['error']['message'] ?? ''),
            'data' => (array) ($json['data'] ?? []), 'raw' => $brut, 'cookie' => $cookie];
    }

    public function api(string $action, array $corps = [], ?array $session = null, bool $csrf = true): array
    {
        $entetes = ['Content-Type: application/json', 'X-Requested-With: PrimeLogistics', 'Origin: http://127.0.0.1:' . $this->port];
        if ($session !== null) {
            $entetes[] = 'Cookie: pl_session=' . $session['cookie'];
            if ($csrf) {
                $entetes[] = 'X-CSRF-Token: ' . $session['csrf'];
            }
        }

        return $this->http('/api/?action=' . $action, (string) json_encode((object) $corps), $entetes);
    }

    public function connexion(string $email, string $motDePasse = 'MotDePasse-1234'): array
    {
        $r = $this->api('auth.login', ['email' => $email, 'password' => $motDePasse]);
        if ($r['cookie'] === null) {
            throw new \RuntimeException('Connexion impossible : ' . $email . ' ' . $r['raw']);
        }

        return ['cookie' => $r['cookie'], 'csrf' => (string) ($r['data']['csrf'] ?? '')];
    }
}
