# Guide d’utilisation — Prime Logistics

> Application web progressive (PWA) de planification, d’affectation et de suivi de tournées de livraison en temps réel.

---

## Table des matières

1. [Présentation générale et rôles](#1-présentation-générale-et-rôles)
2. [Installation de l’application (PWA)](#2-installation-de-lapplication-pwa)
3. [Connexion et sécurité du compte](#3-connexion-et-sécurité-du-compte)
4. [Espace Bureau (Administrateur & Dispatcher)](#4-espace-bureau-administrateur--dispatcher)
   - [4.1 Prise en main de l’interface Bureau](#41-prise-en-main-de-linterface-bureau)
   - [4.2 Tournées et tournées types](#42-tournées-et-tournées-types)
   - [4.3 Planning de la semaine et affectations](#43-planning-de-la-semaine-et-affectations)
   - [4.4 Suivi en direct](#44-suivi-en-direct)
   - [4.5 Carnet de points et import Excel/CSV](#45-carnet-de-points-et-import-excelcsv)
   - [4.6 Catalogue produits](#46-catalogue-produits)
   - [4.7 Répartition automatique des tournées](#47-répartition-automatique-des-tournées)
   - [4.8 Historique des tournées](#48-historique-des-tournées)
   - [4.9 Gestion de l’équipe](#49-gestion-de-léquipe)
   - [4.10 Statistiques](#410-statistiques)
   - [4.11 Réglages de l’entreprise et paramètres de livraison](#411-réglages-de-lentreprise-et-paramètres-de-livraison)
5. [Espace Chauffeur (Mobile)](#5-espace-chauffeur-mobile)
   - [5.1 Accueil « Aujourd’hui »](#51-accueil-aujourdhui)
   - [5.2 Préparer sa tournée et vérifier la prédiction](#52-préparer-sa-tournée-et-vérifier-la-prédiction)
   - [5.3 Conduire la tournée en cours](#53-conduire-la-tournée-en-cours)
   - [5.4 Feuille de livraison, preuves et échecs](#54-feuille-de-livraison-preuves-et-échecs)
   - [5.5 Mode hors ligne et synchronisation](#55-mode-hors-ligne-et-synchronisation)
   - [5.6 Historique chauffeur](#56-historique-chauffeur)
   - [5.7 Réglages chauffeur, retour domicile et confidentialité (RGPD)](#57-réglages-chauffeur-retour-domicile-et-confidentialité-rgpd)
6. [Questions fréquentes et dépannage](#6-questions-fréquentes-et-dépannage)

---

## 1. Présentation générale et rôles

Prime Logistics propose deux interfaces adaptées à chaque métier :

| Rôle | Interface | Usages principaux |
| --- | --- | --- |
| **Administrateur** | **Bureau** (ordinateur, tablette ou mobile) | Configuration de l’entreprise (dépôt, durées par défaut, activité, protocoles de livraison), gestion des comptes de l’équipe, plus toutes les fonctions de planification et de suivi. |
| **Dispatcher** | **Bureau** | Création et modification des points et tournées types, import Excel/CSV, répartition automatique, planning hebdomadaire, suivi **En direct**, consultation de l’historique et des statistiques. |
| **Chauffeur** | **Mobile** | Consultation des tournées du jour, optimisation et réorganisation éventuelle, navigation GPS, validation des arrêts (avec preuves photo, relevé de température, bon de livraison et signature si activés), historique personnel et réglages (domicile, RGPD). |

> **Astuce :** L’administrateur et le dispatcher disposent également du raccourci **Voir en tant que** dans le Dock du bureau pour prévisualiser l’application côté chauffeur ou préparer une tournée comme sur le terrain.

---

## 2. Installation de l’application (PWA)

Prime Logistics fonctionne directement dans le navigateur et peut être installée comme une application native pour rester accessible en un clic et fonctionner hors ligne :

- **iPhone / iPad (Safari)** : ouvrez l’URL de Prime Logistics dans Safari, touchez le bouton **Partager** (icône carrée avec flèche vers le haut), puis choisissez **Sur l’écran d’accueil**.
- **Android (Chrome)** : touchez la bannière **Installer l’application** proposée en haut de l’écran ou ouvrez le menu `⋮` puis **Installer l’application**.
- **Ordinateur (Chrome / Edge)** : cliquez sur l’icône d’installation dans la barre d’adresse, ou utilisez le menu **Installer** proposé dans l’application.

---

## 3. Connexion et sécurité du compte

À l’ouverture, saisissez votre adresse e-mail professionnelle et votre mot de passe.

![Écran de connexion de Prime Logistics](captures/guide/01-connexion.png)

- **Première connexion (compte invité)** : un compte créé par l’administrateur reçoit un mot de passe temporaire (affiché une seule fois à l’administrateur lors de la création). À votre première connexion, vous êtes automatiquement invité à choisir votre mot de passe personnel.
- **Expiration de session** : par sécurité, si votre session expire, l’écran de connexion réapparaît sans perdre vos actions en attente sur le téléphone (elles seront synchronisées dès la reconnexion).
- **Mot de passe oublié** : demandez à votre administrateur de réinitialiser votre mot de passe depuis l’écran **Équipe** ; un nouveau mot de passe temporaire vous sera communiqué.

---

## 4. Espace Bureau (Administrateur & Dispatcher)

### 4.1 Prise en main de l’interface Bureau

L’interface Bureau s’organise au-dessus d’une carte interactive plein écran :

- **Barre de menus (en haut sur ordinateur)** : affiche les menus d’actions et d’affichage (carte, trafic, réinitialisation des fenêtres), des indicateurs temps réel (météo, trafic, avancement du jour, alertes), la date/heure et les raccourcis clavier.
- **Île de notifications** : centralise les alertes opérationnelles (conflits de planning, retards chauffeurs, confirmations d’actions) sans masquer votre fenêtre de travail.
- **Dock flottant (en bas)** : permet de basculer instantanément entre les modules :
  - **Points** · **Tournées** · **Planning** · **Répartir** · **En direct** · **Produits** *(visible dès qu’une activité de livraison est activée)* · **Historique** · **Équipe** · **Statistiques** · **Importer** · **Réglages** · **Voir en tant que**.
- Des pastilles numérotées sur les icônes du Dock signalent en un coup d’œil le nombre de points, le nombre de tournées types et les anomalies de planning à traiter.

---

### 4.2 Tournées et tournées types

L’écran **Tournées** sert d’accueil par défaut au bureau : la carte affiche simultanément les tracés colorés de vos tournées types autour du dépôt.

![Accueil Bureau : Tournées types et tracés sur la carte](captures/guide/02-bureau-tournees.png)

Actions principales :
- **Rechercher** une tournée ou un client dans la barre de recherche.
- **Créer une tournée type** (`+`) pour regrouper un secteur ou une boucle récurrente.
- **Sélectionner** plusieurs tournées (bouton **Sélectionner** → coches individuelles ou **Tout sélectionner**) pour effectuer une **suppression groupée**.
- Accéder directement à **Tous les points** ou à **Importer une liste** (Excel, CSV) depuis le bas du panneau.

En cliquant sur une tournée type, vous ouvrez sa **fiche détaillée** :

![Détail d’une tournée type et ordre de passage](captures/guide/03-bureau-tournee-detail.png)

Vous pouvez y :
- consulter l’ordre des arrêts, les créneaux horaires, les types de points (Magasin / Boutique) et la durée estimée à partir de l’historique ;
- **ajouter**, **réorganiser** ou **mettre un point en pause** (*pas cette semaine*) ;
- **renommer**, **exporter en fiche PDF** ou **supprimer** la tournée.

---

### 4.3 Planning de la semaine et affectations

L’écran **Planning** présente la semaine sur 7 jours avec repérage visuel des tournées affectées, des tournées non affectées et des conflits (par exemple un même chauffeur affecté deux fois au même créneau).

![Planning de la semaine sur 7 jours](captures/guide/04-bureau-planning.png)

Fonctions clés :
- **Changer de jour** via le ruban de la semaine ; les journées avec anomalie sont signalées par un indicateur rouge.
- **Copier la semaine précédente** pour reconduire rapidement les affectations habituelles.
- **Menu d’actions** sur chaque ligne pour modifier le chauffeur, l’heure de départ prévue, rouvrir une tournée terminée ou retirer l’affectation.
- **Jours passés en lecture seule** pour préserver l’historique réel.

En cliquant sur **Affecter** (sur une tournée libre ou existante), la feuille d’affectation s’ouvre :

![Feuille d’affectation d’une tournée à un chauffeur](captures/guide/05-bureau-affecter.png)

Choisissez la tournée type, le chauffeur et l’heure de départ prévue : Prime Logistics vérifie automatiquement la disponibilité et signale tout chevauchement horaire avant l’enregistrement.

---

### 4.4 Suivi en direct

L’écran **En direct** suit en temps réel les tournées actuellement démarrées sur le terrain (les tournées terminées basculent automatiquement dans l’Historique).

![Suivi en direct des tournées en cours](captures/guide/06-bureau-en-direct.png)

Pour chaque chauffeur actif, une carte résume :
- le nom de la tournée et du chauffeur ;
- le statut horaire (**À l’heure**, **En avance**, ou **Retard** en minutes) et les éventuelles pauses ou échecs ;
- la barre de progression des arrêts livrés et la dernière position GPS connue sur la carte.

En cliquant sur une carte, le **détail en direct** affiche arrêt par arrêt les heures prévues et réelles, les trajets effectués et restants, ainsi que le détail des incidents :

![Détail en direct d’une tournée active](captures/guide/07-bureau-en-direct-detail.png)

---

### 4.5 Carnet de points et import Excel/CSV

L’écran **Points** rassemble tous les clients et adresses enregistrés de l’entreprise.

![Carnet de points de livraison](captures/guide/08-bureau-points.png)

- Filtrez par recherche, type (**Magasin** ou **Boutique**) ou enseigne.
- Ouvrez un point pour modifier son adresse géocodée, son créneau horaire (ex. *Avant 10h*), son contact (téléphone, e-mail) ou ses instructions d’accès.
- **Importer une liste (Excel / CSV)** depuis le Dock (**Importer**) ou depuis l’écran **Tournées** : l’assistant détecte les adresses reconnues et vous permet de corriger les lignes ambiguës avant d’enregistrer les points et de créer les tournées associées.

---

### 4.6 Catalogue produits

Lorsque votre entreprise active une activité de livraison détaillée (par exemple *Produits frais en magasin* dans **Réglages → Type d’activité**), l’icône **Produits** apparaît dans le Dock.

![Catalogue produits et import](captures/guide/09-bureau-produits.png)

Vous pouvez y :
- ajouter des références manuellement (nom, code-barres EAN, unité) ou en scannant le code-barres avec la caméra ;
- télécharger le modèle CSV, puis **importer votre catalogue** en masse depuis un fichier Excel/CSV ;
- rechercher, modifier ou désactiver des produits obsolètes. Ce catalogue est synchronisé sur les téléphones des chauffeurs pour le scan des retraits ou des bons de livraison.

---

### 4.7 Répartition automatique des tournées

L’écran **Répartir** permet de découper automatiquement un ensemble de points en plusieurs tournées équilibrées autour du dépôt (par nombre de chauffeurs/véhicules ou par capacité), avant de les enregistrer ou de les affecter.

![Répartition automatique des points en tournées](captures/guide/10-bureau-repartition.png)

Visualisez immédiatement chaque boucle colorée sur la carte ainsi que la charge et la durée estimée de chaque groupe, puis ajustez ou créez les tournées types correspondantes.

---

### 4.8 Historique des tournées

L’écran **Historique** regroupe toutes les tournées passées et terminées.

![Historique des tournées côté bureau](captures/guide/11-bureau-historique.png)

- **Filtrer** par période (`7 jours`, `30 jours`, ou plage personnalisée *Du / Au*), par chauffeur, par tournée type, par statut ou par recherche sur le nom d’un point.
- **Consulter le détail** d’une tournée passée (horaires réels, arrêts effectués ou en échec, preuves enregistrées).
- **Exporter** l’historique filtré (synthèse une ligne par tournée ou détail complet par arrêt).
- **Supprimer** une ou plusieurs tournées via le mode sélection (avec confirmation).

---

### 4.9 Gestion de l’équipe

L’écran **Équipe** (Administrateur) permet de gérer tous les utilisateurs de l’entreprise, filtrables par **Tous**, **Chauffeurs** ou **Bureau**.

![Gestion de l’équipe](captures/guide/12-bureau-equipe.png)

- **Créer un compte** (nom, e-mail, téléphone, rôle *Chauffeur*, *Dispatcher* ou *Administrateur*) : un mot de passe temporaire s’affiche **une seule fois** à l’écran pour être transmis au collaborateur.
- **Modifier** la fiche d’un utilisateur, consulter son activité récente et son heure de dernière connexion.
- **Réinitialiser le mot de passe** en cas d’oubli ou **désactiver un compte** sans effacer l’historique de ses tournées passées.

---

### 4.10 Statistiques

L’écran **Statistiques** synthétise les indicateurs d’activité de l’entreprise : volume de tournées et d’arrêts livrés, taux de réussite / d’échec, respect des créneaux horaires, distances parcourues et temps moyens sur place.

![Tableau de bord Statistiques](captures/guide/13-bureau-statistiques.png)

---

### 4.11 Réglages de l’entreprise et paramètres de livraison

L’écran **Réglages** regroupe la configuration globale et les outils de maintenance du compte.

![Réglages de l’entreprise](captures/guide/14-bureau-reglages.png)

- **Dépôt** : adresse géocodée servant de point de départ (et de retour par défaut) pour tous les calculs d’itinéraires.
- **Durées par défaut** : temps d’arrêt standard en **Magasin** (ex. `20 min`) et en **Boutique** (ex. `5 min`), heure de départ habituelle et option de retour au dépôt.
- **Livraison (Administrateur)** :
  - **Type d’activité** : activez par exemple *Produits frais en magasin* pour débloquer les protocoles de livraison guidés et le catalogue **Produits**.
  - **Paramètres de livraison** : personnalisez les étapes obligatoires au chargement, en magasin et en boutique (photos thermomètre/vitrine, reprise périmés, contrôle du bon de livraison, motifs d’écart et signature client).
- **Données & compte** : synchronisation, export de l’historique CSV/Excel, page **Données et géolocalisation (RGPD)**, à propos et déconnexion.

---

## 5. Espace Chauffeur (Mobile)

Sur smartphone, Prime Logistics adopte une ergonomie épurée avec une carte plein écran, un panneau coulissant en bas et un Dock de navigation rapide (**Tournée**, **Calendrier**, **Historique**, **Envois**, **Réglages**).

### 5.1 Accueil « Aujourd’hui »

Dès la connexion, la section **AUJOURD’HUI** affiche les tournées qui vous sont affectées pour la journée (et, le cas échéant, l’aperçu de demain).

![Accueil chauffeur : tournées affectées du jour](captures/guide/15-chauffeur-accueil.png)

- Touchez **Préparer** sur une tournée prévue pour lancer le calcul de l’itinéraire optimisé.
- Si une tournée est déjà en cours, le bouton **Reprendre** vous ramène directement à l’arrêt suivant.
- Vous pouvez aussi rechercher et ajouter ponctuellement une adresse (**Rechercher une adresse**) pour construire ou compléter une tournée du jour.

---

### 5.2 Préparer sa tournée et vérifier la prédiction

Après avoir touché **Préparer**, Prime Logistics calcule le meilleur ordre de passage en tenant compte du dépôt, des créneaux horaires, des temps sur place et du trafic.

![Tournée optimisée prête avant démarrage](captures/guide/16-chauffeur-tournee-prete.png)

Avant de partir, vous visualisez :
- la **distance totale**, le nombre d’arrêts et la **fourchette de fin prévue** (avec l’impact éventuel du trafic en direct) ;
- l’ordre détaillé des arrêts depuis le départ du dépôt ;
- la possibilité de **Réorganiser** manuellement l’ordre, d’**Ajouter** un point ou de modifier l’heure de départ ;
- le bouton principal **Démarrer la tournée** pour lancer le suivi en direct.

---

### 5.3 Conduire la tournée en cours

Une fois la tournée démarrée, l’écran **Tournée en cours** met en avant le **prochain arrêt** et sa barre d’actions rapides :

![Tournée en cours côté chauffeur](captures/guide/17-chauffeur-en-cours.png)

Les 4 actions principales sur une ligne :
1. **Y aller** : ouvre votre GPS préféré (Plans, Google Maps, Waze) directement sur les coordonnées de l’arrêt.
2. **Arrivé** : horodate votre arrivée sur place (et vous avertit en douceur si votre position GPS est à plus de 300 m de l’adresse).
3. **Terminé** : valide la livraison et passe automatiquement à l’arrêt suivant *(si un protocole de livraison est actif, cette validation s’effectue à la fin de la feuille de livraison)*.
4. **Échec** : ouvre l’écran de signalement pour choisir un motif (*Absent*, *Adresse introuvable*, *Accès impossible*, *Refusé*, *Autre*) et ajouter une note facultative.

En haut du panneau, vous pouvez également mettre la tournée en **Pause** (ex. *Déjeuner*) puis la reprendre sans fausser vos temps de trajet. Lorsque le dernier arrêt est traité, la tournée est clôturée automatiquement.

---

### 5.4 Feuille de livraison, preuves et échecs

Si l’entreprise a activé un protocole de livraison (ex. *Produits frais en magasin*), toucher **Arrivé** ouvre la **feuille de livraison** étape par étape :

![Feuille de livraison chauffeur avec étapes et preuves](captures/guide/18-chauffeur-livraison.png)

Selon le type de point (*Magasin* ou *Boutique*) et les paramètres configurés par l’administrateur :
- **Étape A — Température / Arrivée** : prise de photo du thermomètre et saisie éventuelle de la température.
- **Étape B — Reprise des périmés** *(magasins)* : photos puis scan ou recherche des produits retirés et quantités.
- **Étape C — Vitrine / Dépose & Bon de livraison** : photo de la livraison, vérification ou correction des quantités avec motif d’écart.
- **Étape D — Clôture & Signature** : relecture du résumé, saisie du nom du responsable et **signature directe au doigt sur l’écran**. Une fois signée, la livraison est verrouillée et transmise au bureau.

---

### 5.5 Mode hors ligne et synchronisation

En zone sans réseau (parking souterrain, zone blanche) :
- Une capsule **Hors ligne** apparaît discrètement en haut de l’écran.
- Vous pouvez continuer à consulter votre tournée, valider vos arrivées, vos livraisons, vos photos et vos signatures : tout est enregistré localement dans une file d’attente sécurisée.
- Dès que la connexion revient, l’application synchronise automatiquement toutes les actions dans l’ordre chronologique. L’onglet **Envois** du Dock chauffeur permet de suivre l’état des éléments en attente d’envoi.

---

### 5.6 Historique chauffeur

L’onglet **Historique** du Dock chauffeur liste vos tournées terminées avec date, nombre d’arrêts livrés, échecs éventuels et durée réelle. Touchez une ligne pour rouvrir son récapitulatif complet en lecture seule.

![Historique des tournées côté chauffeur](captures/guide/19-chauffeur-historique.png)

---

### 5.7 Réglages chauffeur, retour domicile et confidentialité (RGPD)

L’onglet **Réglages** du Dock regroupe vos préférences personnelles et vos droits sur les données :

![Réglages chauffeur et confidentialité](captures/guide/20-chauffeur-reglages.png)

- **Mon domicile (retour maison)** : renseignez votre adresse personnelle (enregistrée sur votre compte, jamais partagée publiquement dans les statistiques collectives) afin que le calcul d’itinéraire et la prédiction de fin de journée tiennent compte de votre trajet retour lorsque l’option retour au dépôt n’est pas imposée.
- **Application GPS par défaut** : choisissez votre navigateur habituel pour éviter la question à chaque arrêt.
- **Notifications push** : activez les alertes en cas de modification de votre planning pour le lendemain.
- **Synchronisation & cache** : vérifiez l’heure de la dernière synchronisation serveur ou forcez un envoi.
- **Données et géolocalisation (RGPD)** : détail transparent des données collectées (position partagée uniquement pendant une tournée active), durée de conservation et contact responsable.
- **Déconnexion** : envoie automatiquement toute action encore en file d’attente avant de fermer la session.

---

## 6. Questions fréquentes et dépannage

- **Je ne vois pas ma tournée du jour dans « Aujourd’hui »**
  - Vérifiez que vous êtes bien connecté au réseau (tirez ou touchez **Actualiser**).
  - Demandez à votre dispatcher de vérifier dans **Planning** que la tournée vous est bien affectée à la date du jour.
- **La géolocalisation ne fonctionne pas ou indique une position figée**
  - Autorisez l’accès à la localisation pour Prime Logistics dans les réglages de votre navigateur (Safari sur iOS : *Réglages → Confidentialité → Service de localisation → Sites Safari*).
- **Une nouvelle version vient d’être déployée mais l’affichage semble ancien**
  - Ouvrez **Réglages → À propos** : la mise à jour du cache hors ligne s’y déclenche automatiquement. Vous pouvez aussi fermer puis rouvrir complètement l’application installée.
- **Je perds le réseau en cours de tournée**
  - Ne vous déconnectez pas et ne videz pas le cache du navigateur : continuez normalement votre tournée, toutes vos validations et preuves seront automatiquement envoyées dès le retour du signal.
