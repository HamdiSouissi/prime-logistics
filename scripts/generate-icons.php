<?php
declare(strict_types=1);

/**
 * Décline l'icône maître SVG en PNG avec GD uniquement.
 * Le dessin est suréchantillonné puis réduit pour obtenir des bords nets.
 */

const MASTER = 100;
const OVERSAMPLE = 8;
const INK = '#0A0A0A';
const PAPER = '#FFFFFF';
const RED = '#FC1723';
const CORNER_RADIUS = 23;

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

/** Arrondit les extrémités et les joints du trait, comme stroke-linecap/linejoin="round". */
function roundJoin(\GdImage $image, float $x, float $y, float $stroke, int $color): void
{
    $diameter = max(1, (int) round($stroke));
    imagefilledellipse($image, (int) round($x), (int) round($y), $diameter, $diameter, $color);
}

/** Demi-cercle droit du « P » : centre (52, 38), rayon 14 dans le repère du SVG. */
function pBowl(\GdImage $image, callable $map, float $stroke, int $color): void
{
    $points = [];
    for ($angle = -90; $angle <= 90; $angle += 3) {
        $radians = deg2rad((float) $angle);
        $points[] = [
            $map(52 + 14 * cos($radians)),
            $map(38 + 14 * sin($radians)),
        ];
    }
    polyline($image, $points, (int) round($stroke), $color);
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
    $red = color($image, RED);

    if ($maskable) {
        imagefilledrectangle($image, 0, 0, $side, $side, $black);
    } else {
        imagefilledrectangle($image, 0, 0, $side, $side, transparent($image));
        imagealphablending($image, true);
        roundedSquare($image, $side, CORNER_RADIUS * ($side / MASTER), $black);
    }

    $scale = ($side / MASTER) * $contentScale;
    $offset = ($side - MASTER * $scale) / 2;
    $map = static fn (float $coordinate): float => $offset + $coordinate * $scale;
    $stroke = max(1, 10 * $scale);

    polyline($image, [
        [$map(36), $map(78)], [$map(36), $map(24)], [$map(52), $map(24)],
    ], (int) round($stroke), $white);
    pBowl($image, $map, $stroke, $white);
    polyline($image, [
        [$map(52), $map(52)], [$map(36), $map(52)],
    ], (int) round($stroke), $white);

    foreach ([[36, 78], [36, 24], [52, 24], [52, 52], [36, 52]] as [$x, $y]) {
        roundJoin($image, $map($x), $map($y), $stroke, $white);
    }

    imagefilledellipse(
        $image,
        (int) round($map(74)), (int) round($map(72)),
        (int) round(15 * $scale), (int) round(15 * $scale),
        $red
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
generateIcon(32, $directory . DIRECTORY_SEPARATOR . 'favicon-32.png');
generateIcon(16, $directory . DIRECTORY_SEPARATOR . 'favicon-16.png');
