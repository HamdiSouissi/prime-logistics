<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use DateTimeImmutable;
use PrimeLogistics\Repositories\NotificationsRepository;

/** Génère et formate les notifications métier destinées aux chauffeurs. */
final class NotificationService
{
    private const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    private const MOIS = ['', 'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

    public function __construct(private readonly NotificationsRepository $repo)
    {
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

        return $this->repo->creer($userId, $type, $affectationId, $dateTournee, $message);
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
