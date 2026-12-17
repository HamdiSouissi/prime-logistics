<?php
declare(strict_types=1);

/**
 * Lot 3 (v1.5-perf) — miniatures 360 px des photos de livraison : taille réduite, JPEG valide, ratio gardé,
 * fond blanc pour un PNG transparent, original intact, repli (null) pour un fichier invalide,
 * nom `-mini.jpg`, idempotence. Aucun réseau, aucune base.
 * Exécution : php tests/MediasMiniatureTest.php
 */
require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\Livraison\MiniatureMedia;

$checks = 0;
$failures = 0;
function check(string $label, bool $ok, string $detail = ''): void
{
    global $checks, $failures;
    $checks++;
    if (!$ok) {
        $failures++;
        echo 'ÉCHEC ' . $label . ($detail !== '' ? ' — ' . $detail : '') . PHP_EOL;

        return;
    }
    echo 'OK ' . $label . PHP_EOL;
}

if (!function_exists('imagecreatetruecolor')) {
    echo "GD indisponible : suite ignorée\n";
    exit(0);
}
$dossier = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'mini-' . uniqid();
mkdir($dossier);

// Photo 1600×1200 bruitée (poids réaliste).
$img = imagecreatetruecolor(1600, 1200);
for ($i = 0; $i < 4000; $i++) {
    imagefilledrectangle($img, random_int(0, 1590), random_int(0, 1190), random_int(0, 1599), random_int(0, 1199), (int) imagecolorallocate($img, random_int(0, 255), random_int(0, 255), random_int(0, 255)));
}
$photo = $dossier . '/photo.jpg';
imagejpeg($img, $photo, 92);
$poidsOriginal = (int) filesize($photo);
$hashOriginal = md5_file($photo);

check('nom de la miniature', MiniatureMedia::cheminMiniature($photo) === $dossier . '/photo-mini.jpg');
$mini = MiniatureMedia::assurer($photo);
check('miniature créée', is_string($mini) && is_file($mini));
$infos = getimagesize((string) $mini);
check('JPEG valide', $infos !== false && $infos[2] === IMAGETYPE_JPEG);
check('plus grand côté = 360 px, ratio 4/3 gardé', $infos[0] === 360 && $infos[1] === 270, $infos[0] . '×' . $infos[1]);
check('miniature 5 fois plus légère au moins', filesize((string) $mini) * 5 < $poidsOriginal, filesize((string) $mini) . ' / ' . $poidsOriginal);
check('original intact', md5_file($photo) === $hashOriginal);
$mtime = filemtime((string) $mini);
check('2e appel : même fichier, pas de régénération', MiniatureMedia::assurer($photo) === $mini && filemtime((string) $mini) === $mtime);

// Petite image : jamais agrandie.
$petite = imagecreatetruecolor(200, 100);
imagejpeg($petite, $dossier . '/petite.jpg', 90);
$infosPetite = getimagesize((string) MiniatureMedia::assurer($dossier . '/petite.jpg'));
check('petite image non agrandie', $infosPetite[0] === 200 && $infosPetite[1] === 100);

// Signature PNG transparente : fond blanc.
$png = imagecreatetruecolor(600, 200);
imagesavealpha($png, true);
imagefill($png, 0, 0, (int) imagecolorallocatealpha($png, 0, 0, 0, 127));
imagepng($png, $dossier . '/signature.png');
$miniPng = MiniatureMedia::assurer($dossier . '/signature.png');
$infosPng = getimagesize((string) $miniPng);
check('PNG : miniature 360×120', $infosPng[0] === 360 && $infosPng[1] === 120);
$px = imagecreatefromjpeg((string) $miniPng);
$rgb = imagecolorat($px, 5, 5);
check('PNG transparent : fond blanc', (($rgb >> 16) & 255) > 245 && (($rgb >> 8) & 255) > 245 && ($rgb & 255) > 245);

// Replis : fichier absent, fichier qui n'est pas une image.
check('fichier absent : null', MiniatureMedia::assurer($dossier . '/absent.jpg') === null);
file_put_contents($dossier . '/faux.jpg', 'pas une image');
check('fichier invalide : null (l\'original sera servi)', MiniatureMedia::assurer($dossier . '/faux.jpg') === null);
check('aucun fichier temporaire laissé', glob($dossier . '/*.tmp*') === []);

foreach (glob($dossier . '/*') ?: [] as $f) {
    @unlink($f);
}
@rmdir($dossier);
echo PHP_EOL . $checks . ' assertions, ' . $failures . ' échec(s)' . PHP_EOL;
exit($failures === 0 ? 0 : 1);
