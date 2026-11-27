<?php
declare(strict_types=1);

/**
 * Décline l'icône maître SVG en PNG avec GD uniquement.
 * Le dessin est suréchantillonné puis réduit pour obtenir des bords nets.
 */

const MASTER = 512;
const OVERSAMPLE = 4;
const INK = '#0A0A0A';
const PAPER = '#FFFFFF';
const ACCENT = '#FF4F00';

/** @return array{0: int, 1: int, 2: int} */
function rgb(string $hex): array
{
    return [
        (int) hexdec(substr($hex, 1, 2)),
        (int) hexdec(substr($hex, 3, 2)),
        (int) hexdec(substr($hex, 5, 2)),
    ];
}

function color(\GdImage $image, string $hex): int
{
    [$red, $green, $blue] = rgb($hex);
    return (int) imagecolorallocate($image, $red, $green, $blue);
}

function transparent(\GdImage $image): int
{
    return (int) imagecolorallocatealpha($image, 0, 0, 0, 127);
}

function roundedSquare(\GdImage $image, float $side, float $radius, int $fill): void
{
    if ($radius <= 0) {
        imagefilledrectangle($image, 0, 0, (int) round($side), (int) round($side), $fill);
        return;
    }

    $intSide = (int) round($side);
    $intRadius = (int) round($radius);
    imagefilledrectangle($image, $intRadius, 0, $intSide - $intRadius, $intSide, $fill);
    imagefilledrectangle($image, 0, $intRadius, $intSide, $intSide - $intRadius, $fill);

    $diameter = $intRadius * 2;
    imagefilledellipse($image, 0, 0, $diameter, $diameter, $fill);
    imagefilledellipse($image, $intSide, 0, $diameter, $diameter, $fill);
    imagefilledellipse($image, 0, $intSide, $diameter, $diameter, $fill);
    imagefilledellipse($image, $intSide, $intSide, $diameter, $diameter, $fill);
}

function ring(\GdImage $image, float $x, float $y, float $radius, float $stroke, int $ink, int $background): void
{
    $outer = (int) round(($radius + $stroke / 2) * 2);
    $inner = (int) round(($radius - $stroke / 2) * 2);
    imagefilledellipse($image, (int) round($x), (int) round($y), $outer, $outer, $ink);
    imagefilledellipse($image, (int) round($x), (int) round($y), $inner, $inner, $background);
}

/** @param list<array{0: float, 1: float}> $points */
function polyline(\GdImage $image, array $points, int $thickness, int $color): void
{
    imagesetthickness($image, max(1, $thickness));
    for ($index = 1; $index < count($points); $index++) {
        $previous = $points[$index - 1];
        $current = $points[$index];
        imageline(
            $image,
            (int) round($previous[0]), (int) round($previous[1]),
            (int) round($current[0]), (int) round($current[1]),
            $color
        );
    }
}

function generateIcon(int $size, string $path, float $contentScale = 1.0, bool $maskable = false): void
{
    $side = $size * OVERSAMPLE;
    $image = imagecreatetruecolor($side, $side);
    imagealphablending($image, false);
    imagesavealpha($image, true);

    $black = color($image, INK);
    $white = color($image, PAPER);
    $orange = color($image, ACCENT);

    if ($maskable) {
        imagefilledrectangle($image, 0, 0, $side, $side, $black);
    } else {
        imagefilledrectangle($image, 0, 0, $side, $side, transparent($image));
        imagealphablending($image, true);
        roundedSquare($image, $side, 112 * ($side / MASTER), $black);
    }

    $scale = ($side / MASTER) * $contentScale;
    $offset = ($side - MASTER * $scale) / 2;
    $map = static fn (float $coordinate): float => $offset + $coordinate * $scale;
    $stroke = max(1, (int) round(30 * $scale));

    ring($image, $map(150), $map(352), 54 * $scale, $stroke, $white, $black);
    ring($image, $map(362), $map(176), 54 * $scale, $stroke, $white, $black);

    polyline($image, [
        [$map(205), $map(296)], [$map(230), $map(280)], [$map(255), $map(246)], [$map(263), $map(200)],
    ], $stroke, $white);
    polyline($image, [
        [$map(150), $map(196)], [$map(150), $map(154)], [$map(310), $map(154)], [$map(310), $map(116)],
    ], $stroke, $white);

    imagefilledellipse(
        $image,
        (int) round($map(362)), (int) round($map(176)),
        (int) round(36 * $scale), (int) round(36 * $scale),
        $orange
    );

    $reduced = imagescale($image, $size, $size, IMG_BICUBIC);
    imagesavealpha($reduced, true);
    imagepng($reduced, $path);
    imagedestroy($reduced);
    imagedestroy($image);

    printf("%s — %d × %d\n", basename($path), $size, $size);
}

if (!extension_loaded('gd')) {
    fwrite(STDERR, "L'extension GD est requise pour générer les icônes.\n");
    exit(1);
}

$directory = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'public' . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'icons';
if (!is_dir($directory) && !mkdir($directory, 0775, true) && !is_dir($directory)) {
    fwrite(STDERR, "Impossible de créer le dossier des icônes.\n");
    exit(1);
}

generateIcon(192, $directory . DIRECTORY_SEPARATOR . 'icon-192.png');
generateIcon(512, $directory . DIRECTORY_SEPARATOR . 'icon-512.png');
generateIcon(512, $directory . DIRECTORY_SEPARATOR . 'icon-maskable-512.png', 0.8, true);
generateIcon(180, $directory . DIRECTORY_SEPARATOR . 'apple-touch-icon.png');
