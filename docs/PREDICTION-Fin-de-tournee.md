# Prime Logistics — Prédiction de l'heure de fin de tournée

*Rédigé le 28/11/2026. Complète `claude/TRAFIC-Temps-reel-TomTom.md` et la section « Mode tournée » de `claude/ROADMAP-Phases-8-10.md`. Contraintes inchangées : PHP natif, JS natif, aucune base de données, services gratuits sans carte bancaire.*

**Données métier fournies par Hamdi :**
- **20 minutes d'arrêt en moyenne par point** : livraison en magasin avec mise en rayon.
- **La tournée commence à 5 h du matin** la plupart des jours, mais pas toujours.

---

## 1. Ce que l'utilisateur voit

- À l'accueil, après « Planifier ma tournée » : **« Fin prévue ~11:40 »**, avec une fourchette **« entre 11:25 et 12:05 »** et le détail : conduite · arrêts · trafic.
- En tournée : la fin prévue est **recalculée après chaque action** (Arrivé, Terminé, Échec). Elle s'affiche avec l'écart par rapport à la prévision du départ : **« En avance de 8 min »** (vert) ou **« En retard de 12 min »** (rouge).
- Chaque arrêt à venir affiche son heure d'arrivée prévue **« ~HH:MM »**.
- Dans l'historique : « Prévu 11:40 · Réel 11:52 ».

## 2. Heure de départ

- Réglage **« Heure de départ habituelle »** : **05:00** par défaut, modifiable dans Réglages.
- Le champ « Départ » de l'accueil est **pré-rempli automatiquement** :
  - planification **avant** l'heure habituelle du jour (ex. à 4 h 30) → **aujourd'hui à 05:00** ;
  - planification **le soir ou l'après-midi** (après 12 h) → **demain à 05:00** ;
  - planification **le matin, après l'heure habituelle** (départ en retard) → **maintenant**, arrondi aux 5 min suivantes.
- L'utilisateur peut toujours modifier l'heure : c'est le « pas toujours ».
- Au clic sur « Démarrer la tournée », la prédiction repart de l'**heure réelle de départ**.

## 3. Calcul

### 3.1 Temps de conduite qui dépend de l'heure
Une tournée qui part à 5 h roule d'abord sur des routes vides, puis arrive en pleine **heure de pointe (7 h – 9 h 30)**. Avec 20 minutes par arrêt, chaque trajet part à une heure très différente. Un calcul unique au départ serait donc faux.

**Calcul étape par étape :**

```
t = heure de départ
pour chaque étape i (dépôt → arrêt 1 → … → dépôt) :
    trajet_i  = TomTom Calculate Route (point i-1 → point i, departAt = t, traffic=true)
    arrivée_i = t + trajet_i
    t         = arrivée_i + durée_arrêt_i      (sauf retour au dépôt)
fin prévue = arrivée au dépôt
```

- Avec un `departAt` dans le futur (ex. demain 5 h), TomTom utilise ses **données de trafic historiques** pour ce jour et cette heure. Avec `departAt` = maintenant, il utilise le **trafic en direct**.
- **Secours OSRM** (pas de trafic) : trajet OSRM × **coefficient de densité selon l'heure**, défini dans la configuration :

| Tranche | Coefficient |
|---|---|
| 00:00 – 06:30 | 1,00 |
| 06:30 – 07:00 | 1,15 |
| 07:00 – 09:30 | 1,45 |
| 09:30 – 16:00 | 1,20 |
| 16:00 – 19:30 | 1,45 |
| 19:30 – 24:00 | 1,05 |

  Ces valeurs sont un point de départ. Elles sont **remplacées par les coefficients appris** dès que l'historique est suffisant (§4). Affichage : « Estimation sans trafic en direct ».

### 3.2 Durée d'arrêt (par ordre de priorité)
1. **Durée apprise pour ce lieu** : médiane des durées réelles (`serviceS`) de ce lieu du carnet, dès **3 passages**. Chaque magasin a son propre rythme.
2. **Durée moyenne apprise du livreur** : médiane des 30 derniers arrêts, dès **10 arrêts**.
3. **Valeur par défaut : 20 min** (réglage « Durée moyenne d'un arrêt », modifiable).

En tournée, les arrêts déjà terminés utilisent leur durée réelle. Un arrêt « Arrivé » en cours utilise sa durée prévue moins le temps déjà passé (minimum 2 min).

### 3.3 Choix de l'ordre de passage
- L'ordre est choisi sur l'**heure de fin prévue**, pas seulement sur la distance. Par exemple, il vaut mieux passer les arrêts du centre-ville avant 7 h.
- OSRM + TSP proposent les 3 meilleurs ordres. Chacun est évalué avec le calcul étape par étape (§3.1) et **le plus tôt fini est retenu**.
- Pour économiser le quota : avec **plus de 20 arrêts**, ou si le quota TomTom dépasse **70 %**, on évalue les 3 ordres avec OSRM × coefficients, puis on applique TomTom étape par étape **seulement à l'ordre retenu**.

### 3.4 Quota TomTom
- Tournée de 15 arrêts : 16 trajets × 3 ordres = **48 requêtes** à la planification. Chaque recalcul en route coûte ensuite le nombre d'étapes restantes.
- Avec 1 tournée par jour, cela fait environ **1 500 à 2 000 requêtes par mois**.
- **Cache** : clé = trajet (coordonnées arrondies) + tranche de 15 min de `departAt` + jour de la semaine. Durée : 5 min pour le trafic en direct, 24 h pour un départ futur.
- Le compteur et la bascule à 90 % restent inchangés (document trafic).

### 3.5 Recalcul en tournée
- Après chaque action : les étapes restantes sont recalculées depuis l'**heure réelle**, en local, **sans requête réseau**. On réutilise les trajets déjà calculés, corrigés par le coefficient de la tranche horaire.
- Les nouvelles requêtes TomTom sont réservées au bouton « Recalculer avec le trafic actuel ».

## 4. Apprentissage à partir de l'historique (local, sur le téléphone)

Après chaque tournée terminée :
- **Durées d'arrêt** : `serviceS` enregistré sur le lieu du carnet (`serviceSamples`, 10 dernières valeurs) et dans une liste globale (30 dernières valeurs).
- **Correction de la conduite** : pour chaque trajet, rapport *temps réel / temps prévu*. Temps réel = arrivée à l'arrêt − fin de l'arrêt précédent, en ignorant les valeurs aberrantes (< 0,5 ou > 3). Le rapport est rangé par **tranche horaire** et par **jour ouvré / week-end**. On garde la médiane des 20 derniers.
- La prédiction applique ce **facteur de correction** aux temps TomTom/OSRM de la tranche concernée. Exemple : le livreur met réellement 10 % de plus que TomTom entre 7 h et 9 h (stationnement, déchargement du camion).
- **Fourchette** :
  - avant 5 tournées : ± 10 % de la durée restante ;
  - à partir de 5 tournées : 20e – 80e percentile des écarts réels / prévus.
- Tout reste sur le téléphone, dans IndexedDB : aucun envoi au serveur. Les données sont incluses dans l'export/import JSON.

## 5. Données ajoutées au modèle

```js
Tour.prediction = {
  departAtPlanned,                // ISO
  endAtPredicted,                 // ISO (prévision au moment du départ, figée)
  endAtRange: [min, max],
  drivingS, serviceS, trafficDelayS,
  source: 'tomtom' | 'osrm-coef',
  model: { serviceSource: 'place' | 'driver' | 'default', learnedTours: 7 }
}
stop.etaAt, stop.serviceSPredicted
Place.serviceSamples = [secondes…]          // 10 max
settings.defaultDepartTime = '05:00'
settings.defaultServiceS   = 1200
learning = { serviceSamples: [...], legFactors: { 'weekday-07:00': [...], ... } }
```

## 6. Architecture

- Serveur : `src/Services/Prediction/LegTimer.php` (temps d'un trajet à une heure donnée : TomTom puis OSRM × coefficient), action `predict` (liste ordonnée de points + `departAt` + durées d'arrêt → ETA par arrêt, fin prévue, détail). Les coefficients horaires par défaut sont dans `config/config.php`.
- Front : `core/prediction.js` (recalcul local en tournée, facteurs appris, fourchette), `core/learning.js` (mise à jour après chaque tournée terminée).
- Le serveur ne reçoit que des coordonnées, des heures et des durées. Les facteurs appris lui sont envoyés avec la demande, puisqu'il n'a pas de base de données.

## 7. Tests d'acceptation

- Planifier à 21 h → Départ pré-rempli « demain 05:00 ». Planifier à 4 h 40 → « 05:00 ». Planifier à 6 h 10 → « maintenant ».
- 10 arrêts, départ 05:00, sans historique : fin prévue = conduite étape par étape + 10 × 20 min. Les étapes après 7 h ont un temps de trajet supérieur à celles de 5 h.
- TomTom coupé → prédiction via OSRM × coefficients, mention « Estimation sans trafic en direct ».
- Après un « Terminé » plus long que prévu, la fin prévue recule d'autant et « En retard de X min » s'affiche, sans requête réseau.
- Un magasin livré 3 fois en 35 min → sa durée prévue passe à ~35 min. Les autres restent à 20 min.
- Après 5 tournées, la fourchette se resserre ou s'élargit selon la régularité réelle.
- Historique : « Prévu … · Réel … » affiché pour chaque tournée.
