-- Prime Logistics V1.7.0.4 — Migration 030 : palettes (réserves dans la table des signalements, attente à quai).
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements' AND COLUMN_NAME = 'type' AND COLUMN_TYPE LIKE '%reserve%') = 0,
  'ALTER TABLE signalements MODIFY COLUMN type ENUM(''temperature'',''scelle'',''reserve'') NOT NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements' AND COLUMN_NAME = 'motif') = 0,
  'ALTER TABLE signalements ADD COLUMN motif VARCHAR(40) NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'signalements_suivi' AND COLUMN_NAME = 'genre' AND COLUMN_TYPE LIKE '%lettre%') = 0,
  'ALTER TABLE signalements_suivi MODIFY COLUMN genre ENUM(''signale'',''prevenu'',''ouvert'',''corrige'',''clos'',''signe'',''lettre'') NOT NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @sql := IF((SELECT COUNT(*) FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'arrets' AND COLUMN_NAME = 'attente_prevenue_le') = 0,
  'ALTER TABLE arrets ADD COLUMN attente_prevenue_le DATETIME NULL', 'DO 0');
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
