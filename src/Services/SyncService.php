<?php
declare(strict_types=1);

namespace PrimeLogistics\Services;

use PrimeLogistics\Repositories\ArretsRepository;
use PrimeLogistics\Repositories\AffectationsRepository;
use PrimeLogistics\Repositories\EvenementsRepository;
use PrimeLogistics\Repositories\LieuxRepository;
use PrimeLogistics\Repositories\PausesRepository;
use PrimeLogistics\Repositories\TourneesRepository;
use PrimeLogistics\Repositories\UnitesRepository;
use PrimeLogistics\Services\Livraison\MiniatureMedia;

/**
 * Reconstruction de la tournée depuis la file d'événements du téléphone (M3/M5).
 *
 * Le serveur est idempotent : un UUID déjà reçu est ignoré mais accusé. Les
 * événements en retard sont acceptés. Le terrain l'emporte pour ce qui s'est
 * passé (heures, statuts) ; le planning l'emporte pour ce qui est prévu.
 *
 * Événements attendus : {id (UUID téléphone), type, tourId, stopId, at (ISO),
 * lat, lng, data}. Types : depart, arrivee, fin_sur_place, echec, pause,
 * reprise, reorganiser, point_ajoute, fin_tournee.
 */
final class SyncService
{
    /** Motif du dernier refus (ex. « TOUR_TERMINEE »), null sinon. */
    public ?string $dernierMotif = null;
    /** Vrai quand l'événement en cours de traitement vient d'être inscrit dans `evenements`. */
    private bool $ligneInseree = false;
    /** Chemins relatifs (storage/medias) à supprimer sur le disque après validation en base. @var list<string> */
    private array $fichiersMediasASupprimer = [];

    /** null = pas encore vérifié ; false = table `elements_supprimes` absente. */
    private ?bool $tableSupprimes = null;

    /** Cycle de vie : seul point d'entrée des changements de statut (V1.3.x). */
    private readonly StatutTourneeService $statuts;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly string $entrepriseId,
        private readonly EvenementsRepository $evenements,
        private readonly TourneesRepository $tournees,
        private readonly ArretsRepository $arrets,
        private readonly PausesRepository $pauses,
        private readonly AffectationsRepository $affectations,
        private readonly LieuxRepository $lieux,
        private readonly DureesApprises $durees
    ) {
        $this->statuts = new StatutTourneeService($pdo, $entrepriseId);
    }

    /**
     * Traite un événement ; renvoie 'recu', 'doublon' ou 'refuse'.
     * Audit ARC-01 : tout l'événement (journal + tournée, arrêts, pauses, lieux)
     * est appliqué dans une transaction. En cas d'erreur, rien n'est enregistré :
     * le téléphone le renverra et il ne sera pas pris pour un « doublon ».
     */
    public function process(array $event, string $utilisateurId): string
    {
        $this->fichiersMediasASupprimer = [];
        try {
            $statut = \PrimeLogistics\Repositories\Repository::enTransaction(
                $this->pdo,
                function () use ($event, $utilisateurId): string {
                    $this->ligneInseree = false;
                    $statut = $this->processInterne($event, $utilisateurId);
                    // Défaut 5 : un événement refusé garde sa ligne (clé d'idempotence : le rejeu répond « doublon »)
                    // mais elle est marquée refusée, avec le motif, pour l'audit.
                    if ($statut === 'refuse' && $this->ligneInseree) {
                        $this->evenements->marquerRefuse((string) $event['id'], $this->dernierMotif ?? 'REFUSE');
                    }

                    return $statut;
                }
            );
        } catch (\PrimeLogistics\Repositories\IdentifiantPrisException) {
            $this->fichiersMediasASupprimer = [];
            return 'refuse'; // audit SEC-13 : identifiant d'une autre entreprise
        } catch (\Throwable $e) {
            $this->fichiersMediasASupprimer = [];
            throw $e;
        }
        if ($this->fichiersMediasASupprimer !== []) {
            $aSupprimer = $this->fichiersMediasASupprimer;
            $this->fichiersMediasASupprimer = [];
            MiniatureMedia::supprimerFichiers($aSupprimer);
        }

        return $statut;
    }

    private function processInterne(array $event, string $utilisateurId): string
    {
        $this->dernierMotif = null;
        $id = $event['id'] ?? null;
        $type = $event['type'] ?? null;
        $tourId = is_string($event['tourId'] ?? null) ? (string) $event['tourId'] : '';
        if (!is_string($id) || !preg_match('/^[0-9a-f-]{36}$/i', $id)
            || !is_string($type) || $type === ''
        ) {
            return 'refuse';
        }
        // Une tournée existante n'appartient qu'à son chauffeur : un autre compte
        // ne peut ni la modifier ni y rattacher d'événements.
        $existante = null;
        if ($tourId !== '') {
            $existante = $this->tournees->find($tourId);
            if ($existante !== null && (string) ($existante['chauffeur_id'] ?? '') !== $utilisateurId) {
                return 'refuse';
            }
        }
        // V1.3.x : une tournée (ou son affectation) supprimée depuis l'Historique ne doit
        // JAMAIS être recréée par la file du téléphone. Refus avant toute écriture.
        if ($existante === null && $this->elementSupprime($tourId, $event)) {
            $this->dernierMotif = 'TOUR_NOT_FOUND';

            return 'refuse';
        }
        $at = $this->at($event);
        // tournee_id posé à NULL : la FK exige une tournée déjà reconstruite ;
        // le rattachement se fait juste après (rattacher).
        $nouveau = $this->evenements->insert($id, null, $type, $this->contenu($event), $at);
        $this->evenements->setUtilisateur($id, $utilisateurId);
        if (!$nouveau) {
            return 'doublon'; // déjà reçu : ignoré mais accusé
        }
        $this->ligneInseree = true;
        if (!in_array($type, self::TYPES, true) || $tourId === '') {
            return 'refuse';
        }
        // V1.3.x : une tournée terminée est verrouillée. Le chauffeur ne peut ni la
        // redémarrer ni la modifier ; seuls l'admin et le dispatcher la rouvrent
        // (tours.reopen). Un événement daté d'avant la fin (envoyé en retard par la
        // file hors ligne) reste accepté : il décrit ce qui s'est vraiment passé.
        if ($this->tourneeVerrouillee($existante, $type, $at, $utilisateurId, $event)) {
            $this->dernierMotif = 'TOUR_TERMINEE';
            return 'refuse';
        }
        // Tout événement d'une tournée la crée si besoin (UUID du téléphone) :
        // il reste ainsi rattaché et peut être rejoué si son arrêt ou sa pause
        // arrive plus tard (événements dans le désordre).
        $this->assurerTournee($tourId, $at, $utilisateurId, $event);
        $this->evenements->setTournee($id, $tourId);

        return $this->appliquer($event, $id, $type, $tourId, $at, $utilisateurId);
    }

    /** Types d'événements reconnus. */
    private const TYPES = ['depart', 'arrivee', 'fin_sur_place', 'echec', 'pause',
        'reprise', 'reorganiser', 'point_ajoute', 'fin_tournee', 'y_aller', 'annulation'];

    /** Types qui dépendent d'un arrêt ou d'une pause créés par un autre événement. */
    private const DEPENDANTS = ['fin_sur_place', 'echec', 'reprise', 'reorganiser'];

    /** Effet d'un événement sur la tournée ; renvoie 'recu' ou 'refuse'. */
    private function appliquer(array $event, string $id, string $type, string $tourId, string $at, string $utilisateurId, bool $estRejeu = false): string
    {
        switch ($type) {
            case 'depart':
                // V1.3 : le plan du téléphone (durée / distance prédites) et les ETA
                // de chaque arrêt alimentent le suivi en direct du bureau.
                $plan = is_array($event['data']['plan'] ?? null) ? $event['data']['plan'] : [];
                $this->tournees->setStatut($tourId, ['depart_reel' => $at] +
                    (isset($plan['duree_s']) && (int) $plan['duree_s'] > 0 ? ['duree_prevue_s' => (int) $plan['duree_s']] : []) +
                    (isset($plan['distance_m']) && (int) $plan['distance_m'] > 0 ? ['distance_prevue_m' => (int) $plan['distance_m']] : []));
                // Le départ porte la liste des arrêts prévus : tous existent en base dès le
                // départ, y compris ceux qui ne seront jamais visités.
                // V1.6 : le téléphone peut partir avec une vieille liste ; le serveur n'écarte que les
                // points explicitement retirés avant le départ (conserve un point ajouté par le chauffeur)
                // et ne recrée que ceux explicitement ajoutés par le bureau (un point retiré volontairement
                // par le chauffeur avant le départ ne revient pas).
                $departPoints = $this->pointsDepart($tourId, $event, $at, $utilisateurId);
                $ajoutes = $departPoints['ajoutes'];
                $retires = $departPoints['retires'];
                $lieuxVus = [];
                $stopsDepart = is_array($event['data']['stops'] ?? null) ? array_values($event['data']['stops']) : [];
                foreach ($stopsDepart as $position => $arret) {
                    if (!is_array($arret) || !is_string($arret['stopId'] ?? null) || $arret['stopId'] === '') {
                        continue;
                    }
                    $placeId = is_array($arret['place'] ?? null) && is_string($arret['place']['id'] ?? null) ? (string) $arret['place']['id'] : null;
                    if ($placeId !== null) {
                        if (isset($retires[$placeId])) {
                            continue; // point explicitement déplacé vers une autre tournée avant le départ
                        }
                        $lieuxVus[$placeId] = true;
                    }
                    $this->assurerArret($tourId, (string) $arret['stopId'], ['data' => [
                        'place' => $arret['place'] ?? null,
                        'position' => $arret['position'] ?? $position,
                    ]]);
                    // ETA du plan, si connu (V1.3). ETA illisible = pas renseigné.
                    if (is_string($arret['etaAt'] ?? null) && $arret['etaAt'] !== '') {
                        try {
                            // V1.3 : l'ISO « Z » du téléphone devient une heure de l'appli.
                            $etaAt = (new \DateTimeImmutable((string) $arret['etaAt']))
                                ->setTimezone(new \DateTimeZone(date_default_timezone_get()))
                                ->format('Y-m-d H:i:s');
                            $this->arrets->maj($tourId, (string) $arret['stopId'], ['arrivee_prevue' => $etaAt]);
                        } catch (\Exception) {
                            // pas d'invention de valeur : arrivee_prevue reste vide.
                        }
                    }
                }
                if ($ajoutes !== [] && $stopsDepart !== []) {
                    $suite = count($stopsDepart);
                    foreach ($ajoutes as $lieuId => $_) {
                        if (!isset($lieuxVus[$lieuId])) {
                            $this->arrets->upsert($tourId, \PrimeLogistics\Repositories\Repository::uuid(), (string) $lieuId, $suite++);
                            $this->arrets->incrementerRevision($tourId);
                        }
                    }
                }
                // Statut unique : la tournée passe en_cours ; l'affectation liée suit
                // (miroir dans StatutTourneeService), plus de UPDATE éparpillé.
                $this->statuts->changerStatut($tourId, StatutTourneeService::EN_COURS);

                return 'recu';

            case 'arrivee':
            case 'point_ajoute':
                $lieuId = $this->lieuDeLEvenement($event);
                $stopId = (string) ($event['stopId'] ?? ($type === 'point_ajoute' ? $id : ''));
                if ($stopId === '' || $lieuId === null) {
                    return 'refuse';
                }
                // Défaut 1 : un identifiant d'arrêt inconnu pour un point déjà ouvert dans la tournée s'y rattache.
                $arretAvant = $this->arrets->find($tourId, $stopId);
                $stopId = $this->arretCible($tourId, $stopId, $lieuId, $id, (int) ($event['data']['position'] ?? 0));
                if ($type === 'arrivee') {
                    if (!$estRejeu && ($arretAvant === null || (string) ($arretAvant['statut'] ?? '') === 'prevu')) {
                        (new DeplacementPointService($this->pdo, $this->entrepriseId))->terrainGagne($tourId, $stopId);
                    }
                    $this->arrets->maj($tourId, $stopId, [
                        'arrivee_reelle' => $at,
                        'arrivee_lat' => isset($event['lat']) ? (float) $event['lat'] : null,
                        'arrivee_lng' => isset($event['lng']) ? (float) $event['lng'] : null,
                    ]);
                }
                $this->rejouer($tourId, $utilisateurId);

                return 'recu';

            case 'y_aller':
                return 'recu'; // trajet vers l'arrêt : journal seulement

            case 'annulation':
                return $this->annuler($event, $tourId);

            case 'fin_sur_place':
                $stopId = (string) ($event['stopId'] ?? '');
                if ($stopId === '') {
                    return 'refuse';
                }
                $arretAvant = $this->arrets->find($tourId, $stopId);
                $stopId = $this->assurerArretCible($tourId, $stopId, $event, $id);
                if (!$estRejeu && ($arretAvant === null || (string) ($arretAvant['statut'] ?? '') === 'prevu')) {
                    (new DeplacementPointService($this->pdo, $this->entrepriseId))->terrainGagne($tourId, $stopId);
                }
                $this->arrets->maj($tourId, $stopId, [
                    'statut' => 'fait',
                    'fin_sur_place' => $at,
                    'fin_lat' => isset($event['lat']) ? (float) $event['lat'] : null,
                    'fin_lng' => isset($event['lng']) ? (float) $event['lng'] : null,
                    'duree_s' => isset($event['data']['duree_s']) ? (int) $event['data']['duree_s'] : null,
                ]);
                $arret = $this->arrets->find($tourId, $stopId);
                if ($arret !== null) {
                    $this->durees->majLieu((string) $arret['lieu_id']);
                }

                return 'recu'; // arrêt encore inconnu : rejoué à son « arrivee »

            case 'echec':
                $stopId = (string) ($event['stopId'] ?? '');
                if ($stopId === '') {
                    return 'refuse';
                }
                $arretAvant = $this->arrets->find($tourId, $stopId);
                $stopId = $this->assurerArretCible($tourId, $stopId, $event, $id);
                if (!$estRejeu && ($arretAvant === null || (string) ($arretAvant['statut'] ?? '') === 'prevu')) {
                    (new DeplacementPointService($this->pdo, $this->entrepriseId))->terrainGagne($tourId, $stopId);
                }
                $this->arrets->maj($tourId, $stopId, [
                    'statut' => 'echec',
                    'motif_echec' => isset($event['data']['motif']) ? (string) $event['data']['motif'] : 'Échec',
                ]);
                $this->colisDeLArret($tourId, $stopId, true);

                return 'recu';

            case 'pause':
                $this->pauses->upsert(
                    $tourId,
                    (string) ($event['data']['pause_id'] ?? $id),
                    (string) ($event['data']['motif'] ?? 'autre'),
                    $at
                );
                $this->rejouer($tourId, $utilisateurId);

                return 'recu';

            case 'reprise':
                $pauseId = (string) ($event['data']['pause_id'] ?? '');
                if ($pauseId === '') {
                    return 'refuse';
                }
                $pause = $this->pauses->find($tourId, $pauseId);
                if ($pause !== null) {
                    $this->pauses->setFin($tourId, $pauseId, $at, max(0, strtotime($at) - strtotime((string) $pause['debut'])));
                }

                return 'recu'; // pause encore inconnue : rejouée à son « pause »

            case 'reorganiser':
                if (!is_array($event['data']['order'] ?? null)) {
                    return 'refuse';
                }
                foreach (array_values($event['data']['order']) as $position => $stopId) {
                    if (is_string($stopId)) {
                        $this->arrets->setPosition($tourId, $stopId, $position);
                    }
                }

                return 'recu';

            case 'fin_tournee':
                $tourneeAvant = $this->tournees->find($tourId);
                $dejaTerminee = $tourneeAvant !== null
                    && ((string) ($tourneeAvant['statut'] ?? '') === StatutTourneeService::TERMINEE
                        || $tourneeAvant['fin_reelle'] !== null);
                $totaux = [
                    'distance_m' => isset($event['data']['distance_m']) ? (int) $event['data']['distance_m'] : null,
                    'conduite_s' => isset($event['data']['conduite_s']) ? (int) $event['data']['conduite_s'] : null,
                    'sur_place_s' => isset($event['data']['sur_place_s']) ? (int) $event['data']['sur_place_s'] : null,
                    'pauses_s' => isset($event['data']['pauses_s']) ? (int) $event['data']['pauses_s'] : 0,
                    'retour_depot' => !empty($event['data']['retour_depot']) ? 1 : 0,
                ];
                if ($dejaTerminee) {
                    // Déjà terminée (clôture automatique sur le dernier point) : la première
                    // fin fait foi pour le statut et la date_fin ; on complète seulement les
                    // totaux terrain (distance, durées, retour au dépôt).
                    $this->tournees->setStatut($tourId, $totaux);

                    return 'recu';
                }
                // Statut unique : terminee + date_fin (fin_reelle) dans la même transaction ;
                // l'affectation liée suit (miroir). RGPD : la dernière position est effacée.
                $this->statuts->changerStatut($tourId, StatutTourneeService::TERMINEE, [
                    'fin_reelle' => $at,
                    ...$totaux,
                    'derniere_lat' => null,
                    'derniere_lng' => null,
                    'derniere_position_le' => null,
                ]);

                return 'recu';
        }

        return 'refuse';
    }

    /**
     * Rejoue, dans l'ordre des heures du téléphone, les événements déjà reçus
     * qui dépendent d'un arrêt ou d'une pause (effets idempotents).
     */
    private function rejouer(string $tourId, string $utilisateurId): void
    {
        foreach ($this->evenements->pourTournee($tourId, self::DEPENDANTS) as $stocke) {
            $event = $stocke['contenu'];
            $type = (string) ($event['type'] ?? '');
            $this->appliquer($event, $stocke['id'], $type, $tourId, $this->at($event), $utilisateurId, true);
        }
    }

    /**
     * Crée l'arrêt s'il est inconnu et que l'événement décrit son lieu (`data.place`) ;
     * sans lieu, l'événement reste stocké et sera rejoué à l'arrivée de l'arrêt.
     */
    private function assurerArret(string $tourId, string $stopId, array $event): void
    {
        if ($this->arrets->find($tourId, $stopId) !== null) {
            return;
        }
        $lieuId = $this->lieuDeLEvenement($event);
        if ($lieuId !== null) {
            $this->arrets->upsert($tourId, $stopId, $lieuId, (int) ($event['data']['position'] ?? 0));
        }
    }

    /**
     * Arrêt visé par un événement : l'identifiant reçu s'il existe, sinon l'arrêt auquel un événement
     * précédent du même identifiant a été rattaché, sinon un arrêt encore ouvert (prevu, sans fin sur place)
     * du même lieu dans la tournée, sinon un nouvel arrêt. Un second passage au même point reste donc
     * possible seulement quand le premier est terminé (fait, echec ou saute).
     */
    private function arretCible(string $tourId, string $stopId, string $lieuId, string $evenementId, int $position): string
    {
        if ($this->arrets->find($tourId, $stopId) !== null) {
            return $stopId;
        }
        $alias = $this->evenements->arretAlias($tourId, $stopId);
        if ($alias !== null && $this->arrets->find($tourId, $alias) !== null) {
            return $alias;
        }
        $ouvert = $this->arrets->ouvertDuLieu($tourId, $lieuId);
        if ($ouvert !== null) {
            $this->evenements->setArret($evenementId, $ouvert); // mémorise le rattachement (rejeu des événements)

            return $ouvert;
        }
        $this->arrets->upsert($tourId, $stopId, $lieuId, $position);

        return $stopId;
    }

    /** Comme assurerArret, avec le rattachement à un arrêt ouvert du même lieu ; renvoie l'arrêt à mettre à jour. */
    private function assurerArretCible(string $tourId, string $stopId, array $event, string $evenementId): string
    {
        if ($this->arrets->find($tourId, $stopId) !== null) {
            return $stopId;
        }
        $lieuId = $this->lieuDeLEvenement($event);
        if ($lieuId === null) {
            return $this->evenements->arretAlias($tourId, $stopId) ?? $stopId;
        }

        return $this->arretCible($tourId, $stopId, $lieuId, $evenementId, (int) ($event['data']['position'] ?? 0));
    }

    /** Tournée créée si absente (UUID fourni par le téléphone). */
    /** Vrai si l'événement viserait une tournée terminée (ou en recréerait une le même jour). */
    private function tourneeVerrouillee(?array $existante, string $type, string $at, string $utilisateurId, array $event = []): bool
    {
        // Verrou sur le statut stocké (source de vérité) ; `fin_reelle` reste accepté
        // en repli pour les tournées écrites avant la migration 017.
        if ($existante !== null
            && ((string) ($existante['statut'] ?? '') === StatutTourneeService::TERMINEE
                || $existante['fin_reelle'] !== null)
        ) {
            if ($type === 'fin_tournee') {
                return false; // une seconde fin ne change rien (la première fait foi)
            }
            // Tout ce qui est daté d'APRÈS la fin (redémarrage, nouvel arrêt…) est refusé ;
            // ce qui est daté d'avant (même un départ reçu en retard) reste accepté.
            return $at > (string) $existante['fin_reelle'];
        }
        // Nouvelle tournée (UUID inconnu) : refusée si l'affectation du jour est déjà terminée.
        if ($existante === null && $type === 'depart') {
            // V1.6 : l'affectation désignée par le téléphone (data.affectationId) prime sur le calcul par la date seule.
            $affectation = $this->affectationDesignee($event, substr($at, 0, 10), $utilisateurId)
                ?? $this->affectations->findByJourChauffeur(substr($at, 0, 10), $utilisateurId);
            if ($affectation !== null && (string) ($affectation['statut'] ?? '') === 'terminee') {
                return true;
            }
        }

        return false;
    }

    private function assurerTournee(string $tourId, string $at, string $utilisateurId, array $event = []): void
    {
        $date = substr($at, 0, 10);
        $this->tournees->ensure($tourId, $date, $utilisateurId, $this->affectationId($utilisateurId, $date, $event));
    }

    private function affectationId(string $utilisateurId, string $date, array $event = []): ?string
    {
        $affectation = $this->affectationDesignee($event, $date, $utilisateurId)
            ?? $this->affectations->findByJourChauffeur($date, $utilisateurId);

        return $affectation === null ? null : (string) $affectation['id'];
    }

    /**
     * V1.6 — Affectation désignée par le téléphone (data.affectationId), après contrôle de l'entreprise,
     * du chauffeur et de la date. Deux tournées le même jour ne se confondent plus. null = ancien calcul.
     *
     * @return array<string, mixed>|null
     */
    private function affectationDesignee(array $event, string $date, string $utilisateurId): ?array
    {
        $designee = is_array($event['data'] ?? null) && is_string($event['data']['affectationId'] ?? null)
            ? trim((string) $event['data']['affectationId'])
            : '';
        if ($designee === '' || preg_match('/^[0-9a-f-]{36}$/i', $designee) !== 1) {
            return null;
        }
        $affectation = $this->affectations->find($designee);
        if ($affectation === null
            || (string) $affectation['chauffeur_id'] !== $utilisateurId
            || substr((string) $affectation['date'], 0, 10) !== $date
        ) {
            return null;
        }

        return $affectation;
    }

    /**
     * V1.6 — Points explicitement ajoutés et retirés par le bureau sur l'affectation avant le départ.
     *
     * @return array{ajoutes: array<string, true>, retires: array<string, true>}
     */
    private function pointsDepart(string $tourId, array $event, string $at, string $utilisateurId): array
    {
        try {
            $tournee = $this->tournees->find($tourId);
            $affId = $tournee !== null && $tournee['affectation_id'] !== null ? (string) $tournee['affectation_id'] : null;
            $aff = $affId !== null ? $this->affectations->find($affId) : $this->affectationDesignee($event, substr($at, 0, 10), $utilisateurId);
            if ($aff === null) {
                return ['ajoutes' => [], 'retires' => []];
            }
            $pts = new \PrimeLogistics\Repositories\PointsAffectationRepository($this->pdo, $this->entrepriseId);
            if (!$pts->tablePresente()) {
                return ['ajoutes' => [], 'retires' => []];
            }
            $aid = (string) $aff['id'];
            $ajoutes = $pts->lieuxAjoutes($aid);
            $retires = $pts->lieuxRetires($aid);

            // Complète avec les déplacements permanents (« Toutes les semaines ») tracés dans points_deplacements,
            // en vérifiant l'appartenance effective actuelle pour ne pas contrarier un retour ponctuel.
            $effectifs = [];
            foreach ($pts->lieuxEffectifs([$aff])[$aid] ?? [] as $l) {
                $effectifs[(string) $l['id']] = true;
            }
            $st = $this->pdo->prepare(
                "SELECT lieu_id, affectation_source_id, affectation_cible_id
                 FROM points_deplacements
                 WHERE entreprise_id = ? AND statut = 'applique'
                   AND (affectation_source_id = ? OR affectation_cible_id = ?)"
            );
            $st->execute([$this->entrepriseId, $aid, $aid]);
            foreach ($st->fetchAll(\PDO::FETCH_ASSOC) ?: [] as $row) {
                $lid = (string) $row['lieu_id'];
                if ((string) ($row['affectation_source_id'] ?? '') === $aid && !isset($effectifs[$lid])) {
                    $retires[$lid] = true;
                }
                if ((string) ($row['affectation_cible_id'] ?? '') === $aid && isset($effectifs[$lid])) {
                    $ajoutes[$lid] = true;
                }
            }

            return ['ajoutes' => $ajoutes, 'retires' => $retires];
        } catch (\Throwable) {
            return ['ajoutes' => [], 'retires' => []];
        }
    }

    /** Lieu de l'événement : identifié par le téléphone, rapproché à 50 m, sinon créé. */
    private function lieuDeLEvenement(array $event): ?string
    {
        $data = is_array($event['data'] ?? null) ? $event['data'] : [];
        // Le client envoie le lieu sous « place » (V1.2 M5) ; « lieu » reste accepté.
        $lieu = is_array($data['place'] ?? $data['lieu'] ?? null) ? ($data['place'] ?? $data['lieu']) : null;
        if ($lieu === null) {
            return null;
        }
        $id = $lieu['id'] ?? null;
        if (is_string($id) && preg_match('/^[0-9a-f-]{36}$/i', $id) === 1
            && $this->lieux->find($id) !== null
        ) {
            return $id;
        }
        $lat = isset($lieu['lat']) && is_numeric($lieu['lat']) ? (float) $lieu['lat'] : null;
        $lng = isset($lieu['lng']) && is_numeric($lieu['lng']) ? (float) $lieu['lng'] : null;
        if ($lat === null || $lng === null) {
            return null;
        }
        $nom = is_string($lieu['nom'] ?? null) ? (string) $lieu['nom'] : null;
        $adresse = is_string($lieu['adresse'] ?? null) ? (string) $lieu['adresse'] : null;
        $proche = $this->lieux->findProche($lat, $lng, $nom, $adresse);
        if ($proche !== null) {
            return (string) $proche['id'];
        }

        return $this->lieux->save([
            'nom' => mb_substr($nom ?? 'Point ajouté', 0, 60),
            'telephone' => $this->texte($lieu['telephone'] ?? null, 40),
            'email' => $this->texte($lieu['email'] ?? null, 120),
            'informations' => $this->texte($lieu['informations'] ?? null, 500),
            'adresse' => $adresse,
            'lat' => $lat,
            'lng' => $lng,
            'type' => (($lieu['type'] ?? null) === 'boutique') ? 'boutique' : 'magasin',
            'enseigne' => is_string($lieu['enseigne'] ?? null) ? $lieu['enseigne'] : null,
            'creneau_debut' => is_string($lieu['creneau_debut'] ?? null) ? $lieu['creneau_debut'] : null,
            'creneau_fin' => is_string($lieu['creneau_fin'] ?? null) ? $lieu['creneau_fin'] : null,
        ]);
    }

    /** R : texte facultatif du contact d'un lieu, tronqué à la longueur de la base. */
    private function texte(mixed $value, int $max): ?string
    {
        $texte = is_string($value) ? trim($value) : '';

        return $texte === '' ? null : mb_substr($texte, 0, $max);
    }

    /** V1.7.0.1 : échec d'un arrêt = colis à ramener ; annulation = retour en arrière. Rejouable. */
    private function colisDeLArret(string $tourId, string $stopId, bool $echec): void
    {
        if (!UnitesRepository::tablePresente($this->pdo)) {
            return;
        }
        $st = $this->pdo->prepare(
            'SELECT a.lieu_id, a.motif_echec, t.date FROM arrets a
             JOIN tournees t ON t.id = a.tournee_id AND t.entreprise_id = a.entreprise_id
             WHERE a.entreprise_id = ? AND a.tournee_id = ? AND a.id = ?'
        );
        $st->execute([$this->entrepriseId, $tourId, $stopId]);
        $arret = $st->fetch(\PDO::FETCH_ASSOC);
        if ($arret === false || $arret['lieu_id'] === null) {
            return;
        }
        $unites = new UnitesRepository($this->pdo, $this->entrepriseId);
        if ($echec) {
            $unites->retournerArret((string) $arret['date'], (string) $arret['lieu_id'], $stopId, $tourId, is_string($arret['motif_echec'] ?? null) ? $arret['motif_echec'] : null);
        } else {
            $unites->annulerRetourArret($stopId);
        }
    }

    /** Annule le dernier état d'un arrêt (fin sur place, échec ou arrivée) saisi par erreur. */
    private function annuler(array $event, string $tourId): string
    {
        $stopId = (string) ($event['stopId'] ?? '');
        $de = (string) ($event['data']['de'] ?? '');
        $arret = $stopId !== '' ? $this->arrets->find($tourId, $stopId) : null;
        if ($arret === null) {
            // Un arrêt inconnu du serveur sur une annulation d'arrivée n'a rien à annuler : ne bloque pas la file.
            if ($de === 'arrivee' && $stopId !== '') {
                return 'recu';
            }
            return 'refuse';
        }
        if ($de === 'fin_sur_place' || $de === 'echec') {
            $this->arrets->maj($tourId, $stopId, [
                'statut' => 'prevu', 'fin_sur_place' => null, 'fin_lat' => null,
                'fin_lng' => null, 'duree_s' => null, 'motif_echec' => null,
            ], true);
            if ($de === 'echec') {
                $this->colisDeLArret($tourId, $stopId, false);
            }
        } elseif ($de === 'arrivee') {
            $statutArret = (string) ($arret['statut'] ?? '');
            if ($statutArret === 'fait' || $statutArret === 'echec') {
                $this->dernierMotif = 'ARRET_TERMINE';
                return 'refuse';
            }
            if (!$this->annulerLivraisonEnCours($stopId)) {
                $this->dernierMotif = 'LIVRAISON_VERROUILLEE';
                return 'refuse';
            }
            $this->arrets->maj($tourId, $stopId, [
                'arrivee_reelle' => null, 'arrivee_lat' => null, 'arrivee_lng' => null,
            ], true);
        } else {
            return 'refuse';
        }

        // Un point repassé « prevu » après une clôture automatique : la tournée
        // terminée devient « Incomplète » (elle ne rouvre pas — aucun retour en
        // arrière depuis terminee).
        $tournee = $this->tournees->find($tourId);
        if ($tournee !== null && (string) ($tournee['statut'] ?? '') === StatutTourneeService::TERMINEE) {
            $this->statuts->marquerIncomplete($tourId);
        }

        return 'recu';
    }

    /**
     * V1.7.2 : lors de l'annulation d'une arrivée, refuse si une livraison est verrouillée ;
     * si une livraison est `en_cours`, rétablit les unités liées et supprime le brouillon serveur.
     */
    private function annulerLivraisonEnCours(string $arretId): bool
    {
        try {
            $st = $this->pdo->prepare(
                'SELECT id, statut FROM livraisons WHERE entreprise_id = ? AND arret_id = ? LIMIT 1'
            );
            $st->execute([$this->entrepriseId, $arretId]);
            $liv = $st->fetch(\PDO::FETCH_ASSOC);
        } catch (\PDOException) {
            return true; // Table absente (ancienne base sans migration 020).
        }
        if ($liv === false) {
            return true;
        }
        if ((string) ($liv['statut'] ?? '') === 'verrouillee') {
            return false;
        }
        $livId = (string) $liv['id'];
        if (UnitesRepository::tablePresente($this->pdo)) {
            $this->pdo->prepare(
                "UPDATE unites SET statut = 'attendu', motif = NULL, statut_le = NOW()
                 WHERE entreprise_id = ? AND arret_id = ? AND sens = 'collecte' AND statut IN ('collecte','manquant')"
            )->execute([$this->entrepriseId, $arretId]);
            $this->pdo->prepare(
                "UPDATE unites SET statut = IF(tournee_id IS NULL, 'attendu', 'charge'), motif = NULL, statut_le = NOW()
                 WHERE entreprise_id = ? AND arret_id = ? AND sens <> 'collecte' AND statut IN ('livre','refuse','avarie','retour')"
            )->execute([$this->entrepriseId, $arretId]);
        }
        $stMedias = $this->pdo->prepare(
            "SELECT chemin FROM medias WHERE entreprise_id = ? AND livraison_id = ? AND chemin IS NOT NULL AND chemin <> ''"
        );
        $stMedias->execute([$this->entrepriseId, $livId]);
        foreach ($stMedias->fetchAll(\PDO::FETCH_COLUMN) as $chemin) {
            if (is_string($chemin) && $chemin !== '') {
                $this->fichiersMediasASupprimer[] = $chemin;
            }
        }
        $this->pdo->prepare('DELETE FROM medias WHERE entreprise_id = ? AND livraison_id = ?')
            ->execute([$this->entrepriseId, $livId]);
        $this->pdo->prepare('DELETE FROM livraisons WHERE entreprise_id = ? AND id = ? AND statut <> ?')
            ->execute([$this->entrepriseId, $livId, 'verrouillee']);

        return true;
    }

    /**
     * V1.3.x : la tournée de l'événement (ou l'affectation qu'il porte dans
     * data.affectationId) a-t-elle été supprimée au bureau ? Toute erreur ou table
     * absente (migration 019 non appliquée) est traitée comme « non supprimée » :
     * la synchronisation garde son comportement d'avant.
     */
    private function elementSupprime(string $tourId, array $event): bool
    {
        if (!$this->tableSupprimesExiste()) {
            return false;
        }
        $data = is_array($event['data'] ?? null) ? $event['data'] : [];
        $affectationId = is_string($data['affectationId'] ?? null) ? (string) $data['affectationId'] : '';
        if ($tourId === '' && $affectationId === '') {
            return false;
        }
        try {
            $stmt = $this->pdo->prepare(
                "SELECT 1 FROM elements_supprimes
                 WHERE entreprise_id = ?
                   AND ((type = 'tournee' AND element_id = ?) OR (type = 'affectation' AND element_id = ?))
                 LIMIT 1"
            );
            $stmt->execute([$this->entrepriseId, $tourId, $affectationId]);

            return $stmt->fetchColumn() !== false;
        } catch (\Throwable) {
            return false;
        }
    }

    /** Vrai si la table `elements_supprimes` existe (migration 019 appliquée). */
    private function tableSupprimesExiste(): bool
    {
        if ($this->tableSupprimes !== null) {
            return $this->tableSupprimes;
        }
        try {
            $stmt = $this->pdo->prepare(
                'SELECT COUNT(*) FROM information_schema.TABLES
                 WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?'
            );
            $stmt->execute(['elements_supprimes']);
            $this->tableSupprimes = (int) $stmt->fetchColumn() > 0;
        } catch (\Throwable) {
            $this->tableSupprimes = false;
        }

        return $this->tableSupprimes;
    }

    /** Heure du téléphone, au format base (heure de l'appli — les ISO sont en « Z »). */
    private function at(array $event): string
    {
        $at = is_string($event['at'] ?? null) ? (string) $event['at'] : '';
        try {
            return (new \DateTimeImmutable($at))
                ->setTimezone(new \DateTimeZone(date_default_timezone_get()))
                ->format('Y-m-d H:i:s');
        } catch (\Exception) {
            return date('Y-m-d H:i:s');
        }
    }

    private function contenu(array $event): ?array
    {
        return [
            'type' => $event['type'] ?? null,
            'tourId' => $event['tourId'] ?? null,
            'stopId' => $event['stopId'] ?? null,
            'at' => $event['at'] ?? null,
            'lat' => $event['lat'] ?? null,
            'lng' => $event['lng'] ?? null,
            'data' => $event['data'] ?? null,
        ];
    }
}
