<?php
declare(strict_types=1);

/**
 * Configuration de test SANS base : seule la clé db est neutralisée.
 * Les valeurs réelles ne sont jamais copiées en dur ici : on recharge
 * config/config.php (jamais modifié) puis on vide le nom de la base.
 * Le bloc de construction du service d'authentification lit
 * Config::get('db.name', '') === '' → mode V1.1 sans compte.
 * tests/ est interdit au web par .htaccess : ce fichier n'est jamais servi.
 */
$c = require __DIR__ . '/../../config/config.php';
$c['db']['name'] = '';

return $c;
