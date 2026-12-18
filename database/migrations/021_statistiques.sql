-- Prime Logistics V1.5 — Migration 021 : page Statistiques.
--
-- stats_recos_ignorees : recommandations masquées par un utilisateur (« Ignorer »), pendant 30 jours.
-- stats_recos_cache    : texte des recommandations rédigé par l'IA, gardé par entreprise et filtres
--                        (évite un appel IA à chaque ouverture ; ne contient que des chiffres agrégés).
--
-- Idempotente et relançable : CREATE TABLE IF NOT EXISTS.

CREATE TABLE IF NOT EXISTS stats_recos_ignorees (
  entreprise_id CHAR(36) NOT NULL,
  utilisateur_id CHAR(36) NOT NULL,
  cle VARCHAR(80) NOT NULL,
  ignore_jusqu_au DATETIME NOT NULL,
  PRIMARY KEY (entreprise_id, utilisateur_id, cle),
  CONSTRAINT fk_sri_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS stats_recos_cache (
  entreprise_id CHAR(36) NOT NULL,
  cle_filtre VARCHAR(160) NOT NULL,
  empreinte CHAR(40) NOT NULL,
  contenu JSON NOT NULL,
  genere_le DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (entreprise_id, cle_filtre),
  CONSTRAINT fk_src_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
