-- Prime Logistics V1.3.x — Migration 015 : mémorisation des chevauchements ignorés (« Garder ainsi »).
-- Idempotente et relançable sans erreur : chaque étape vérifie l'état courant dans information_schema.

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'affectations' AND COLUMN_NAME = 'conflit_ignore') = 0,
    'ALTER TABLE affectations ADD COLUMN conflit_ignore TINYINT(1) NOT NULL DEFAULT 0 AFTER statut',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
