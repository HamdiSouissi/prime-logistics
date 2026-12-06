-- Prime Logistics V1.3.1 — Migration 006 : index de performance (audit PERF-03 / QUA-06).
-- scripts/purge.php filtre evenements par recu_le et tentatives_connexion par cree_le
-- sans entreprise : sans ces index, chaque purge parcourt toute la table.
-- evenements.arret_id sert au rejeu des événements d'un arrêt (SyncService).

ALTER TABLE evenements
    ADD KEY idx_evenement_recu (recu_le),
    ADD KEY idx_evenement_arret (arret_id);

ALTER TABLE tentatives_connexion
    ADD KEY idx_tentative_date (cree_le);

ALTER TABLE tournees
    ADD KEY idx_tournee_affectation (entreprise_id, affectation_id);
