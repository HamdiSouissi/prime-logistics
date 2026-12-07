<?php
declare(strict_types=1);

/**
 * Génère une paire de clés VAPID EC P-256 pour Web Push (RFC 8292).
 * Utilisation CLI uniquement : php scripts/generate-vapid.php
 */

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI uniquement.\n");
}

$options = [
    'curve_name' => 'prime256v1',
    'private_key_type' => OPENSSL_KEYTYPE_EC,
];
$key = @openssl_pkey_new($options);
$cnf = null;
if ($key === false) {
    $candidates = [
        dirname(PHP_BINARY) . DIRECTORY_SEPARATOR . 'extras' . DIRECTORY_SEPARATOR . 'ssl' . DIRECTORY_SEPARATOR . 'openssl.cnf',
        PHP_SYSCONFDIR . DIRECTORY_SEPARATOR . 'openssl.cnf',
    ];
    foreach ($candidates as $path) {
        if (is_file($path)) {
            $cnf = $path;
            $key = @openssl_pkey_new($options + ['config' => $path]);
            if ($key !== false) {
                break;
            }
        }
    }
}
if ($key === false) {
    fwrite(STDERR, "Impossible de générer la clé EC P-256 via OpenSSL.\n");
    exit(1);
}

$details = openssl_pkey_get_details($key);
$x = str_pad((string) ($details['ec']['x'] ?? ''), 32, "\x00", STR_PAD_LEFT);
$y = str_pad((string) ($details['ec']['y'] ?? ''), 32, "\x00", STR_PAD_LEFT);
$publicRaw = "\x04" . $x . $y;
$publicB64u = rtrim(strtr(base64_encode($publicRaw), '+/', '-_'), '=');

$privatePem = '';
$exportArgs = $cnf !== null ? ['config' => $cnf] : [];
if (!openssl_pkey_export($key, $privatePem, null, $exportArgs)) {
    fwrite(STDERR, "Impossible d'exporter la clé privée PEM.\n");
    exit(1);
}

echo "// À copier dans config/config.php :\n";
echo "'push' => [\n";
echo "    'enabled'     => true,\n";
echo "    'vapid_public'  => '" . $publicB64u . "',\n";
echo "    'vapid_private' => " . var_export($privatePem, true) . ",\n";
echo "    'subject'     => 'mailto:contact@primevisionsolutions.fr',\n";
echo "    'ttl_s'       => 86400,\n";
echo "    'timeout_s'   => 5,\n";
echo "],\n";
