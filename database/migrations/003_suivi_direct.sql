-- Prime Logistics V1.3 — Migration 003 : suivi en direct.
-- Prévisions de la tournée (calculées au départ, plan du téléphone) et valeur de
-- la dernière position connue seule la dernière position (RGPD : aucun historique), effacée à la fin de la
-- tournée. Le téléphone des comptes sert
-- à appeler un chauffeur depuis le suivi.

ALTER TABLE tournees
    ADD COLUMN duree_prevue_s INT UNSIGNED NULL AFTER pauses_s,
    ADD COLUMN distance_prevue_m INT UNSIGNED NULL AFTER duree_prevue_s,
    ADD COLUMN fin_prevue DATETIME NULL AFTER distance_prevue_m,
    ADD COLUMN derniere_lat DECIMAL(9,6) NULL AFTER fin_prevue,
    ADD COLUMN derniere_lng DECIMAL(9,6) NULL AFTER derniere_lat,
    ADD COLUMN derniere_position_le DATETIME NULL AFTER derniere_lng;

ALTER TABLE utilisateurs
    ADD COLUMN telephone VARCHAR(40) NULL AFTER email;