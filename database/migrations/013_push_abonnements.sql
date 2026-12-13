-- Prime Logistics V1.3.x — Migration 013 : abonnements Web Push (VAPID).
-- Idempotente et relançable sans erreur.

CREATE TABLE IF NOT EXISTS push_abonnements (
    id CHAR(36) NOT NULL,
    entreprise_id CHAR(36) NOT NULL,
    user_id CHAR(36) NOT NULL,
    endpoint VARCHAR(500) NOT NULL,
    p256dh VARCHAR(120) NOT NULL,
    auth VARCHAR(40) NOT NULL,
    appareil VARCHAR(80) NOT NULL DEFAULT '',
    echecs TINYINT(1) NOT NULL DEFAULT 1,
    cree_le DATETIME NOT NULL,
    vu_le DATETIME NULL,
    erreurs INT NOT NULL DEFAULT 0,
    PRIMARY KEY (id),
    UNIQUE KEY uq_push_endpoint (endpoint),
    KEY idx_push_entreprise_user (entreprise_id, user_id),
    CONSTRAINT fk_push_entreprise FOREIGN KEY (entreprise_id) REFERENCES entreprises (id) ON DELETE CASCADE,
    CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES utilisateurs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
