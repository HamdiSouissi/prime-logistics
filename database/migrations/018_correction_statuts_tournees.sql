-- Prime Logistics V1.3.x — Script 018 : CORRECTION DES DONNÉES (à lancer à la main).
--
-- Vérifier d'abord SELECT NOW(), CURDATE(); (fuseau du serveur MySQL = Europe/Paris)
--
-- À exécuter APRÈS la migration 017 (colonnes `statut` / `incomplete`).
-- NE PAS mettre en place en boucle (cron) : le filet de sécurité de l'application
-- (StatutTourneeService::cloturerPassees, appelé au chargement du planning, de
-- l'historique et de l'onglet Tournée) fait le même travail à la volée.
--
-- Ce que fait ce script :
--   1. Clôture les tournées RESTÉES OUVERTES alors que tous leurs points sont réglés
--      (fait / echec / saute) : tournées passées, PLUS la tournée du jour entièrement
--      traitée (celle du test du matin : « Fin de tournée » jamais cliqué).
--      → statut = terminee, incomplete = 0, fin_reelle (= date_fin) = heure du
--        dernier point validé (sinon départ réel, sinon horodatage du script).
--   2. Clôture les tournées passées restées en_cours/preparee AVEC des points non
--      réglés : → terminee, incomplete = 1 (badge « Incomplète » côté admin).
--   3. Reflète le statut sur les affectations liées (planning cohérent).
--
-- Idempotent : relançable sans effet de bord (les tournées déjà terminee sont ignorées).

-- 1 + 2. Clôture des tournées ouvertes (jours passés compris, points tous réglés).
UPDATE tournees t
SET t.statut = 'terminee',
    t.incomplete = IF(
        EXISTS (SELECT 1 FROM arrets a WHERE a.tournee_id = t.id AND a.statut = 'prevu'),
        1,
        0
    ),
    t.fin_reelle = COALESCE(
        (SELECT MAX(a.fin_sur_place) FROM arrets a
          WHERE a.tournee_id = t.id AND a.fin_sur_place IS NOT NULL),
        t.depart_reel,
        NOW()
    ),
    -- RGPD : aligné sur StatutTourneeService::cloturerPassees — la dernière position
    -- connue est effacée à la clôture.
    t.derniere_lat = NULL,
    t.derniere_lng = NULL,
    t.derniere_position_le = NULL
WHERE t.statut IN ('en_cours', 'preparee')
  AND (
        t.date < CURDATE()                                   -- jours précédents
     OR (t.date = CURDATE()                                  -- aujourd'hui : uniquement
         AND EXISTS (SELECT 1 FROM arrets a2                 -- une tournée avec des points
                      WHERE a2.tournee_id = t.id)            -- (jamais une tournée en cours vide)
         AND NOT EXISTS (SELECT 1 FROM arrets a              -- entièrement traitée
                          WHERE a.tournee_id = t.id AND a.statut = 'prevu'))
  );

-- 3. Reflet planning : une tournée terminée clôt son affectation.
UPDATE affectations a
JOIN tournees t ON t.affectation_id = a.id AND t.entreprise_id = a.entreprise_id
SET a.statut = 'terminee'
WHERE t.statut = 'terminee'
  AND a.statut <> 'terminee';