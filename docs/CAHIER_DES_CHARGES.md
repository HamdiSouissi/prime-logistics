# Cahier des charges — Prime Logistics V0

## 1. Contexte et objectif

Application web **mobile, installable (PWA)** de planification de tournées de livraison. L'utilisateur saisit un dépôt et des adresses, puis obtient l'ordre de passage optimal, le tracé, la distance et la durée. Objectif : réduire le temps de préparation d'une tournée. Aucun compte, aucune donnée serveur persistée.

## 2. Personas

- **Livreur indépendant** : prépare sa tournée sur son téléphone, une seule main, avec une connexion parfois instable.
- **Exploitant de petite flotte** : saisit une liste d'adresses reçue par SMS ou e-mail et vérifie chaque point sur la carte avant de valider.

## 3. Fonctionnalités MVP (V0)

- En tant qu'utilisateur, je veux définir un dépôt afin que la tournée commence et se termine au même point.
- Je veux ajouter 1 à 25 arrêts, un par un ou par collage d'une liste, afin de préparer ma journée.
- Je veux voir les points sur une carte interactive afin de vérifier leur position.
- Je veux lancer le calcul et obtenir l'ordre optimal, le tracé, la distance et la durée, afin de partir avec un itinéraire fiable.
- Je veux que mes données restent sur mon téléphone et que l'application s'installe hors ligne.

**Règles transverses** : durées **sans trafic temps réel** (mention obligatoire) ; l'IA ne décide jamais de l'ordre de passage et reste facultative ; aucune autocomplétion.

## 4. Hors périmètre V0

Plusieurs livreurs, comptes, administration, suivi GPS continu, statistiques, facturation, historique serveur, autocomplétion, trafic temps réel.

## 5. Arborescence (≤ 3 clics depuis l'accueil)

Accueil (carte + dépôt + liste) → Ajouter des adresses → Tournée optimisée.
Les trois écrans sont accessibles depuis le panneau inférieur ou un bouton flottant.

## 6. Modèle de données

Aucune table. État local `localStorage` : `depot {label, lat, lng}`, `stops [{id, label, lat, lng}]`, `tour` (résultat en mémoire). API JSON sans état côté serveur.

## 7. Stack et justification

PHP 8.1+ natif (API sans état), JavaScript natif en modules ES, Leaflet.js seul, CARTO Positron avec repli OSM, Nominatim via serveur, OSRM pour matrices et tracés, TSP en PHP, Groq puis Gemini puis repli local pour l'IA. Aucun framework, Composer ni npm.

## 8. Contraintes

- Sécurité : validation serveur, Origine + en-têtes, rate limit, CSP, logs hors racine web.
- Conditions d'usage : Nominatim 1 req/s global, cache 30 jours, User-Agent, pas d'autocomplétion ; OSRM démo non commercial ≤ 1 req/s ; CARTO clé gratuite obligatoire depuis le 25/09/2026, cache tuiles ≤ 30 jours ; clés API côté serveur uniquement.
- Accessibilité : cibles ≥ 44 px, contrastes ≥ 4,5:1, focus visible, pas d'information portée par la seule couleur.

## 9. Critères d'acceptation

Un parcours complet sur mobile 390 × 844 : dépôt + 5 adresses réelles → carte → planification → tournée affichée → fermeture et réouverture sans perte. Test TSP vert. Aucune trace PHP ni erreur console. PWA installable.
