-- Prime Logistics V1.2 R — Migration 002 : contact des lieux.
-- Le nom devient obligatoire (60 caractères max). Ajout du téléphone, de l'e-mail
-- et des informations (texte libre). Les lieux existants sans nom reçoivent un nom
-- lisible : enseigne + première partie de l'adresse, sinon « Point ».
-- Les noms existants trop longs sont tronqués à 60 caractères.

UPDATE lieux SET nom = TRIM(CONCAT_WS(' ',
    CASE enseigne
        WHEN 'carrefour-city' THEN 'Carrefour City'
        WHEN 'franprix' THEN 'Franprix'
        WHEN 'monoprix' THEN 'Monoprix'
        WHEN 'intermarche' THEN 'Intermarché'
        WHEN 'g20' THEN 'G20'
        WHEN 'auchan' THEN 'Auchan'
        WHEN 'autre' THEN 'Autre'
    END,
    NULLIF(TRIM(SUBSTRING_INDEX(adresse, ',', 1)), '')))
WHERE TRIM(nom) = '';

UPDATE lieux SET nom = 'Point' WHERE TRIM(nom) = '';

UPDATE lieux SET nom = LEFT(TRIM(nom), 60);

ALTER TABLE lieux
    MODIFY nom VARCHAR(60) NOT NULL,
    ADD COLUMN telephone VARCHAR(40) NULL AFTER nom,
    ADD COLUMN email VARCHAR(120) NULL AFTER telephone,
    ADD COLUMN informations VARCHAR(500) NULL AFTER email;
