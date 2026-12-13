-- Prime Logistics V1.3.2 — Migration 009 : index de performance (planning, tournées types, lieux, utilisateurs).
-- Complète 001_init.sql et 006_index_performance.sql après analyse EXPLAIN.

ALTER TABLE affectations
    ADD KEY idx_affectation_date_depart (entreprise_id, date, depart_prevu),
    ADD KEY idx_affectation_statut_date (entreprise_id, statut, date),
    ADD KEY idx_affectation_type_date (entreprise_id, tournee_type_id, date);

ALTER TABLE tournees_types
    ADD KEY idx_type_entreprise_ponct_nom (entreprise_id, ponctuelle, nom);

ALTER TABLE tournees
    ADD KEY idx_tournee_type_date (entreprise_id, tournee_type_id, date, fin_reelle);

ALTER TABLE lieux
    ADD KEY idx_lieu_entreprise_nom (entreprise_id, nom);

ALTER TABLE utilisateurs
    ADD KEY idx_utilisateur_entreprise_nom (entreprise_id, nom);
