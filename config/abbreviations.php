<?php
declare(strict_types=1);

/**
 * Table d'abréviations utilisée par la recherche serveur et le carnet local.
 * Le module JS public/assets/js/abbreviations.js est généré depuis ce fichier
 * par scripts/generate-abbreviations.php ; les deux sources restent synchrones.
 * Les alias de villes italiennes servent au score : "Parma" et "Parme"
 * désignent le même lieu quelle que soit la langue de la réponse.
 *
 * @return array<string, string>
 */
return static function (): array {
    return [
        'cdg' => 'aeroport paris charles de gaulle',
        'roissy' => 'charles de gaulle',
        'orly t1' => 'orly 1',
        'orly t2' => 'orly 2',
        'orly t3' => 'orly 3',
        'orly t4' => 'orly 4',
        'orly terminal 1' => 'orly 1',
        'orly terminal 2' => 'orly 2',
        'orly terminal 3' => 'orly 3',
        'orly terminal 4' => 'orly 4',
        't1' => 'terminal 1',
        't2a' => 'terminal 2a',
        't2b' => 'terminal 2b',
        't2c' => 'terminal 2c',
        't2d' => 'terminal 2d',
        't2e' => 'terminal 2e',
        't2f' => 'terminal 2f',
        't2g' => 'terminal 2g',
        'cdg t1' => 'terminal 1',
        'cdg t2a' => 'terminal 2a',
        'cdg t2b' => 'terminal 2b',
        'cdg t2c' => 'terminal 2c',
        'cdg t2d' => 'terminal 2d',
        'cdg t2e' => 'terminal 2e',
        'cdg t2f' => 'terminal 2f',
        'cdg t2g' => 'terminal 2g',
        'cdg t3' => 'terminal 3',
        't2' => 'terminal 2',
        't3' => 'terminal 3',
        't4' => 'terminal 4',
        'av' => 'avenue',
        'ave' => 'avenue',
        'bd' => 'boulevard',
        'blvd' => 'boulevard',
        'crs' => 'cours',
        'rte' => 'route',
        'pl' => 'place',
        'imp' => 'impasse',
        'all' => 'allee',
        'ste' => 'sainte',
        'st' => 'saint',
        'ch' => 'chateau',
        'parma' => 'parme',
        'milano' => 'milan',
        'torino' => 'turin',
        'firenze' => 'florence',
        'napoli' => 'naples',
        'genova' => 'genes',
        'roma' => 'rome',
        'venezia' => 'venise',
        'bologna' => 'bologne',
        'reggio emilia' => 'reggio d emilie',
        'piacenza' => 'plaisance',
        'modena' => 'modene',
    ];
};
