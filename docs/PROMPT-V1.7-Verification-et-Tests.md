# Prime Logistics V1.7 — Vérification, corrections, puis phase de tests

Destinataire : un nouvel agent, qui n'a pas écrit ce code. Dossier : `C:\laragon\www\prime-logistics-v1.1`, branche `v1.7`.
Rédigé le 22/12/2026 après relecture partielle du code au commit `ce6c161`, **sans exécution**.

**Mission, d'une seule traite** : 1) corriger les défauts ci-dessous, 2) vérifier la V1.7 contre sa consigne, 3) écrire et lancer les tests, 4) rendre un seul compte rendu.

Consigne d'origine : `docs/PROMPT-V1.7-Forfaits-et-Essai.md`. Lis-la en entier : c'est la référence. Vérifie dans le code, pas dans le `CHANGELOG`.

---

## 0. Règles

1. Lis `AGENTS.md`. Ne lis, n'affiche et ne modifie jamais `config/config.php`. Pour les tests, utilise une configuration à part avec `PRIME_LOGISTICS_CONFIG`.
2. `git status` d'abord. Modifications non commitées autres que ce fichier : arrête-toi et liste-les. Ajoute ce fichier à ton premier commit.
3. Reste sur `v1.7`. **Aucun `git push`, aucune fusion dans `master`** : elle déploie en production.
4. Les tests sont maintenant autorisés, sur une base de TEST uniquement.
5. **Aucun appel réel à Stripe, aucun vrai e-mail.** Stripe est remplacé par un faux client HTTP ; les e-mails vont dans `storage/logs/mails/` ou vers un faux serveur SMTP local.
6. N'affaiblis jamais un test pour le faire passer. Ne touche pas à `tests/archive/`.
7. Corrections ciblées, sans réécriture ni nouvelle fonction.
8. Ne modifie pas la migration 025 si une base autre que celle de test l'a déjà reçue ; sinon, crée `026_…sql`, idempotente.
9. Les quatre règles de la consigne restent absolues : aucune entreprise existante limitée, aucune donnée de terrain perdue, le serveur et Stripe décident, aucun numéro de carte ni IBAN chez nous.

---

## 1. Défauts relevés

Pour chaque défaut B : écris d'abord le test qui échoue, corrige, vérifie qu'il passe. Si un point est faux, dis pourquoi.

### 1.1 À corriger avant tout

| N° | Où | Problème et résultat attendu |
|---|---|---|
| B1 | `AbonnementStripe::synchroniser()`, `Webhook` | **Un client désactivé pour impayé qui paie reste bloqué.** Seule `Administration::reactiver()` vide `desactive_le`. La consigne (2.5) veut que le paiement confirmé par le webhook réactive l'entreprise, seulement si le motif est `paiement`. Ajoute aussi la ligne au journal et l'e-mail `reactivee`. Cas à traiter : abonnement encore actif, et abonnement arrêté à la désactivation (l'accès revient alors en lecture seule). Une seule facture payée alors qu'une autre reste due ne réactive pas. |
| B2 | `Comptes.php` : `users.reset_password`, `users.update`, `users.deactivate` | **Le compte propriétaire n'est pas protégé.** Un autre administrateur de la même entreprise peut lui donner un mot de passe temporaire, puis se connecter avec tous les droits sur toutes les entreprises. Il peut aussi changer son e-mail et son rôle, ou le désactiver. Sur un compte `proprietaire = 1`, refuse ces trois actions, sauf au propriétaire lui-même pour son nom et son téléphone. |
| B3 | `auth.js › purgerDonneesLocales()`, `settings.js › deconnexion()`, `password.js` | La déconnexion vide toute la base `prime-sync`, `prime-livraison` et toutes les clés locales, donc aussi **les envois et la tournée mis de côté pour un autre compte**. `nombreEnAttente()` ne compte plus que le compte connecté : aucun avertissement n'apparaît. N'efface que les données du compte qui se déconnecte ; celles des autres comptes qui ne sont pas encore envoyées restent. |
| B4 | `public/sw.js` | `VERSION` vaut `prime-v238` et `ASSET_VERSION` vaut `v246`. `tests/audit-v15.test.mjs` (test 14) exige `prime-<ASSET_VERSION>` : **le déploiement s'arrêtera au contrôle**, et le cache de la coquille garde son ancien nom. Aligne les trois valeurs, une version plus haut, une seule fois à la fin. |
| B5 | `forfaits-quotidien.php`, étape 3 | Si le webhook `invoice.paid` est perdu, le rapprochement met la facture à « payée » mais appelle `synchroniser()` sans `confirme` : `impaye_depuis` reste rempli et **un client qui a payé passe en lecture seule après 7 jours**. Efface l'impayé quand Stripe ne montre plus aucune facture due. Même règle pour B1. |
| B6 | `check-server.php` et `.github/workflows/deploiement.yml` | Le déploiement exige « Tout est OK ». Tant que l'e-mail, Stripe, les mentions de facture ou la page CGV manquent, il finira **en échec après avoir déjà copié les fichiers**. Tant que l'inscription est fermée et qu'aucune clé réelle n'est posée, affiche ces points en `À REMPLIR`, sans les compter comme échecs. Ils redeviennent des échecs dès que `inscription.ouverte` vaut `true` ou qu'une clé `live` est présente. Migration 025 absente : toujours un échec. |
| B7 | `history-store.js`, `storage.js` (lieux connus, apprentissage), cache `tours.today` et `planning_reorders` de `sync-queue.js` | Ces données locales ne sont **pas séparées par compte**. Après un changement d'entreprise (session fermée sans déconnexion), l'ancien historique et les anciennes adresses restent visibles, et `migration.import_device` peut les envoyer dans la nouvelle entreprise. Sépare-les par compte, sans rien effacer. |

### 1.2 À corriger ensuite

| N° | Où | Problème |
|---|---|---|
| M1 | `ForfaitService::statut()` | Forfait offert plus court que la période déjà payée chez Stripe : à la fin de l'offre, le client passe en lecture seule jusqu'à la tâche du lendemain, alors qu'il a payé. |
| M2 | `ForfaitService::ligne()`, `SessionsRepository::findValide()` | Toute erreur SQL est prise pour « migration absente » et donne un accès `interne`, sans limite. Dans une transaction, un interblocage serait aussi avalé. N'accepte le repli que si la table ou la colonne manque ; laisse remonter le reste. |
| M3 | `auth.mdp.demander` | L'e-mail part pendant la requête, seulement si le compte existe : le temps de réponse révèle l'existence du compte. Envoie après avoir répondu, ou égalise la durée. |
| M4 | `Facturation::depuisStripe()` | Le statut dépend du type d'événement reçu. Un `invoice.finalized` traité après un `invoice.payment_failed` fait repasser la facture de « Échec » à « En cours ». Déduis l'état des données relues chez Stripe. |
| M5 | `initAuth()` | Après `rattacherStockage()`, la page se recharge mais le code continue. Vérifie qu'aucune sauvegarde ne réécrit la tournée de l'ancien compte sous le nouveau. |

### 1.3 À contrôler avec attention
- Montée de forfait en SEPA : droits ouverts avant l'encaissement. **Comportement accepté**, mais vérifie que l'échec déclenche bien les 7 jours de tolérance.
- « Modifier le paiement » : après un passage par le portail, le nouveau moyen est-il vraiment celui de l'abonnement, et `moyen_paiement` est-il mis à jour ?
- `migration.import_device` avec plus de points que le forfait : refus avant toute écriture.
- Lecture seule : le chauffeur termine et envoie sa tournée commencée, avec photos, chargement et signature.
- Cherche avec `rg` tout chemin de création de point, compte ou tournée absent de la liste du compte rendu.
- Les polices des pages publiques sont maintenant présentes (dernier commit). Vérifie qu'elles se chargent. Le PDF reste en Helvetica.

---

## 2. Vérification de la consigne
Reprends les 8 lots. Pour chaque ligne : Fait / Partiel / Absent / Faux, avec fichier et fonction. Corrige ce qui manque. Compare aussi chaque écran à sa maquette dans `docs/maquettes/inscription-forfaits/`.

---

## 3. Tests

Suis la structure de `tests/AuditV15Test.php` et des suites `*.test.mjs`. `scripts/tests-complets.mjs` les prend automatiquement.

**`ForfaitsTest.php`**
1. Migration 025 lancée deux fois ; toutes les entreprises déjà présentes sont `interne` ; application utilisable sans elle.
2. Statut dans chaque cas : essai, offert, manuel, Stripe, tolérance, désactivée, juste avant et juste après chaque échéance.
3. Chaque fonction × chaque forfait, sur les vraies routes.
4. Chaque limite : dernière création acceptée, suivante refusée, base inchangée. Deux créations **simultanées** sur la dernière place : une seule réussit.
5. Import trop grand : refusé en entier. Supprimer une tournée ne rend pas le crédit.
6. Lecture seule et désactivation : `tours.sync`, chargement, livraison, verrouillage et photos acceptés ; toute autre écriture refusée.
7. `interne` : aucune limite, réponses identiques à la V1.6.1.

**`InscriptionTest.php`** : inscription fermée ; parcours complet ; code faux, expiré, 5 essais, 3 envois ; e-mail déjà connu avec réponse identique ; SIREN invalide, actif, essai déjà utilisé ; panne de l'API SIREN ; lien de mot de passe expiré, réutilisé, remplacé ; sessions fermées après changement ; aucun code ni jeton dans les journaux.

**`StripeTest.php`** (faux client HTTP)
1. Signature absente, fausse, trop vieille : 400. Même événement deux fois : un seul effet. Événements dans le désordre : même état final.
2. Le retour du navigateur n'active rien. Prix ou forfait inventé par le navigateur : refusé.
3. Achat carte, achat SEPA, échec, tolérance, lecture seule, paiement, réouverture.
4. Montée, descente à l'échéance, annulation du changement, résiliation, reprise.
5. B1, B5 et M1, chacun avec abonnement actif et abonnement arrêté.
6. Forfait offert pendant un abonnement ; achat pendant une offre.
7. Clé `live` hors production et mentions de facture vides : refusées.

**`FacturesTest.php`** : une facture par paiement ; numéros continus avec créations simultanées ; HT + TVA ≠ TTC non émise avec alerte ; remise et prorata ; remboursement partiel puis total ; facture inchangée après modification de l'entreprise ; conservée après suppression ; facture d'une autre entreprise refusée ; PDF valide avec accents et « € ».

**`AdministrationTest.php`** : chaque route `proprio.*` refusée à un administrateur ordinaire, un dispatcher, un chauffeur, en « Voir en tant que » et sans CSRF ; B2 ; dernier administrateur protégé ; changement d'entreprise (ancien historique intact, tournée en cours refusée, un seul compte actif, retour possible) ; création annulée en entier si un compte échoue ; aucune donnée métier d'un client dans les réponses.

**`ForfaitsQuotidienTest.php`** : deux passages le même jour sans double envoi ; simulation par défaut ; `interne`, offert, payant, ancien payant et désactivée **jamais supprimés** ; suppression d'un essai avec livraisons et photos ; les données et photos des autres entreprises restent intactes.

**`forfaits.test.mjs` et `comptes-locaux.test.mjs`** : pastille, cadenas, Mon forfait, Bien démarrer, écran désactivé, retour de paiement ; aucun prix pour le dispatcher, ni cadenas pour le chauffeur ; B3 et B7 avec deux comptes sur le même téléphone, en ligne et hors ligne.

**Passe complète** : `node scripts/tests-complets.mjs`. Ancienne suite en échec : adapte le test seulement si la V1.7 a changé ce comportement volontairement, sinon corrige le code. Relance tout après la dernière correction : **seul ce dernier résultat compte.**

**Contrôle visuel** : captures en 1366 × 768 et 390 × 844 de l'inscription (5 écrans), du nouveau mot de passe, de Mon forfait, d'un cadenas, de la commande, des factures, de l'entreprise, de l'écran désactivé et de l'administration (liste, fiche, offrir, désactiver, créer). Convertis en image une facture, un avoir et les 6 e-mails, et regarde-les.

---

## 4. Compte rendu unique
1. Verdict en une phrase : prêt ou non pour la recette de Hamdi.
2. Tableau B1 à B7 et M1 à M5 : confirmé, corrigé, commit, test qui le couvre.
3. Autres défauts et écarts trouvés dans les 8 lots.
4. Dernière passe complète : OK, échecs, ignorées. Une suite ignorée n'est pas réussie.
5. Tests adaptés, avec la raison.
6. Ce qui n'a pas pu être vérifié. Ne marque jamais « OK » une chose non exécutée.
7. Liste de contrôle pour Hamdi : paiement carte et SEPA dans Stripe en mode test, e-mails reçus sur Gmail et iPhone, téléphone partagé par deux chauffeurs.

Mets à jour `CHANGELOG.md`, `docs/FORFAITS.md` et l'en-tête de `docs/TESTS.md`, puis fais le commit final. Ne pousse rien.
