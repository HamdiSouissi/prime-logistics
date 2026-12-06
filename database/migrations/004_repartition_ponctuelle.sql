-- Prime Logistics V1.3.1 — Migration 004 : tournées ponctuelles (répartition automatique).
-- Une tournée ponctuelle porte la liste ordonnée des arrêts d'une affectation
-- issue du planificateur automatique, tout en restant masquée dans Tournées types.

ALTER TABLE tournees_types
    ADD COLUMN ponctuelle TINYINT(1) NOT NULL DEFAULT 0 AFTER nom;
