-- Prime Logistics V1.3.x — Migration 017 : cycle de vie des tournées (statut unique).
--
-- Ajoute à `tournees` :
--   * `statut`     : SEULE source de vérité du cycle de vie, lue par toutes les vues
--                    (planning, historique admin/chauffeur, onglet Tournée, suivi).
--                    Valeurs : planifiee → preparee → en_cours → terminee.
--   * `incomplete` : 1 quand la tournée a été clôturée alors que des points restaient
--                    « prevu » (filet de sécurité / script 018) → badge « Incomplète »
--                    côté admin.
--
-- Note « date_fin » : la date de fin existe déjà sous le nom `fin_reelle` (DATETIME).
-- Aucune colonne `date_fin` dupliquée n'est ajoutée : principe « une seule source de
-- vérité » du correctif cycle de vie (2.1). `fin_reelle` EST la date_fin.
--
-- Idempotente et relançable : chaque ALTER vérifie information_schema ; le recalage
-- initial ne touche que les lignes encore à « planifiee ».

-- 1. Colonne statut (seule source de vérité du cycle de vie).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND COLUMN_NAME = 'statut') = 0,
    'ALTER TABLE tournees ADD COLUMN statut ENUM(''planifiee'',''preparee'',''en_cours'',''terminee'') NOT NULL DEFAULT ''planifiee'' AFTER tournee_type_nom',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Colonne incomplete (tournée clôturée avec des points non réglés).
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND COLUMN_NAME = 'incomplete') = 0,
    'ALTER TABLE tournees ADD COLUMN incomplete TINYINT(1) NOT NULL DEFAULT 0 AFTER statut',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 3. Recalage initial : les tournées existantes portent le statut déduit de leur
--    historique (fin / départ réels) au lieu du défaut « planifiee ».
UPDATE tournees SET statut = 'terminee' WHERE fin_reelle IS NOT NULL AND statut = 'planifiee';
UPDATE tournees SET statut = 'en_cours' WHERE fin_reelle IS NULL AND depart_reel IS NOT NULL AND statut = 'planifiee';

-- 4. Index : filet de sécurité (tournées passées non clôturées) et lectures par statut.
SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees' AND INDEX_NAME = 'idx_tournee_statut_date') = 0,
    'ALTER TABLE tournees ADD KEY idx_tournee_statut_date (entreprise_id, statut, date)',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;