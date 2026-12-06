-- Prime Logistics V1.3.2 — Migration 010 : archivage réel des points et suppression définitive.
-- Ajoute la colonne archive sur lieux et les colonnes instantané (nom, adresse) sur arrets
-- pour conserver l'historique lisible lors de la suppression définitive d'un point.

ALTER TABLE lieux
    ADD COLUMN archive TINYINT(1) NOT NULL DEFAULT 0 AFTER favori,
    ADD KEY idx_lieu_entreprise_archive (entreprise_id, archive, nom);

ALTER TABLE arrets
    ADD COLUMN lieu_nom VARCHAR(60) NULL AFTER lieu_id,
    ADD COLUMN lieu_adresse VARCHAR(255) NULL AFTER lieu_nom;

UPDATE arrets a
JOIN lieux l ON l.id = a.lieu_id AND l.entreprise_id = a.entreprise_id
SET a.lieu_nom = l.nom, a.lieu_adresse = l.adresse
WHERE a.lieu_nom IS NULL;

ALTER TABLE arrets
    DROP FOREIGN KEY fk_arret_lieu;

ALTER TABLE arrets
    MODIFY COLUMN lieu_id CHAR(36) NULL,
    ADD CONSTRAINT fk_arret_lieu FOREIGN KEY (lieu_id)
        REFERENCES lieux (id) ON DELETE SET NULL;
