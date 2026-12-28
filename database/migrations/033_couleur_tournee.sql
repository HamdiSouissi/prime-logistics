-- Prime Logistics V1.7.2 — Migration 033 : couleur persistante unique par tournée type.
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

SET @sql := IF(
    (SELECT COUNT(*) FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tournees_types' AND COLUMN_NAME = 'couleur') = 0,
    'ALTER TABLE tournees_types ADD COLUMN couleur CHAR(7) NULL AFTER nom',
    'DO 0'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- Attribue une couleur aux tournées types existantes, par entreprise, dans l'ordre de cree_le.
-- Au-delà des 24 couleurs de la palette, génère une teinte HSL convertie en hexadécimal par angle d'or.
UPDATE tournees_types tt
JOIN (
    SELECT
        id,
        ROW_NUMBER() OVER (PARTITION BY entreprise_id ORDER BY cree_le ASC, id ASC) AS rn
    FROM tournees_types
) ordre ON ordre.id = tt.id
SET tt.couleur = CASE
    WHEN ordre.rn <= 24 THEN ELT(
        ordre.rn,
        '#D11F2B', '#0A66D6', '#1E8238', '#B86B00', '#7A46E5', '#007A87',
        '#C2256B', '#3F51B5', '#8F4F00', '#16795A', '#005F99', '#9E1C47',
        '#5C7000', '#6E3A8F', '#B83A1E', '#006E7F', '#3E6B1E', '#8E3E7E',
        '#2B4C8C', '#7C4722', '#0D6E6E', '#A61E4D', '#4338CA', '#9A5B00'
    )
    ELSE CONCAT(
        '#',
        LPAD(HEX(ROUND(48 + 115 * (0.5 + 0.5 * COS(RADIANS(MOD(23 + (ordre.rn - 25) * 137.507764, 360)))))), 2, '0'),
        LPAD(HEX(ROUND(48 + 115 * (0.5 + 0.5 * COS(RADIANS(MOD(23 + (ordre.rn - 25) * 137.507764 + 240, 360)))))), 2, '0'),
        LPAD(HEX(ROUND(48 + 115 * (0.5 + 0.5 * COS(RADIANS(MOD(23 + (ordre.rn - 25) * 137.507764 + 120, 360)))))), 2, '0')
    )
END
WHERE tt.couleur IS NULL;
