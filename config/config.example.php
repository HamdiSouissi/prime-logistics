<?php
declare(strict_types=1);

/**
 * Modèle de configuration, sans secret.
 * Copier vers config/config.php puis renseigner les clés côté serveur uniquement.
 *
 * PRODUCTION :
 *  - 'env' => 'prod' et display_errors = Off dans le php.ini (les erreurs vont dans storage/logs/).
 *  - 'allowed_origins' => ['https://votre-domaine.example'] (origine exacte, sans slash final).
 *  - 'allow_test_tunnels' => false et 'public_url' => 'https://votre-domaine.example' (QR code).
 *  - Restreindre la clé CARTO au domaine dans l'espace CARTO ; laisser vide pour le fond OSM.
 *  - Renseigner un User-Agent Nominatim avec une adresse de contact réelle et surveillance.
 */
return [
    'app' => [
        'env'             => 'dev',            // 'prod' en production
        // En dev, le téléphone utilise l'IP Wi-Fi de la machine ; adapter si le réseau change.
        // En production, une seule origine HTTPS, exacte.
        'allowed_origins' => [
            'http://prime-logistics.test',
            'http://localhost:8000',
            'http://127.0.0.1:8000',
            'http://0.0.0.0:8000',
            'http://192.168.0.33:8000',
        ],
        // Dev uniquement : accepte l'URL HTTPS temporaire affichée par cloudflared.
        // Audit SEC-14 : désactivé par défaut ; à mettre à true seulement en recette sur tunnel.
        'allow_test_tunnels' => false,
        // Audit SEC-10 : CF-Connecting-IP n'est lu que derrière un proxy local de confiance
        // (tunnel cloudflared sur la machine). null = vrai en dev, faux en prod.
        'trust_cf_header' => null,
        // Audit SEC-03 : X-Forwarded-Proto / CF-Visitor (HTTPS) et X-Forwarded-For (dernière IP, proxy)
        // pris en compte même si le reverse proxy n'est pas sur la machine (IONOS / Cloudflare).
        'trust_proxy_headers' => false,
        // Audit QUA-05 : le plafond d'arrêts est optimizer.max_stops (ancienne clé app.max_stops retirée).
        // URL publique utilisée par le QR code ; vide en dev, on prend l'origine courante.
        // Production : l'URL HTTPS installable, sans slash final.
        'public_url'      => '',
        'timezone'        => 'Europe/Paris',
    ],
    'nominatim' => [
        'base_url'   => 'https://nominatim.openstreetmap.org',
        // Remplacer par une adresse de contact réelle : condition d'utilisation de Nominatim.
        'user_agent' => 'PrimeLogistics/0.1 (contact@exemple.com)',
        'language'   => 'fr',                  // accept-language
        'countrycodes' => 'fr,it',             // liste blanche de pays
        'limit'      => 3,                     // jamais d'autocomplétion : recherche explicite
        'cache_ttl'  => 2592000,               // 30 jours
        // La règle d'une requête par seconde s'applique à l'application entière, pas par utilisateur.
        'global_min_interval_s' => 1.0,
        'timeout'    => 10,
    ],
    'photon' => [
        // Service gratuit de suggestion pendant la frappe : jamais de géocodage final ici.
        'base_url'   => 'https://photon.komoot.io',
        'user_agent' => 'PrimeLogistics/0.1 (contact@exemple.com)',
        'language'   => 'fr',
        'limit'      => 5,                     // maximum imposé aussi côté serveur
        'cache_ttl'  => 86400,                 // 24 h : requêtes partielles, cache volontairement court
        'global_min_interval_s' => 0.2,        // verrou distinct de Nominatim et OSRM
        'timeout'    => 10,
    ],
    'osrm' => [
        'base_urls' => [
            'https://routing.openstreetmap.de/routed-car',
            'https://router.project-osrm.org',
        ],
        'base_url' => 'https://router.project-osrm.org',
        'profile'  => 'driving',
        'timeout'  => 8,
        'matrix_cache_ttl' => 604800,
        // Le serveur de démonstration demande aussi de ne pas dépasser une requête par seconde.
        'global_min_interval_s' => 1.0,
    ],
    'traffic' => [
        // 'tomtom' utilise la clé ci-dessous ; 'none' désactive tout appel payant.
        'provider'      => 'none',
        // Clé API TomTom : côté serveur uniquement, jamais dans le dépôt ni les réponses.
        'tomtom_key'        => '',
        'monthly_quota'     => 18000,      // limite mensuelle lue sur le tableau de bord TomTom
        'tiles_daily_limit' => 6000,       // plafond journalier des tuiles Traffic Flow (hors cache)
    ],
    'prediction' => [
        // Repli sans trafic en direct : multiplicateur appliqué aux durées OSRM.
        'hour_coefficients' => [
            '00:00' => 1.00, '06:30' => 1.15, '07:00' => 1.45,
            '09:30' => 1.20, '16:00' => 1.45, '19:30' => 1.05,
        ],
        'depart_at'       => '05:00',      // heure de départ habituelle proposée à l'accueil
        'service_s'       => 1200,         // 20 minutes d'arrêt par défaut
        'cache_ttl_live'  => 300,          // 5 min pour un départ immédiat
        'cache_ttl_future'=> 86400,        // 24 h pour un départ futur
    ],
    'optimizer' => [
        'exact_max'     => 14,             // Held-Karp jusqu'à ce nombre d'arrêts, puis heuristique
        'max_stops'     => 50,             // garde-fou contre les charges abusives
        'two_opt_passes' => 12,            // passes maximales de l'alternance 2-opt / Or-opt
        'multi_starts'  => 10,             // départs plus proche voisin : dépôt + arrêts répartis
        'min_gain_s'    => 300,            // gain TomTom minimum (5 min) pour changer l'ordre de référence
        'distance_weight_s_per_km' => 30,
        'visual_tolerance_ratio'   => 0.015,
        'visual_tolerance_s'       => 60,
        'alt_max_cost_ratio'       => 1.03,
        'alt_min_gain_ratio'       => 0.03,
        'time_budget_ms'           => 1500,
    ],
    'push' => [
        'enabled'     => false,
        'vapid_public'  => '',             // base64url, 65 octets
        'vapid_private' => '',             // PEM, jamais dans le dépôt
        'subject'     => 'mailto:contact@primevisionsolutions.fr',
        'ttl_s'       => 86400,
        'timeout_s'   => 5,
    ],
    'map' => [
        'tiles_url'    => 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
        'attribution'  => '© OpenStreetMap contributors © CARTO',
        // Depuis le 25/09/2026, les tuiles raster CARTO exigent une clé gratuite.
        // Si elle est vide, le front utilise automatiquement fallback_url.
        'api_key'      => '',
        'fallback_url' => 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    ],
    'ign' => [
        // Géoplateforme : index address + poi. Aucune clé n'est nécessaire pour le quota V0.
        'base_url'  => 'https://data.geopf.fr/geocodage/search',
        'index'     => 'address,poi',
        'api_key'   => '',
        'timeout'   => 10,
    ],
    'search' => [
        'user_agent'            => 'PrimeLogistics/0.1 (address search)',
        'limit'                 => 5,
        'cache_ttl'             => 86400,
        'global_min_interval_s' => 0.2,
    ],
    'ai' => [
        'enabled'   => true,
        'providers' => ['groq', 'gemini'],     // ordre d'essai
        'timeout'   => 15,
        'temperature'      => 0.1,             // sortie déterministe (0 à 0,2)
        'max_tokens'       => 800,             // borne des réponses
        'reasoning_effort' => 'low',           // latence et quota réduits si le modèle le supporte
        'groq'   => ['api_key' => '', 'model' => 'openai/gpt-oss-120b'],
        // gemini-2.5-flash est déprécié pour les nouveaux projets depuis le 01/12/2026.
        'gemini' => ['api_key' => '', 'model' => 'gemini-3.5-flash-lite'],
    ],
    'meteo' => [
        // Clé OpenWeatherMap (offre gratuite). Vide = météo masquée dans la barre.
        // Hamdi vérifie les conditions d'usage commercial avant de la renseigner.
        'openweathermap_key' => '',
        'cache_ttl_s'        => 1800,
    ],
    'rate_limit' => [
        // Clé : id utilisateur pour toute requête authentifiée, IP pour les actions publiques (auth.login…).
        // Plafonds par défaut pour les actions internes sans règle dédiée :
        'default_read'    => 240,              // lectures internes authentifiées (planning.week, tourtypes.list, users.list…)
        'default_write'   => 60,               // écritures internes authentifiées (planning.assign, tourtypes.save…)
        // Limites strictes sur les actions publiques, coûteuses (IA, géocodage, routage) ou exposées :
        'auth'            => [
            'login'       => 20,               // par IP
            'logout'      => 30,
        ],
        'geocode'         => 30,               // requêtes par minute
        'reverse-geocode' => 20,               // géocodage inverse depuis le dépôt
        'autocomplete'    => 30,               // suggestions pendant la frappe (Photon seul)
        'search_addresses'=> 30,               // recherche fusionnée IGN + Photon
        'resolve_address' => 20,               // validation explicite uniquement, jamais pendant la frappe
        'scan_address'    => 10,               // lectures d'étiquette par minute
        'optimize'        => 10,
        'predict'         => 10,               // prévision étape par étape
        'route'           => 20,               // retour domicile, coordonnées seules (route.legs : 60/min par défaut)
        // Suivi en direct (V1.3) : clés lues par segments (rate_limit.tours.position).
        'tours'           => [
            'position'    => 10,               // positions GPS chauffeur
        ],
        'meteo'           => [
            'depot'       => 20,
        ],
        'repartition'     => [
            'disponibles' => 10,
            'calculer'    => 10,
            'evaluer'     => 10,
            'affecter'    => 5,
        ],
        'ai'              => 10,
        'parse-addresses' => 10,
        'summary'         => 10,
    ],
    // Audit PERF-06 : sauvegarde MySQL (scripts/backup-db.php, tâche planifiée).
    'backup' => [
        'keep' => 14,                          // nombre de sauvegardes gardées dans storage/backups/
        // Clé de chiffrement (32 caractères ou plus) ; vide = sauvegarde compressée non chiffrée.
        // À conserver aussi HORS du serveur : sans elle, une sauvegarde chiffrée est perdue.
        'key'  => '',
    ],
    // V1.7 : envoi d'e-mails (SMTP). 'hote' vide : en local les messages sont écrits
    // dans storage/logs/mails/ ; en production l'envoi échoue et l'échec est journalisé.
    'mail' => [
        'hote'               => '',          // ex. smtp.ionos.fr
        'port'               => 587,
        'securite'           => 'starttls',  // 'starttls' (587), 'tls' (465) ou ''
        'utilisateur'        => '',
        'mot_de_passe'       => '',
        'expediteur'         => 'ne-pas-repondre@exemple.com',
        'nom_expediteur'     => 'Prime Logistics',
        'alerte_proprietaire' => '',         // adresse prévenue en cas d'anomalie (paiement, facture)
    ],
    // V1.7 : page /inscription. Ne passer à true qu'une fois les pages légales en ligne.
    'inscription' => [
        'ouverte' => false,
    ],
    // V1.7 : Stripe. Clés de test hors production, clés réelles en production.
    // 'stripe' => [
    //     'cle_secrete'      => '',   // sk_test_… ou sk_live_…
    //     'secret_webhook'   => '',   // whsec_…
    //     'taux_tva_id'      => '',   // donné par scripts/stripe-configurer.php
    //     'autoriser_hors_mode' => false,
    // ],

    // V1.7 : mentions des factures. Capital, RCS et pénalités vides : aucun paiement réel.
    'facturation' => [
        'raison_sociale' => 'PRIME VISION SOLUTIONS',
        'forme'          => 'SASU',
        'adresse'        => '25 rue de Ponthieu, 75008 Paris',
        'siret'          => '13049357000019',
        'tva_intra'      => 'FR71130493570',
        'email'          => 'contact@primevisionsolutions.fr',
        'capital'        => '',
        'rcs_ville'      => 'Paris',
        'penalites_taux' => '',
        'tva_taux'       => 20,
    ],

    'legal' => [
        'cgv'             => 'https://prime-logistics.fr/conditions-de-vente',
        'confidentialite' => 'https://prime-logistics.fr/donnees-personnelles',
        'mentions'        => 'https://prime-logistics.fr/mentions-legales',
        'cgv_version'     => '2026-12-23',     // enregistrée à chaque acceptation
        'contact'         => 'contact@primevisionsolutions.fr',
    ],
    // Lot 7 : journal des lenteurs (storage/logs/lent.log : API > 800 ms, SQL > 300 ms). Activé par défaut.
    'perf' => [
        'journal_lenteurs' => true,        // false pour le couper
    ],
    // Base MySQL. Absent ou sans clé `name` : l'application fonctionne comme la V1.1,
    // sans compte et sans écran de connexion. Valeurs d'exemple : rien de réel.
    'db' => [
        'host' => '127.0.0.1',
        'port' => 3306,
        'name' => 'prime_logistics',
        'user' => 'root',
        'password' => '',
    ],
];
