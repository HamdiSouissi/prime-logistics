-- Prime Logistics V1.5 — Migration 022 : index des requêtes de la page Statistiques (lot 6 de l'audit de performance).
-- Idempotente et relançable : chaque index n'est créé que s'il n'existe pas (comme 006, 009 et 011).
-- Sans la table `preparations` (migration 020 pas encore passée), l'instruction ne fait rien.
-- EXPLAIN avant/après : voir docs/PERF.md. Seuls les index réellement utilisés par les requêtes Statistiques sont ajoutés.

-- 1. Préparations rattachées directement à une tournée (branche 1 de la jointure préparations ↔ tournées).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preparations') = 1
    AND (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preparations' AND INDEX_NAME = 'idx_preparation_tournee') = 0,
    'ALTER TABLE preparations ADD KEY idx_preparation_tournee (entreprise_id, tournee_id)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Préparations rattachées par l'affectation (branche 2, tournée pas encore créée au moment de la préparation).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preparations') = 1
    AND (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preparations' AND INDEX_NAME = 'idx_preparation_affectation') = 0,
    'ALTER TABLE preparations ADD KEY idx_preparation_affectation (entreprise_id, affectation_id)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
