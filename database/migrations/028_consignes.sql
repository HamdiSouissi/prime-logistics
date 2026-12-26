-- Prime Logistics V1.7.0.2 — Migration 028 : consignes (contenants livrés et repris chez les clients).
-- Idempotente et relançable (MySQL 8 et MariaDB 11).

CREATE TABLE IF NOT EXISTS consignes_mouvements (
  id CHAR(36) NOT NULL,
  entreprise_id CHAR(36) NOT NULL,
  lieu_id CHAR(36) NULL,
  livraison_id CHAR(36) NULL,
  article_code VARCHAR(40) NOT NULL,
  article_libelle VARCHAR(40) NOT NULL,
  livre SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  repris SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  correction SMALLINT NOT NULL DEFAULT 0,
  source ENUM('livraison','correction') NOT NULL,
  note VARCHAR(200) NULL,
  tournee_nom VARCHAR(120) NULL,
  auteur_nom VARCHAR(120) NULL,
  fait_le DATETIME NOT NULL,
  cree_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_consigne_livraison (livraison_id, article_code),
  KEY idx_consigne_lieu (entreprise_id, lieu_id, fait_le),
  CONSTRAINT fk_consigne_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
  CONSTRAINT fk_consigne_lieu FOREIGN KEY (lieu_id) REFERENCES lieux (id) ON DELETE SET NULL,
  CONSTRAINT fk_consigne_livraison FOREIGN KEY (livraison_id) REFERENCES livraisons (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
