<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Livraison;

use PrimeLogistics\Config;
use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Services\WebPushService;
use PrimeLogistics\Support\Logger;

/** Notification aux admins et dispatchers actifs : signalements, réserves, attente à quai. */
final class AlerteBureau
{
    /** @param (callable(): void)|null $apresSucces appelé si au moins un envoi a réussi */
    public static function envoyer(\PDO $pdo, string $entrepriseId, string $auteurId, string $id, string $titre, string $corps, string $url, string $sujet, ?callable $apresSucces = null): void
    {
        $pushConfig = (array) Config::get('push', []);
        if (empty($pushConfig['enabled'])) {
            return;
        }
        WebPushService::planifier(static function () use ($pdo, $entrepriseId, $pushConfig, $auteurId, $id, $titre, $corps, $url, $sujet, $apresSucces): void {
            $st = $pdo->prepare(
                "SELECT p.id, p.user_id, p.endpoint, p.p256dh, p.auth, p.appareil, p.echecs, p.erreurs
                 FROM push_abonnements p JOIN utilisateurs u ON u.id = p.user_id AND u.entreprise_id = p.entreprise_id
                 WHERE p.entreprise_id = ? AND p.user_id <> ? AND u.actif = 1 AND u.role IN ('admin', 'dispatcher')"
            );
            $st->execute([$entrepriseId, $auteurId]);
            $service = new WebPushService(new PushAbonnementsRepository($pdo, $entrepriseId), $pushConfig, null, new Logger(dirname(__DIR__, 3) . '/storage/logs'));
            $resultats = $service->envoyerAbonnements($st->fetchAll(\PDO::FETCH_ASSOC), [
                'id' => $id, 'title' => $titre, 'body' => $corps, 'url' => $url, 'tag' => $sujet, 'topic' => $sujet,
            ]);
            foreach ($resultats as $r) {
                if (($r['status'] ?? 0) >= 200 && ($r['status'] ?? 0) < 300) {
                    if ($apresSucces !== null) {
                        $apresSucces();
                    }
                    break;
                }
            }
        });
    }
}
