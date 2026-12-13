<?php
declare(strict_types=1);

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Security\Roles;
use PrimeLogistics\Services\WebPushService;

$checks = 0;
$failures = 0;
$check = static function (string $label, bool $ok, string $detail = '') use (&$checks, &$failures): void {
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;
};

// 1. Vecteur officiel RFC 8291 Annexe A (identité octet pour octet)
$plaintext = 'When I grow up, I want to be a watermelon';
$uaPublic = WebPushService::base64UrlDecode('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4');
$authSecret = WebPushService::base64UrlDecode('BTBZMqHH6r4Tts7J_aSIgg');
$salt = WebPushService::base64UrlDecode('DGv6ra1nlYgDCS1FRnbzlw');
$asPrivateRaw = WebPushService::base64UrlDecode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw');
$asPublicRaw = WebPushService::base64UrlDecode('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');

$asPrivatePem = WebPushService::ecPrivateKeyFromRaw32($asPrivateRaw, $asPublicRaw);
$encrypted = WebPushService::chiffrerPayload($plaintext, $uaPublic, $authSecret, [
    'private_pem' => $asPrivatePem,
    'public_raw' => $asPublicRaw,
    'salt' => $salt,
]);
$expectedB64u = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
$check(
    'RFC 8291 Annexe A : sortie chiffrée identique octet pour octet',
    WebPushService::base64UrlEncode($encrypted) === $expectedB64u,
    'len=' . strlen($encrypted)
);

// 2. Conversion DER -> R||S (64 octets)
$r33 = "\x00" . str_repeat("\x11", 32);
$s31 = str_repeat("\x22", 31);
$der = "\x30" . chr(4 + 33 + 31) . "\x02" . chr(33) . $r33 . "\x02" . chr(31) . $s31;
$rawRs = WebPushService::derVersRawRs($der);
$check(
    'derVersRawRs : 64 octets exacts (suppression 0x00 + padding)',
    strlen($rawRs) === 64
        && substr($rawRs, 0, 32) === str_repeat("\x11", 32)
        && substr($rawRs, 32, 32) === ("\x00" . str_repeat("\x22", 31))
);

// 3. Validation des endpoints
$check('endpoint Apple accepté', WebPushService::endpointAutorise('https://web.push.apple.com/QHx23'));
$check('endpoint sous-domaine Apple accepté', WebPushService::endpointAutorise('https://us-east.push.apple.com/abc'));
$check('endpoint FCM accepté', WebPushService::endpointAutorise('https://fcm.googleapis.com/fcm/send/xyz'));
$check('endpoint Mozilla accepté', WebPushService::endpointAutorise('https://updates.push.services.mozilla.com/wpush/v2/abc'));
$check('endpoint Windows accepté', WebPushService::endpointAutorise('https://wns2-par02p.notify.windows.com/w/?token=123'));
$check('endpoint HTTP refusé', !WebPushService::endpointAutorise('http://fcm.googleapis.com/fcm/send/xyz'));
$check('endpoint inconnu refusé', !WebPushService::endpointAutorise('https://evil.example.com/push'));

// 4. Suppression sur 410 / 404, incrément erreurs jusqu'à 10, succès, en-têtes VAPID
$pdoDummy = new class extends \PDO {
    public function __construct() {}
};
$fakeRepo = new class($pdoDummy, 'ent-1') extends PushAbonnementsRepository {
    public array $abos = [];
    public array $deleted = [];
    public array $success = [];
    public array $errors = [];
    public function pourUtilisateur(string $userId): array
    {
        return array_values(array_filter($this->abos, static fn (array $a): bool => $a['user_id'] === $userId));
    }
    public function pourEncadrementEchecs(string $exclureUserId): array
    {
        return array_values(array_filter($this->abos, static fn (array $a): bool => $a['user_id'] !== $exclureUserId && !empty($a['echecs'])));
    }
    public function supprimer(string $id): void
    {
        $this->deleted[] = $id;
        $this->abos = array_values(array_filter($this->abos, static fn (array $a): bool => $a['id'] !== $id));
    }
    public function marquerSucces(string $id): void
    {
        $this->success[] = $id;
    }
    public function marquerEchec(string $id): void
    {
        $this->errors[] = $id;
        foreach ($this->abos as $idx => $a) {
            if ($a['id'] === $id) {
                $this->abos[$idx]['erreurs'] = ($a['erreurs'] ?? 0) + 1;
                if ($this->abos[$idx]['erreurs'] >= 10) {
                    $this->supprimer($id);
                }
            }
        }
    }
};

$fakeRepo->abos = [
    [
        'id' => 'sub-410',
        'user_id' => 'u-1',
        'endpoint' => 'https://fcm.googleapis.com/fcm/send/gone',
        'p256dh' => WebPushService::base64UrlEncode($uaPublic),
        'auth' => WebPushService::base64UrlEncode($authSecret),
        'echecs' => 1,
        'erreurs' => 0,
    ],
    [
        'id' => 'sub-ok',
        'user_id' => 'u-1',
        'endpoint' => 'https://web.push.apple.com/ok',
        'p256dh' => WebPushService::base64UrlEncode($uaPublic),
        'auth' => WebPushService::base64UrlEncode($authSecret),
        'echecs' => 1,
        'erreurs' => 0,
    ],
    [
        'id' => 'sub-err',
        'user_id' => 'u-1',
        'endpoint' => 'https://updates.push.services.mozilla.com/wpush/v2/err',
        'p256dh' => WebPushService::base64UrlEncode($uaPublic),
        'auth' => WebPushService::base64UrlEncode($authSecret),
        'echecs' => 1,
        'erreurs' => 9,
    ],
];

$captured = [];
$service = new WebPushService(
    $fakeRepo,
    [
        'enabled' => true,
        'vapid_public' => WebPushService::base64UrlEncode($asPublicRaw),
        'vapid_private' => $asPrivatePem,
        'subject' => 'mailto:contact@primevisionsolutions.fr',
        'ttl_s' => 3600,
        'timeout_s' => 5,
    ],
    static function (array $requests) use (&$captured): array {
        $captured = $requests;
        $out = [];
        foreach ($requests as $id => $req) {
            if ($id === 'sub-410') {
                $out[$id] = ['status' => 410, 'body' => ''];
            } elseif ($id === 'sub-err') {
                $out[$id] = ['status' => 500, 'body' => ''];
            } else {
                $out[$id] = ['status' => 201, 'body' => ''];
            }
        }

        return $out;
    }
);

$service->envoyer('u-1', [
    'id' => 'notif-1',
    'title' => 'Nouvelle tournée',
    'body' => 'Matin Paris · lun. 7 déc.',
    'url' => '/?ecran=calendrier&date=2026-12-07',
    'tag' => 'aff-1',
    'topic' => 'aff-1',
]);

$check('410 supprime l’abonnement', in_array('sub-410', $fakeRepo->deleted, true));
$check('10e erreur supprime l’abonnement', in_array('sub-err', $fakeRepo->deleted, true));
$check('201 marque le succès', in_array('sub-ok', $fakeRepo->success, true));

$reqOk = $captured['sub-ok'] ?? [];
$hdrs = implode("\n", $reqOk['headers'] ?? []);
$check('En-têtes VAPID / aes128gcm / Topic / Urgency présents',
    str_contains($hdrs, 'Authorization: vapid t=')
    && str_contains($hdrs, 'Content-Encoding: aes128gcm')
    && str_contains($hdrs, 'Urgency: high')
    && str_contains($hdrs, 'Topic: aff-1')
);

// Vérifie que le JWT VAPID a bien 3 segments et une signature brute de 64 octets
preg_match('/Authorization: vapid t=([^,]+),/', $hdrs, $mJwt);
$jwtParts = explode('.', $mJwt[1] ?? '');
$check('JWT VAPID ES256 à 3 parties et signature 64 octets',
    count($jwtParts) === 3 && strlen(WebPushService::base64UrlDecode($jwtParts[2])) === 64
);

// 5. Lot A : diagnostic VAPID, push.test sans abonnement, refus 403 BadJwtToken, rôles
$diagOk = WebPushService::diagnosticConfig([
    'enabled' => true,
    'vapid_public' => WebPushService::base64UrlEncode($asPublicRaw),
    'vapid_private' => $asPrivatePem,
    'subject' => 'mailto:contact@primevisionsolutions.fr',
]);
$check('diagnosticConfig : clés valides reconnues',
    $diagOk['enabled'] === true && $diagOk['cle_publique_valide'] === true && $diagOk['cle_privee_valide'] === true
);

$diagBad = WebPushService::diagnosticConfig([
    'enabled' => true,
    'vapid_public' => 'mauvaise-cle',
    'vapid_private' => 'pas-une-cle-pem',
]);
$check('diagnosticConfig : clés invalides détectées',
    $diagBad['cle_publique_valide'] === false && $diagBad['cle_privee_valide'] === false
);

$resVide = $service->envoyerTestUtilisateur('u-sans-abo', [
    'title' => 'Prime Logistics',
    'body' => 'Notification de test',
]);
$check('push.test sans abonnement → appareils = 0', ($resVide['appareils'] ?? -1) === 0);

$service403 = new WebPushService(
    $fakeRepo,
    [
        'enabled' => true,
        'vapid_public' => WebPushService::base64UrlEncode($asPublicRaw),
        'vapid_private' => $asPrivatePem,
        'subject' => 'mailto:contact@primevisionsolutions.fr',
    ],
    static function (array $requests): array {
        $out = [];
        foreach ($requests as $id => $_req) {
            $out[$id] = ['status' => 403, 'body' => '{"reason":"BadJwtToken"}'];
        }
        return $out;
    }
);
$res403 = $service403->envoyerTestUtilisateur('u-1', [
    'title' => 'Prime Logistics',
    'body' => 'Notification de test',
]);
$check('push.test 403 Apple → statut 403 et raison BadJwtToken renvoyés',
    ($res403['appareils'] ?? 0) >= 1
    && ($res403['resultats'][0]['status'] ?? 0) === 403
    && str_contains((string) ($res403['resultats'][0]['body'] ?? ''), 'BadJwtToken')
);

$check('push.diagnostic refusé au chauffeur, autorisé à l’admin',
    !Roles::permis('push.diagnostic', 'chauffeur')
    && !Roles::permis('push.diagnostic', 'dispatcher')
    && Roles::permis('push.diagnostic', 'admin')
    && Roles::permis('push.test', 'chauffeur')
);

echo PHP_EOL . "$checks contrôle(s), $failures échec(s)" . PHP_EOL;
exit($failures > 0 ? 1 : 0);
