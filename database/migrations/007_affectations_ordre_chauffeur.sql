-- V1.3.2 : ordre personnalisé par le chauffeur sur une affectation à venir.

ALTER TABLE affectations
  ADD COLUMN ordre_chauffeur_json TEXT NULL DEFAULT NULL AFTER statut,
  ADD COLUMN ordre_modifie_par_chauffeur TINYINT(1) NOT NULL DEFAULT 0 AFTER ordre_chauffeur_json,
  ADD COLUMN ordre_modifie_le DATETIME NULL DEFAULT NULL AFTER ordre_modifie_par_chauffeur;
