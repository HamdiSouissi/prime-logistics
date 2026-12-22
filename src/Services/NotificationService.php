<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use PrimeLogistics\Config;
use PrimeLogistics\Repositories\NotificationsRepository;
use PrimeLogistics\Repositories\PushAbonnementsRepository;
use PrimeLogistics\Support\Database;
use PrimeLogistics\Support\Logger;

/** Génère et formate les notifications métier destinées aux chauffeurs (in-app + Web Push). */
final class NotificationService
{
    private const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    private const MOIS = ['', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

    public function __construct(
        private readonly NotificationsRepository $repo,
        private readonly ?WebPushService $push = null
    ) {
    }

    public function notifier(
        string $userId,
        string $type,
        ?string $affectationId,
        string $dateTournee,
        string $tourneeNom
    ): string {
        $libelleDate = self::formaterDate($dateTournee);
        $prefix = match ($type) {
            'planifiee' => 'Nouvelle tournée',
            'modifiee' => 'Tournée modifiée',
            'supprimee' => 'Tournée retirée',
            default => 'Tournée',
        };
        $message = sprintf('%s : %s · %s', $prefix, $tourneeNom, $libelleDate);

        $id = $this->repo->creer($userId, $type, $affectationId, $dateTournee, $message);
        try {
            $this->planifierPushChauffeur($id, $userId, $prefix, $tourneeNom, $libelleDate, $dateTournee, $affectationId);
        } catch (\Throwable $e) {
            (new Logger(__DIR__ . '/../../storage/logs'))->log('error', 'NotificationService : échec planification push', [
                'type' => get_class($e),
                'message' => $e->getMessage(),
            ]);
        }

        return $id;
    }

    /** V1.6 — Notification « modifiee » avec un texte libre (ex. « Point ajouté : Magasin X »). */
    public function notifierMessage(string $userId, ?string $affectationId, string $dateTournee, string $message): string
    {
        $id = $this->repo->creer($userId, 'modifiee', $affectationId, $dateTournee, $message);
        try {
            $this->planifierPushChauffeur($id, $userId, 'Tournée modifiée', $message, self::formaterDate($dateTournee), $dateTournee, $affectationId);
        } catch (\Throwable) {
            // Le push est secondaire : la notification en base est déjà enregistrée.
        }

        return $id;
    }

    private function planifierPushChauffeur(
        string $notifId,
        string $userId,
        string $title,
        string $tourneeNom,
        string $libelleDate,
        string $dateTournee,
        ?string $affectationId
    ): void {
        if ($userId === '' || $userId === WebPushService::acteurCourant()) {
            return;
        }
        $pushConfig = (array) Config::get('push', []);
        if (empty($pushConfig['enabled']) && $this->push === null) {
            return;
        }
        $entrepriseId = $this->repo->entrepriseId();
        $pushService = $this->push;
        $topic = $affectationId !== null && $affectationId !== ''
            ? 'aff-' . substr(preg_replace('/[^a-zA-Z0-9]/', '', $affectationId), 0, 12)
            : 'aff-' . substr(preg_replace('/[^a-zA-Z0-9]/', '', $notifId), 0, 12);

        $payload = [
            'id' => $notifId,
            'title' => $title,
            'body' => sprintf('%s · %s', $tourneeNom, $libelleDate),
            'url' => '/?ecran=calendrier&date=' . rawurlencode($dateTournee),
            'tag' => $topic,
            'topic' => $topic,
        ];

        WebPushService::planifier(static function () use ($pushService, $entrepriseId, $pushConfig, $userId, $payload): void {
            $service = $pushService ?? new WebPushService(
                new PushAbonnementsRepository(Database::get(Config::all()), $entrepriseId),
                $pushConfig,
                null,
                new Logger(__DIR__ . '/../../storage/logs')
            );
            $service->envoyer($userId, $payload);
        });
    }

    public static function formaterDate(string $dateIso): string
    {
        try {
            $d = new DateTimeImmutable($dateIso);
        } catch (\Throwable) {
            return $dateIso;
        }
        $jour = self::JOURS[(int) $d->format('w')] ?? '';
        $num = (int) $d->format('j');
        $mois = self::MOIS[(int) $d->format('n')] ?? '';

        return trim("$jour $num $mois");
    }
}
