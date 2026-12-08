-- Prime Logistics V1.3.x — Migration 011 : réouverture d'une tournée terminée et index de l'Historique.
-- Idempotente et relançable : chaque étape vérifie l'état courant dans information_schema.

-- 1. Date de la dernière réouverture (admin / dispatcher)
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND COLUMN_NAME = 'rouverte_le') = 0,
    'ALTER TABLE tournees ADD COLUMN rouverte_le DATETIME NULL DEFAULT NULL AFTER fin_reelle',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Compte qui a rouvert la tournée
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND COLUMN_NAME = 'rouverte_par') = 0,
    'ALTER TABLE tournees ADD COLUMN rouverte_par CHAR(36) NULL DEFAULT NULL AFTER rouverte_le',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Index Historique : filtre par chauffeur sur une période
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND INDEX_NAME = 'idx_tournee_hist_chauffeur') = 0,
    'ALTER TABLE tournees ADD KEY idx_tournee_hist_chauffeur (entreprise_id, chauffeur_id, date)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 4. Index Historique : affectations non faites sur une période
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'affectations' AND INDEX_NAME = 'idx_affectation_statut_date') = 0,
    'ALTER TABLE affectations ADD KEY idx_affectation_statut_date (entreprise_id, statut, date)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
