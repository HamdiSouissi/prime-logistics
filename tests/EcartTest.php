<?php
declare(strict_types=1);

// V1.3.x — Écart d'une tournée (EcartTournee) : avance, à l'heure, retards, pause, terminée.
// Exécution : php tests/EcartTest.php

require __DIR__ . '/../src/bootstrap.php';

use PrimeLogistics\Services\EcartTournee;

$checks = 0;
$failures = 0;
function check(string $label, bool $ok, string $detail = ''): void
{
    global $checks, $failures;
    $checks++;
    if (!$ok) {
        $failures++;
        echo "ÉCHEC {$label}" . ($detail !== '' ? " — {$detail}" : '') . "\n";
        return;
    }
    echo "OK {$label}\n";
}

// Départ 05:30, durée totale prévue 7 h (conduite + 12 arrêts × 20 min + chargement) → fin figée 12:30.
$base = ['depart_reel' => '2026-12-07 05:30:00', 'duree_prevue_s' => 7 * 3600, 'fin_reelle' => null];

check('en avance de 45 min', EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 11:45:00']) === -45);
check('à l\'heure (+3 min)', EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 12:33:00']) === 3);
check('retard 40 min', EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 13:10:00']) === 40);
check('retard 90 min', EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 14:00:00']) === 90);
check('retard 150 min', EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 15:00:00']) === 150);
check('pauses terminées (30 min) ne comptent pas', EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 13:00:00'], 1800) === 0);
$maintenant = strtotime('2026-12-07 10:20:00');
check(
    'pause en cours depuis 20 min ne compte pas',
    EcartTournee::minutes($base + ['fin_prevue' => '2026-12-07 12:50:00'], 0, '2026-12-07 10:00:00', $maintenant) === 0
);
check('terminée : fin réelle utilisée', EcartTournee::minutes(['fin_reelle' => '2026-12-07 11:30:00', 'fin_prevue' => '2026-12-07 15:00:00'] + $base) === -60);
check('sans départ : null', EcartTournee::minutes(['depart_reel' => null, 'duree_prevue_s' => 3600, 'fin_prevue' => '2026-12-07 12:00:00']) === null);
check('sans durée prévue : null', EcartTournee::minutes(['depart_reel' => '2026-12-07 05:30:00', 'duree_prevue_s' => 0, 'fin_prevue' => '2026-12-07 12:00:00']) === null);
check('sans projection : null', EcartTournee::minutes($base + ['fin_prevue' => null]) === null);

echo "\n{$checks} contrôles, {$failures} échec(s)\n";
exit($failures > 0 ? 1 : 0);
