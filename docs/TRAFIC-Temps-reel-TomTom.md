# Prime Logistics — Trafic en temps réel (TomTom)

*Validé le 28/11/2026. Complète `claude/ROADMAP-Phases-8-10.md`. Contraintes inchangées : PHP natif, JS natif, aucune base de données, aucun framework, **services externes gratuits et sans carte bancaire** (Mapbox écarté pour cette raison).*

---

## 1. Choix

- **Fournisseur : TomTom Routing API — Calculate Route.** Offre gratuite d'environ **20 000 requêtes/mois**, **sans carte bancaire**, avec trafic en temps réel.
- **OSRM reste le moteur de base** (matrice des temps + algorithme TSP en PHP). TomTom sert d'**arbitre avec le trafic réel**, il ne remplace pas l'algorithme.
- **Non utilisés :**
  - TomTom Matrix Routing (quota gratuit trop faible, ~2 500/mois) ;
  - `computeBestOrder` de TomTom (optimise la **distance**, pas le temps avec trafic, et limité à 20 points).

## 2. Fonctionnement

1. **OSRM + TSP (PHP)** : calcul de la matrice des temps, puis génération des **3 meilleurs ordres de passage** (meilleure solution + 2 variantes, par exemple 2-opt avec départs différents).
2. **TomTom** : pour chacun des 3 ordres, un appel Calculate Route avec :
   - `traffic=true`
   - `departAt=now`
   - `travelMode=car`, `routeType=fastest`
   - points dans l'ordre (dépôt → arrêts → dépôt), **sans** `computeBestOrder`
3. **Choix** : l'ordre ayant le plus petit `travelTimeInSeconds` (avec trafic) est retenu.
4. **Affichage** :
   - tracé de la tournée (géométrie TomTom) ;
   - **heure d'arrivée estimée par arrêt** (à partir des `legs`) ;
   - **retard dû au trafic** (`trafficDelayInSeconds`), ex. « +12 min de trafic ».
5. **En cours de tournée** : bouton **« Recalculer avec le trafic actuel »** qui réoptimise les arrêts restants (`pending`) depuis la position actuelle, avec le même principe (OSRM + TSP → TomTom).

## 3. Quota et sécurités

- **Consommation** : 3 requêtes par planification, +1 par recalcul en route → **~4 requêtes max par tournée**, soit ~5 000 tournées/mois.
- **Clé TomTom côté serveur uniquement** (`config/config.php`), jamais envoyée au navigateur.
- **Cache fichier 5 minutes** (clé = liste ordonnée des coordonnées arrondies + tranche de 5 min) : relancer le même calcul ne consomme rien.
- **Compteur mensuel** (fichier JSON dans `storage/`, remis à zéro chaque mois).
- **Bascule automatique sur OSRM** si :
  - le compteur atteint **90 % du quota** ;
  - TomTom renvoie une erreur, un 429, ou ne répond pas en **8 s**.
  Dans ce cas : tournée calculée comme aujourd'hui, avec la mention discrète **« Durées estimées sans trafic »**. **Jamais bloquant, jamais payant.**
- Le fournisseur de trafic est défini dans la configuration (`traffic.provider = 'tomtom' | 'none'`), changeable sans toucher au code.

## 4. Architecture

- `src/Services/TomTomClient.php` — appel Calculate Route, lecture des `legs`, `travelTimeInSeconds`, `trafficDelayInSeconds`.
- `src/Services/TrafficQuota.php` — compteur mensuel + seuil 90 %.
- `src/Optimizer/TspSolver.php` — ajout d'une méthode qui renvoie les **k meilleurs ordres** (k = 3).
- API interne : l'action existante de planification renvoie en plus :
  ```json
  {
    "traffic": { "used": true, "provider": "tomtom", "delayS": 720 },
    "stops": [{ "id": "...", "etaAt": "2026-11-28T14:05:00+01:00" }]
  }
  ```
  et `"traffic": { "used": false, "reason": "quota" | "error" | "disabled" }` en cas de bascule.
- Modèle `Tour.plan` (Phase 9) : ajouter `trafficUsed`, `trafficDelayS`, et `etaAt` par arrêt.

## 5. Tests d'acceptation

- Une tournée de 10 arrêts en heure de pointe renvoie `traffic.used = true`, un retard affiché, et une heure d'arrivée par arrêt.
- Les 3 ordres candidats sont bien comparés et le plus rapide avec trafic est retenu (vérifiable dans les logs).
- Relancer le même calcul dans les 5 minutes ne consomme aucune requête TomTom.
- Clé TomTom absente ou invalide → la tournée est calculée avec OSRM et « Durées estimées sans trafic » s'affiche.
- Compteur forcé à 90 % → bascule OSRM sans erreur visible.
- « Recalculer avec le trafic actuel » ne réordonne que les arrêts non livrés et part de la position actuelle.

## 6. Rappel

Pendant la conduite, le trafic en direct et les détours restent gérés par **Waze / Plans / Google Maps** via le bouton « Y aller ». TomTom sert uniquement à choisir le meilleur ordre de passage et à donner des heures d'arrivée réalistes.
