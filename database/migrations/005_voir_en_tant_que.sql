-- Prime Logistics V1.3.1 — Migration 005 : « Voir en tant que ».
-- La session de l'admin ou du dispatcher peut afficher l'application comme un autre
-- compte de la même entreprise, en lecture seule. Le jeton reste celui de la personne
-- connectée ; cette colonne indique seulement le compte affiché.

ALTER TABLE sessions
    ADD COLUMN apercu_utilisateur_id CHAR(36) NULL AFTER utilisateur_id,
    ADD CONSTRAINT fk_session_apercu FOREIGN KEY (apercu_utilisateur_id)
        REFERENCES utilisateurs (id) ON DELETE SET NULL;
