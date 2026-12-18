# Étape 2 — requête SQL la plus coûteuse et EXPLAIN des actions lentes

Source : journal des requêtes lentes MySQL (seuil 0,25 s) pendant la mesure ; EXPLAIN exécuté sur la base du palier. Généré par `scripts/stress/rapport-etape2.mjs`.

## Palier S (profil libre)

### stats.apercu 3 mois — lent

Requête la plus coûteuse : 0.412145 s, 107755 lignes lues, 65 envoyées.

```sql
SELECT t.date AS d, COALESCE(SUM(ll.qte_finale), 0) AS n FROM livraison_lignes ll
        JOIN livraisons l ON l.id = ll.livraison_id
        JOIN arrets a ON a.id = l.arret_id
        JOIN tournees t ON t.id = a.tournee_id WHERE ll.type = 'perime' AND t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2026-06-22' AND '2026-09-19' GROUP BY t.date
```

```
+----+-------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                                         | key                | key_len | ref                       | rows  | filtered | Extra                        |
+----+-------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
|  1 | SIMPLE      | a     | NULL       | index  | PRIMARY,idx_arret_tournee                                                                                                                             | idx_arret_tournee  | 146     | NULL                      | 39180 |   100.00 | Using index; Using temporary |
|  1 | SIMPLE      | t     | NULL       | eq_ref | PRIMARY,idx_tournee_entreprise,idx_tournee_chauffeur,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | PRIMARY            | 144     | prime_stress.a.tournee_id |     1 |     6.44 | Using where                  |
|  1 | SIMPLE      | l     | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                                            | uq_livraison_arret | 144     | prime_stress.a.id         |     1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                                      | idx_ll_livraison   | 145     | prime_stress.l.id,const   |     2 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
```

### stats.apercu 12 mois — bloquant

Requête la plus coûteuse : 1.673524 s, 154828 lignes lues, 260 envoyées.

```sql
SELECT t.date AS d, COALESCE(SUM(ll.qte_finale), 0) AS n FROM livraison_lignes ll
        JOIN livraisons l ON l.id = ll.livraison_id
        JOIN arrets a ON a.id = l.arret_id
        JOIN tournees t ON t.id = a.tournee_id WHERE ll.type = 'perime' AND t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2025-12-19' AND '2026-12-18' GROUP BY t.date
```

```
+----+-------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+------------------------+---------+-------------------------+------+----------+------------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                                         | key                    | key_len | ref                     | rows | filtered | Extra                              |
+----+-------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+------------------------+---------+-------------------------+------+----------+------------------------------------+
|  1 | SIMPLE      | t     | NULL       | ref    | PRIMARY,idx_tournee_entreprise,idx_tournee_chauffeur,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_entreprise | 144     | const                   | 1262 |     2.78 | Using index condition; Using where |
|  1 | SIMPLE      | a     | NULL       | ref    | PRIMARY,idx_arret_tournee                                                                                                                             | idx_arret_tournee      | 144     | prime_stress.t.id       |   14 |   100.00 | Using index                        |
|  1 | SIMPLE      | l     | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                                            | uq_livraison_arret     | 144     | prime_stress.a.id       |    1 |   100.00 | Using index                        |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                                      | idx_ll_livraison       | 145     | prime_stress.l.id,const |    2 |   100.00 | NULL                               |
+----+-------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+------------------------+---------+-------------------------+------+----------+------------------------------------+
```

### stats.chauffeurs 3 mois — lent

Requête la plus coûteuse : 1.545308 s, 93485 lignes lues, 10 envoyées.

```sql
SELECT t.chauffeur_id AS id, COUNT(*) AS total,
                    SUM(EXISTS (SELECT 1 FROM medias m WHERE m.livraison_id = l.id AND m.type = 'photo')
                        AND EXISTS (SELECT 1 FROM medias m2 WHERE m2.livraison_id = l.id AND m2.type = 'signature')) AS completes
             FROM livraisons l JOIN arrets a ON a.id = l.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2026-09-20' AND '2026-12-18' AND l.statut = 'verrouillee' AND t.chauffeur_id IS NOT NULL GROUP BY t.chauffeur_id
```

```
+----+--------------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+----------------------------+---------+-------------------+------+----------+------------------------------------+
| id | select_type        | table | partitions | type   | possible_keys                                                                                                                                         | key                        | key_len | ref               | rows | filtered | Extra                              |
+----+--------------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+----------------------------+---------+-------------------+------+----------+------------------------------------+
|  1 | PRIMARY            | t     | NULL       | range  | PRIMARY,idx_tournee_entreprise,idx_tournee_chauffeur,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_hist_chauffeur | 289     | NULL              | 1262 |     2.78 | Using index condition; Using where |
|  1 | PRIMARY            | a     | NULL       | ref    | PRIMARY,idx_arret_tournee                                                                                                                             | idx_arret_tournee          | 144     | prime_stress.t.id |   14 |   100.00 | Using index                        |
|  1 | PRIMARY            | l     | NULL       | eq_ref | uq_livraison_arret                                                                                                                                    | uq_livraison_arret         | 144     | prime_stress.a.id |    1 |    33.33 | Using where                        |
|  3 | DEPENDENT SUBQUERY | m2    | NULL       | ref    | idx_media_livraison                                                                                                                                   | idx_media_livraison        | 145     | func              |    6 |    50.00 | Using where                        |
|  2 | DEPENDENT SUBQUERY | m     | NULL       | ref    | idx_media_livraison                                                                                                                                   | idx_media_livraison        | 145     | func              |    6 |    50.00 | Using where                        |
+----+--------------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+----------------------------+---------+-------------------+------+----------+------------------------------------+
```

### stats.chauffeurs 12 mois — bloquant

Requête la plus coûteuse : 2.25107 s, 153638 lignes lues, 10 envoyées.

```sql
SELECT t.chauffeur_id AS id, COUNT(*) AS total,
                    SUM(EXISTS (SELECT 1 FROM medias m WHERE m.livraison_id = l.id AND m.type = 'photo')
                        AND EXISTS (SELECT 1 FROM medias m2 WHERE m2.livraison_id = l.id AND m2.type = 'signature')) AS completes
             FROM livraisons l JOIN arrets a ON a.id = l.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2025-12-19' AND '2026-12-18' AND l.statut = 'verrouillee' AND t.chauffeur_id IS NOT NULL GROUP BY t.chauffeur_id
```

```
+----+--------------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+----------------------------+---------+-------------------+------+----------+------------------------------------+
| id | select_type        | table | partitions | type   | possible_keys                                                                                                                                         | key                        | key_len | ref               | rows | filtered | Extra                              |
+----+--------------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+----------------------------+---------+-------------------+------+----------+------------------------------------+
|  1 | PRIMARY            | t     | NULL       | range  | PRIMARY,idx_tournee_entreprise,idx_tournee_chauffeur,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_hist_chauffeur | 289     | NULL              | 1262 |     2.78 | Using index condition; Using where |
|  1 | PRIMARY            | a     | NULL       | ref    | PRIMARY,idx_arret_tournee                                                                                                                             | idx_arret_tournee          | 144     | prime_stress.t.id |   14 |   100.00 | Using index                        |
|  1 | PRIMARY            | l     | NULL       | eq_ref | uq_livraison_arret                                                                                                                                    | uq_livraison_arret         | 144     | prime_stress.a.id |    1 |    33.33 | Using where                        |
|  3 | DEPENDENT SUBQUERY | m2    | NULL       | ref    | idx_media_livraison                                                                                                                                   | idx_media_livraison        | 145     | func              |    6 |    50.00 | Using where                        |
|  2 | DEPENDENT SUBQUERY | m     | NULL       | ref    | idx_media_livraison                                                                                                                                   | idx_media_livraison        | 145     | func              |    6 |    50.00 | Using where                        |
+----+--------------------+-------+------------+--------+-------------------------------------------------------------------------------------------------------------------------------------------------------+----------------------------+---------+-------------------+------+----------+------------------------------------+
```

### stats.magasins 3 mois — lent

Requête la plus coûteuse : 0.460545 s, 107355 lignes lues, 105 envoyées.

```sql
SELECT a.lieu_id AS id, COALESCE(SUM(ll.qte_finale), 0) AS n
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2026-09-20' AND '2026-12-18' AND ll.type = 'perime' AND a.lieu_id IS NOT NULL GROUP BY a.lieu_id
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                | key_len | ref                       | rows  | filtered | Extra                        |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
|  1 | SIMPLE      | a     | NULL       | ALL    | PRIMARY,idx_arret_tournee,fk_arret_lieu                                                                                         | NULL               | NULL    | NULL                      | 39180 |    50.00 | Using where; Using temporary |
|  1 | SIMPLE      | t     | NULL       | eq_ref | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | PRIMARY            | 144     | prime_stress.a.tournee_id |     1 |     6.34 | Using where                  |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret | 144     | prime_stress.a.id         |     1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison   | 145     | prime_stress.li.id,const  |     2 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
```

### stats.magasins 12 mois — bloquant

Requête la plus coûteuse : 1.750239 s, 154838 lignes lues, 105 envoyées.

```sql
SELECT a.lieu_id AS id, COALESCE(SUM(ll.qte_finale), 0) AS n
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2025-12-19' AND '2026-12-18' AND ll.type = 'perime' AND a.lieu_id IS NOT NULL GROUP BY a.lieu_id
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------------+------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                     | key_len | ref                      | rows | filtered | Extra                        |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------------+------+----------+------------------------------+
|  1 | SIMPLE      | t     | NULL       | ref    | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_affectation | 144     | const                    | 1262 |     2.78 | Using where; Using temporary |
|  1 | SIMPLE      | a     | NULL       | ref    | PRIMARY,idx_arret_tournee,fk_arret_lieu                                                                                         | idx_arret_tournee       | 144     | prime_stress.t.id        |   14 |    50.00 | Using where                  |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret      | 144     | prime_stress.a.id        |    1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison        | 145     | prime_stress.li.id,const |    2 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------------+------+----------+------------------------------+
```

### stats.produits 3 mois — lent

Requête la plus coûteuse : 0.746187 s, 135216 lignes lues, 30157 envoyées.

```sql
SELECT COALESCE(ll.produit_id, ll.code_barres, ll.libelle) AS cle, MAX(ll.libelle) AS libelle,
                    COALESCE(SUM(CASE WHEN ll.type = 'perime' THEN ll.qte_finale END), 0) AS perimes,
                    SUM(ll.type = 'bl' AND ll.motif = 'Produit manquant') AS manquants,
                    SUM(ll.type = 'bl' AND ll.motif = 'Refus magasin') AS refus
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2026-09-20' AND '2026-12-18' GROUP BY cle
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                | key_len | ref                       | rows  | filtered | Extra                        |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
|  1 | SIMPLE      | a     | NULL       | index  | PRIMARY,idx_arret_tournee                                                                                                       | idx_arret_tournee  | 146     | NULL                      | 39180 |   100.00 | Using index; Using temporary |
|  1 | SIMPLE      | t     | NULL       | eq_ref | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | PRIMARY            | 144     | prime_stress.a.tournee_id |     1 |     6.34 | Using where                  |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret | 144     | prime_stress.a.id         |     1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison   | 144     | prime_stress.li.id        |     4 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
```

### stats.produits 12 mois — bloquant

Requête la plus coûteuse : 2.934844 s, 267239 lignes lues, 48803 envoyées.

```sql
SELECT COALESCE(ll.produit_id, ll.code_barres, ll.libelle) AS cle, MAX(ll.libelle) AS libelle,
                    COALESCE(SUM(CASE WHEN ll.type = 'perime' THEN ll.qte_finale END), 0) AS perimes,
                    SUM(ll.type = 'bl' AND ll.motif = 'Produit manquant') AS manquants,
                    SUM(ll.type = 'bl' AND ll.motif = 'Refus magasin') AS refus
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2025-12-19' AND '2026-12-18' GROUP BY cle
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                     | key_len | ref                | rows | filtered | Extra                        |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+------------------------------+
|  1 | SIMPLE      | t     | NULL       | ref    | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_affectation | 144     | const              | 1262 |     2.78 | Using where; Using temporary |
|  1 | SIMPLE      | a     | NULL       | ref    | PRIMARY,idx_arret_tournee                                                                                                       | idx_arret_tournee       | 144     | prime_stress.t.id  |   14 |   100.00 | Using index                  |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret      | 144     | prime_stress.a.id  |    1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison        | 144     | prime_stress.li.id |    4 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+------------------------------+
```

### stats.recommandations 1 mois — lent

Requête la plus coûteuse : 0.544631 s, 21695 lignes lues, 13187 envoyées.

```sql
SELECT COALESCE(ll.produit_id, ll.code_barres, ll.libelle) AS cle, MAX(ll.libelle) AS libelle,
                    COALESCE(SUM(CASE WHEN ll.type = 'perime' THEN ll.qte_finale END), 0) AS perimes,
                    SUM(ll.type = 'bl' AND ll.motif = 'Produit manquant') AS manquants,
                    SUM(ll.type = 'bl' AND ll.motif = 'Refus magasin') AS refus
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2026-11-19' AND '2026-12-18' GROUP BY cle
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+-------------------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                     | key_len | ref                | rows | filtered | Extra                                     |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+-------------------------------------------+
|  1 | SIMPLE      | t     | NULL       | range  | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_statut_date | 148     | NULL               |  210 |   100.00 | Using where; Using index; Using temporary |
|  1 | SIMPLE      | a     | NULL       | ref    | PRIMARY,idx_arret_tournee                                                                                                       | idx_arret_tournee       | 144     | prime_stress.t.id  |   14 |   100.00 | Using index                               |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret      | 144     | prime_stress.a.id  |    1 |   100.00 | Using index                               |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison        | 144     | prime_stress.li.id |    4 |   100.00 | NULL                                      |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+-------------------------------------------+
```

### stats.recommandations 3 mois — bloquant

Requête la plus coûteuse : 1.093284 s, 135216 lignes lues, 30157 envoyées.

```sql
SELECT COALESCE(ll.produit_id, ll.code_barres, ll.libelle) AS cle, MAX(ll.libelle) AS libelle,
                    COALESCE(SUM(CASE WHEN ll.type = 'perime' THEN ll.qte_finale END), 0) AS perimes,
                    SUM(ll.type = 'bl' AND ll.motif = 'Produit manquant') AS manquants,
                    SUM(ll.type = 'bl' AND ll.motif = 'Refus magasin') AS refus
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2026-09-20' AND '2026-12-18' GROUP BY cle
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                | key_len | ref                       | rows  | filtered | Extra                        |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
|  1 | SIMPLE      | a     | NULL       | index  | PRIMARY,idx_arret_tournee                                                                                                       | idx_arret_tournee  | 146     | NULL                      | 39180 |   100.00 | Using index; Using temporary |
|  1 | SIMPLE      | t     | NULL       | eq_ref | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | PRIMARY            | 144     | prime_stress.a.tournee_id |     1 |     6.34 | Using where                  |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret | 144     | prime_stress.a.id         |     1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison   | 144     | prime_stress.li.id        |     4 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+--------------------+---------+---------------------------+-------+----------+------------------------------+
```

### stats.recommandations 12 mois — bloquant

Requête la plus coûteuse : 3.10998 s, 267239 lignes lues, 48803 envoyées.

```sql
SELECT COALESCE(ll.produit_id, ll.code_barres, ll.libelle) AS cle, MAX(ll.libelle) AS libelle,
                    COALESCE(SUM(CASE WHEN ll.type = 'perime' THEN ll.qte_finale END), 0) AS perimes,
                    SUM(ll.type = 'bl' AND ll.motif = 'Produit manquant') AS manquants,
                    SUM(ll.type = 'bl' AND ll.motif = 'Refus magasin') AS refus
             FROM livraison_lignes ll JOIN livraisons li ON li.id = ll.livraison_id
             JOIN arrets a ON a.id = li.arret_id JOIN tournees t ON t.id = a.tournee_id
             WHERE t.entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND t.statut = 'terminee' AND t.date BETWEEN '2025-12-19' AND '2026-12-18' GROUP BY cle
```

```
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+------------------------------+
| id | select_type | table | partitions | type   | possible_keys                                                                                                                   | key                     | key_len | ref                | rows | filtered | Extra                        |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+------------------------------+
|  1 | SIMPLE      | t     | NULL       | ref    | PRIMARY,idx_tournee_entreprise,idx_tournee_affectation,idx_tournee_type_date,idx_tournee_hist_chauffeur,idx_tournee_statut_date | idx_tournee_affectation | 144     | const              | 1262 |     2.78 | Using where; Using temporary |
|  1 | SIMPLE      | a     | NULL       | ref    | PRIMARY,idx_arret_tournee                                                                                                       | idx_arret_tournee       | 144     | prime_stress.t.id  |   14 |   100.00 | Using index                  |
|  1 | SIMPLE      | li    | NULL       | eq_ref | PRIMARY,uq_livraison_arret                                                                                                      | uq_livraison_arret      | 144     | prime_stress.a.id  |    1 |   100.00 | Using index                  |
|  1 | SIMPLE      | ll    | NULL       | ref    | idx_ll_livraison                                                                                                                | idx_ll_livraison        | 144     | prime_stress.li.id |    4 |   100.00 | NULL                         |
+----+-------------+-------+------------+--------+---------------------------------------------------------------------------------------------------------------------------------+-------------------------+---------+--------------------+------+----------+------------------------------+
```

### produits.catalogue (complet) — lent

Requête la plus coûteuse : 0.926901 s, 100000 lignes lues, 50000 envoyées.

```sql
SELECT id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le
             FROM produits
             WHERE entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001'
             ORDER BY libelle ASC
```

```
+----+-------------+----------+------------+------+---------------------------------+-----------------+---------+-------+-------+----------+----------------+
| id | select_type | table    | partitions | type | possible_keys                   | key             | key_len | ref   | rows  | filtered | Extra          |
+----+-------------+----------+------------+------+---------------------------------+-----------------+---------+-------+-------+----------+----------------+
|  1 | SIMPLE      | produits | NULL       | ref  | uq_produit_code,idx_produit_maj | uq_produit_code | 144     | const | 24799 |   100.00 | Using filesort |
+----+-------------+----------+------------+------+---------------------------------+-----------------+---------+-------+-------+----------+----------------+
```

### produits.catalogue (delta 1 h) — lent

Requête la plus coûteuse : 1.330384 s, 100000 lignes lues, 50000 envoyées.

```sql
SELECT id, code_barres, libelle, categorie, actif, cree_par_scan, maj_le
                 FROM produits
                 WHERE entreprise_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND maj_le > '2026-12-18 20:05:47'
                 ORDER BY libelle ASC
```

```
+----+-------------+----------+------------+------+---------------------------------+-----------------+---------+-------+-------+----------+-----------------------------+
| id | select_type | table    | partitions | type | possible_keys                   | key             | key_len | ref   | rows  | filtered | Extra                       |
+----+-------------+----------+------------+------+---------------------------------+-----------------+---------+-------+-------+----------+-----------------------------+
|  1 | SIMPLE      | produits | NULL       | ref  | uq_produit_code,idx_produit_maj | uq_produit_code | 144     | const | 24799 |    33.33 | Using where; Using filesort |
+----+-------------+----------+------------+------+---------------------------------+-----------------+---------+-------+-------+----------+-----------------------------+
```
