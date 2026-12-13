<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Support\HttpMultiClient;
use PrimeLogistics\Support\Logger;
use RuntimeException;

/**
 * Envoi de notifications Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID ES256)
 * en PHP natif via OpenSSL, sans dépendance externe.
 */
final class WebPushService
{
    private const MAX_PLAINTEXT_BYTES = 3800;
    private const RECORD_SIZE = 4096;

    /** @var callable */
    private $transport;
    private static ?string $acteurCourantId = null;
    private static ?\Closure $planificateurTest = null;

    /**
     * @param array<string, mixed> $config Section `push` de la configuration.
     * @param callable|null $transport fn(array $requests): array (tests / HttpMultiClient::postMany)
     */
    public function __construct(
        private readonly PushAbonnementsRepository $repo,
        private readonly array $config,
        ?callable $transport = null,
        private readonly ?Logger $logger = null
    ) {
        $this->transport = $transport ?? static fn (array $requests): array => (new HttpMultiClient())->postMany($requests);
    }

    public static function setActeurCourant(?string $userId): void
    {
        self::$acteurCourantId = $userId !== null && $userId !== '' ? $userId : null;
    }

    public static function acteurCourant(): ?string
    {
        return self::$acteurCourantId;
    }

    public function estActif(): bool
    {
        return !empty($this->config['enabled'])
            && trim((string) ($this->config['vapid_public'] ?? '')) !== ''
            && trim((string) ($this->config['vapid_private'] ?? '')) !== '';
    }

    /**
     * Contrôle complet de la configuration VAPID sans jamais exposer les clés.
     *
     * @param array<string, mixed> $config
     * @return array{enabled: bool, cle_publique_valide: bool, cle_privee_valide: bool, subject: string}
     */
    public static function diagnosticConfig(array $config): array
    {
        $public = trim((string) ($config['vapid_public'] ?? ''));
        $private = trim((string) ($config['vapid_private'] ?? ''));
        $enabled = !empty($config['enabled']) && $public !== '' && $private !== '';

        $rawPub = $public !== '' ? self::base64UrlDecode($public) : '';
        $clePubliqueValide = strlen($rawPub) === 65 && $rawPub[0] === "\x04";

        $clePriveeValide = false;
        if ($private !== '') {
            $privKey = @openssl_pkey_get_private($private);
            if ($privKey !== false) {
                $der = '';
                $clePriveeValide = @openssl_sign('prime-logistics-diagnostic', $der, $privKey, OPENSSL_ALGO_SHA256) === true
                    && $der !== '';
            }
        }

        return [
            'enabled' => $enabled,
            'cle_publique_valide' => $clePubliqueValide,
            'cle_privee_valide' => $clePriveeValide,
            'subject' => trim((string) ($config['subject'] ?? '')) ?: 'mailto:contact@primevisionsolutions.fr',
        ];
    }

    public static function opensslEcDisponible(): bool
    {
        return self::nouvelleCleP256() !== false;
    }

    public static function base64UrlEncode(string $bin): string
    {
        return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
    }

    public static function base64UrlDecode(string $b64u): string
    {
        $pad = strlen($b64u) % 4;
        if ($pad > 0) {
            $b64u .= str_repeat('=', 4 - $pad);
        }
        $decoded = base64_decode(strtr($b64u, '-_', '+/'), true);

        return $decoded === false ? '' : $decoded;
    }

    public static function endpointAutorise(string $endpoint): bool
    {
        if (strlen($endpoint) > 500 || !str_starts_with($endpoint, 'https://')) {
            return false;
        }
        $parts = parse_url($endpoint);
        if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https') {
            return false;
        }
        $host = strtolower((string) ($parts['host'] ?? ''));
        if ($host === '') {
            return false;
        }
        if ($host === 'web.push.apple.com'
            || str_ends_with($host, '.push.apple.com')
            || $host === 'fcm.googleapis.com'
            || $host === 'updates.push.services.mozilla.com'
            || str_ends_with($host, '.notify.windows.com')
        ) {
            return true;
        }

        return false;
    }

    /** Convertit une signature ECDSA ASN.1 DER vers le format brut R‖S (64 octets) exigé par ES256. */
    public static function derVersRawRs(string $der): string
    {
        $len = strlen($der);
        if ($len < 8 || ord($der[0]) !== 0x30) {
            throw new RuntimeException('Signature DER invalide.');
        }
        $offset = 1;
        $seqLen = ord($der[$offset++]);
        if (($seqLen & 0x80) !== 0) {
            $bytes = $seqLen & 0x7f;
            $offset += $bytes;
        }
        if ($offset >= $len || ord($der[$offset++]) !== 0x02) {
            throw new RuntimeException('Composante R DER invalide.');
        }
        $rLen = ord($der[$offset++]);
        $r = substr($der, $offset, $rLen);
        $offset += $rLen;

        if ($offset >= $len || ord($der[$offset++]) !== 0x02) {
            throw new RuntimeException('Composante S DER invalide.');
        }
        $sLen = ord($der[$offset++]);
        $s = substr($der, $offset, $sLen);

        $rClean = str_pad(substr(ltrim($r, "\x00"), -32), 32, "\x00", STR_PAD_LEFT);
        $sClean = str_pad(substr(ltrim($s, "\x00"), -32), 32, "\x00", STR_PAD_LEFT);

        return $rClean . $sClean;
    }

    /**
     * Chiffre un message Web Push selon la RFC 8291 (`aes128gcm`).
     *
     * @param array{private_pem?: string, public_raw?: string, salt?: string}|null $fixedEphemeral Réservé aux vecteurs de test.
     */
    public static function chiffrerPayload(
        string $plaintext,
        string $userPublicKeyRaw,
        string $authSecretRaw,
        ?array $fixedEphemeral = null
    ): string {
        if (strlen($userPublicKeyRaw) !== 65 || $userPublicKeyRaw[0] !== "\x04") {
            throw new RuntimeException('Clé publique p256dh invalide.');
        }
        if (strlen($authSecretRaw) !== 16) {
            throw new RuntimeException('Secret auth invalide.');
        }
        if (strlen($plaintext) > self::MAX_PLAINTEXT_BYTES) {
            throw new RuntimeException('Charge Web Push trop volumineuse.');
        }

        if ($fixedEphemeral !== null
            && isset($fixedEphemeral['private_pem'], $fixedEphemeral['public_raw'], $fixedEphemeral['salt'])
        ) {
            $localKey = openssl_pkey_get_private((string) $fixedEphemeral['private_pem']);
            $asPublicRaw = (string) $fixedEphemeral['public_raw'];
            $salt = (string) $fixedEphemeral['salt'];
        } else {
            $localKey = self::nouvelleCleP256();
            $details = openssl_pkey_get_details($localKey);
            $x = str_pad((string) ($details['ec']['x'] ?? ''), 32, "\x00", STR_PAD_LEFT);
            $y = str_pad((string) ($details['ec']['y'] ?? ''), 32, "\x00", STR_PAD_LEFT);
            $asPublicRaw = "\x04" . $x . $y;
            $salt = random_bytes(16);
        }
        if ($localKey === false) {
            throw new RuntimeException('Clé éphémère P-256 impossible à initialiser.');
        }

        $peerKey = openssl_pkey_get_public(self::ecPublicKeyToPem($userPublicKeyRaw));
        if ($peerKey === false) {
            throw new RuntimeException('Clé publique destinataire invalide.');
        }

        $ecdhSecret = openssl_pkey_derive($peerKey, $localKey, 32);
        if (!is_string($ecdhSecret) || $ecdhSecret === '') {
            throw new RuntimeException('Dérivation ECDH impossible.');
        }
        $ecdhSecret = str_pad($ecdhSecret, 32, "\x00", STR_PAD_LEFT);

        // RFC 8291 §3.3 / §3.4 : HKDF-SHA256
        $prkKey = hash_hmac('sha256', $ecdhSecret, $authSecretRaw, true);
        $keyInfo = "WebPush: info\x00" . $userPublicKeyRaw . $asPublicRaw;
        $ikm = hash_hmac('sha256', $keyInfo . "\x01", $prkKey, true);

        $prk = hash_hmac('sha256', $ikm, $salt, true);
        $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\x00\x01", $prk, true), 0, 16);
        $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\x00\x01", $prk, true), 0, 12);

        $tag = '';
        $ciphertext = openssl_encrypt($plaintext . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        if (!is_string($ciphertext) || strlen($tag) !== 16) {
            throw new RuntimeException('Chiffrement AES-128-GCM impossible.');
        }

        // En-tête de 86 octets : sel (16) + taille d'enregistrement (4) + len clé (1) + clé publique AS (65).
        $header = $salt . pack('N', self::RECORD_SIZE) . chr(65) . $asPublicRaw;

        return $header . $ciphertext . $tag;
    }

    /** Construit un PEM SubjectPublicKeyInfo P-256 depuis une clé publique brute non compressée de 65 octets. */
    public static function ecPublicKeyToPem(string $raw65): string
    {
        $der = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200') . $raw65;

        return "-----BEGIN PUBLIC KEY-----\n"
            . chunk_split(base64_encode($der), 64, "\n")
            . "-----END PUBLIC KEY-----\n";
    }

    /** Construit un PEM EC PRIVATE KEY P-256 (RFC 5915) depuis un scalaire 32 o et sa clé publique 65 o (tests). */
    public static function ecPrivateKeyFromRaw32(string $raw32, string $rawPub65): string
    {
        $der = hex2bin('30770201010420')
            . str_pad($raw32, 32, "\x00", STR_PAD_LEFT)
            . hex2bin('a00a06082a8648ce3d030107a144034200')
            . $rawPub65;

        return "-----BEGIN EC PRIVATE KEY-----\n"
            . chunk_split(base64_encode($der), 64, "\n")
            . "-----END EC PRIVATE KEY-----\n";
    }

    /** Envoie un push à tous les abonnements d'un utilisateur. */
    public function envoyer(string $userId, array $message): void
    {
        if (!$this->estActif() || $userId === '') {
            return;
        }
        $abonnements = $this->repo->pourUtilisateur($userId);
        $this->envoyerAbonnements($abonnements, $message);
    }

    /** Envoie un push d'échec aux admins/dispatchers ayant activé `echecs`, sauf l'auteur. */
    public function envoyerEncadrementEchec(string $auteurUserId, array $message): void
    {
        if (!$this->estActif()) {
            return;
        }
        $abonnements = $this->repo->pourEncadrementEchecs($auteurUserId);
        $this->envoyerAbonnements($abonnements, $message);
    }

    /** Permet d'intercepter la planification dans les tests unitaires. */
    public static function setPlanificateur(?callable $fn = null): void
    {
        self::$planificateurTest = $fn !== null ? \Closure::fromCallable($fn) : null;
    }

    /**
     * Planifie l'exécution après l'envoi de la réponse HTTP (`fastcgi_finish_request()` si disponible).
     */
    public static function planifier(callable $fn): void
    {
        if (self::$planificateurTest !== null) {
            (self::$planificateurTest)($fn);

            return;
        }
        if (PHP_SAPI === 'cli') {
            return; // En CLI / tests unitaires, les appels explicites contrôlent l'exécution.
        }
        register_shutdown_function(static function () use ($fn): void {
            if (function_exists('fastcgi_finish_request')) {
                @fastcgi_finish_request();
            }
            try {
                $fn();
            } catch (\Throwable) {
                // Jamais d'erreur fatale en fin de requête.
            }
        });
    }

    /**
     * Envoie immédiatement une notification de test aux appareils d'un utilisateur
     * (sans exclusion de l'auteur et sans report en fin de requête).
     *
     * @param array{id?: string, title: string, body: string, url?: string, tag?: string, topic?: string} $message
     * @return array{appareils: int, resultats: list<array{domaine: string, status: int, body: string}>}
     */
    public function envoyerTestUtilisateur(string $userId, array $message): array
    {
        if (!$this->estActif() || $userId === '') {
            return ['appareils' => 0, 'resultats' => []];
        }
        $abonnements = $this->repo->pourUtilisateur($userId);
        if ($abonnements === []) {
            return ['appareils' => 0, 'resultats' => []];
        }
        $resultats = $this->envoyerAbonnements($abonnements, $message);

        return [
            'appareils' => count($resultats),
            'resultats' => $resultats,
        ];
    }

    /**
     * @param list<array<string, mixed>> $abonnements
     * @param array{id?: string, title: string, body: string, url?: string, tag?: string, topic?: string} $message
     * @return list<array{domaine: string, status: int, body: string}>
     */
    public function envoyerAbonnements(array $abonnements, array $message): array
    {
        if (!$this->estActif() || $abonnements === []) {
            return [];
        }
        $payloadJson = json_encode([
            'id' => (string) ($message['id'] ?? ''),
            'title' => (string) ($message['title'] ?? 'Prime Logistics'),
            'body' => (string) ($message['body'] ?? ''),
            'url' => (string) ($message['url'] ?? '/'),
            'tag' => (string) ($message['tag'] ?? 'prime-notif'),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (!is_string($payloadJson)) {
            return [];
        }

        $ttl = max(60, (int) ($this->config['ttl_s'] ?? 86400));
        $timeout = max(1, (int) ($this->config['timeout_s'] ?? 5));
        $vapidPublic = trim((string) ($this->config['vapid_public'] ?? ''));
        $topic = isset($message['topic']) ? preg_replace('/[^a-zA-Z0-9._-]/', '', (string) $message['topic']) : '';
        $requests = [];
        $parCle = [];
        $resultats = [];

        foreach ($abonnements as $abo) {
            $id = (string) ($abo['id'] ?? '');
            $endpoint = (string) ($abo['endpoint'] ?? '');
            if ($id === '' || !self::endpointAutorise($endpoint)) {
                continue;
            }
            $userPub = self::base64UrlDecode((string) ($abo['p256dh'] ?? ''));
            $authSec = self::base64UrlDecode((string) ($abo['auth'] ?? ''));
            try {
                $body = self::chiffrerPayload($payloadJson, $userPub, $authSec);
                $jwt = $this->signatureVapid($endpoint);
            } catch (\Throwable $err) {
                $this->journaliser('warning', 'WebPush : chiffrement/signature impossible', $endpoint, $err->getMessage());
                $resultats[] = [
                    'domaine' => (string) (parse_url($endpoint, PHP_URL_HOST) ?: 'inconnu'),
                    'status' => 0,
                    'body' => mb_substr($err->getMessage(), 0, 300),
                ];
                continue;
            }
            $headers = [
                'Authorization: vapid t=' . $jwt . ', k=' . $vapidPublic,
                'Content-Encoding: aes128gcm',
                'Content-Type: application/octet-stream',
                'TTL: ' . $ttl,
                'Urgency: high',
            ];
            if ($topic !== '') {
                $headers[] = 'Topic: ' . substr($topic, 0, 32);
            }
            $requests[$id] = [
                'url' => $endpoint,
                'headers' => $headers,
                'body' => $body,
                'timeout' => $timeout,
            ];
            $parCle[$id] = $endpoint;
        }

        if ($requests === []) {
            return $resultats;
        }

        try {
            $responses = ($this->transport)($requests);
        } catch (\Throwable $err) {
            $this->journaliser('error', 'WebPush : échec transport parallèle', '', $err->getMessage());
            return $resultats;
        }

        $statuts = [];
        foreach ($responses as $id => $resp) {
            $status = (int) ($resp['status'] ?? 0);
            $endpoint = $parCle[(string) $id] ?? '';
            $domaine = $endpoint !== '' ? (string) (parse_url($endpoint, PHP_URL_HOST) ?: 'inconnu') : 'inconnu';
            $bodyBrut = is_string($resp['body'] ?? null) ? trim($resp['body']) : '';
            $bodyCourt = mb_substr((string) preg_replace('/[\r\n\t]+/', ' ', $bodyBrut), 0, 300);
            $statuts[] = $status;

            if ($status === 404 || $status === 410) {
                $this->repo->supprimer((string) $id);
                $this->journaliser('warning', 'WebPush : refus service push', $endpoint, "HTTP $status", $bodyCourt);
            } elseif ($status >= 200 && $status < 300) {
                $this->repo->marquerSucces((string) $id);
            } else {
                $this->repo->marquerEchec((string) $id);
                $this->journaliser('warning', 'WebPush : refus service push', $endpoint, "HTTP $status", $bodyCourt);
            }

            $resultats[] = [
                'domaine' => $domaine,
                'status' => $status,
                'body' => ($status >= 200 && $status < 300) ? '' : $bodyCourt,
            ];
        }

        $this->logger?->log('info', 'WebPush envoyé', [
            'appareils' => count($requests),
            'statuts' => $statuts,
        ]);

        return $resultats;
    }

    private function signatureVapid(string $endpoint): string
    {
        $parts = parse_url($endpoint);
        $scheme = strtolower((string) ($parts['scheme'] ?? 'https'));
        $host = strtolower((string) ($parts['host'] ?? ''));
        $port = isset($parts['port']) ? ':' . (int) $parts['port'] : '';
        $aud = $scheme . '://' . $host . $port;

        $header = self::base64UrlEncode((string) json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
        $claims = self::base64UrlEncode((string) json_encode([
            'aud' => $aud,
            'exp' => time() + 43200,
            'sub' => (string) ($this->config['subject'] ?? 'mailto:contact@primevisionsolutions.fr'),
        ], JSON_UNESCAPED_SLASHES));

        $signingInput = $header . '.' . $claims;
        $privKey = openssl_pkey_get_private((string) ($this->config['vapid_private'] ?? ''));
        if ($privKey === false) {
            throw new RuntimeException('Clé privée VAPID invalide.');
        }

        $der = '';
        if (!openssl_sign($signingInput, $der, $privKey, OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Signature VAPID impossible.');
        }
        $rawRs = self::derVersRawRs($der);

        return $signingInput . '.' . self::base64UrlEncode($rawRs);
    }

    private function journaliser(string $niveau, string $message, string $endpoint, string $detail, string $body = ''): void
    {
        $domaine = $endpoint !== '' ? (string) (parse_url($endpoint, PHP_URL_HOST) ?: 'inconnu') : '';
        $ctx = [
            'domaine' => $domaine,
            'detail' => $detail,
        ];
        if ($body !== '') {
            $ctx['reponse'] = mb_substr($body, 0, 300);
        }
        $this->logger?->log($niveau, $message, $ctx);
    }

    /** @return \OpenSSLAsymmetricKey|false */
    private static function nouvelleCleP256(): mixed
    {
        $base = ['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC];
        $key = @openssl_pkey_new($base);
        if ($key !== false) {
            return $key;
        }
        $candidates = [
            dirname(PHP_BINARY) . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf',
            PHP_SYSCONFDIR . DIRECTORY_SEPARATOR . 'openssl.cnf',
        ];
        foreach ($candidates as $path) {
            if (is_file($path)) {
                $key = @openssl_pkey_new($base + ['config' => $path]);
                if ($key !== false) {
                    return $key;
                }
            }
        }

        return false;
    }
}
