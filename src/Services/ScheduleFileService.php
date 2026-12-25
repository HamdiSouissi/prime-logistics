<?php

declare(strict_types=1);

namespace PrimeLogistics\Services;

use InvalidArgumentException;
use PrimeLogistics\Services\Livraison\CodePalette;
use PrimeLogistics\Services\Livraison\ConfigurationLivraison;
use RuntimeException;
use ZipArchive;

/**
 * Lecture et écriture des fichiers de tournées (V1.1, lot L6).
 *
 * Lecture : CSV (`;` ou `,` détecté, UTF-8 avec ou sans BOM, Windows-1252 converti)
 * ou XLSX (ZipArchive + SimpleXML, sharedStrings, première feuille, heures en
 * fraction de jour converties). Écriture : CSV `;` UTF-8 avec BOM ou XLSX natif.
 * Aucune dépendance externe : ZipArchive doit être actif pour l'XLSX.
 */
final class ScheduleFileService
{
    public const MAX_BYTES = 2 * 1024 * 1024;
    public const MAX_ROWS = 500;
    public const MAX_COLIS = 1500;
    /** Audit SEC-02 : taille maximale d'une entrée XML une fois décompressée (anti « bombe zip »). */
    public const MAX_XML_BYTES = 10 * 1024 * 1024;
    /** Audit SEC-15 : XML sans accès réseau, sans bruit d'erreur, sans entités énormes. */
    private const XML_FLAGS = LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING;

    /** En-têtes du modèle : Tournée ; Nom ; numero ; Adresse ; Type ; Enseigne ; Créneaux ; contact ; Latitude ; Longitude. */
    public const HEADERS = ['Tournée', 'Nom', 'numero', 'Adresse', 'Type', 'Enseigne', 'Créneau début', 'Créneau fin', 'Téléphone', 'E-mail', 'Informations', 'Latitude', 'Longitude'];

    /** @var array<int, array<int, bool>> cellules numériques de plus de 15 chiffres, par ligne et colonne */
    private array $nombresTropLongs = [];

    /**
     * Exception dédiée quand le format demandé est indisponible (ZipArchive absent).
     */
    public static function excelUnavailable(): RuntimeException
    {
        return new RuntimeException('Lecture Excel indisponible sur ce serveur, utilisez le CSV');
    }

    /**
     * Lit un fichier complet (octets) et renvoie les lignes normalisées.
     *
     * @return array{rows: list<array{tour: ?string, name: string, address: string, type: string, enseigne: string, window_start: ?string, window_end: ?string, telephone: string, email: string, informations: string, lat: ?float, lng: ?float}>, count: int}
     */
    public function parse(string $filename, string $bytes, ?string $activite = null, array $zones = [], ?array $definition = null): array
    {
        $def = $definition ?? ConfigurationLivraison::definition($activite);
        $table = $this->parseTable($filename, $bytes, self::MAX_BYTES);
        $rows = $this->normalize($table, $activite, $zones, $def);
        // Une ligne par colis : la limite suit celle des colis.
        $maximum = $def['modules']['unites'] ? self::MAX_COLIS : self::MAX_ROWS;
        if (count($rows) > $maximum) {
            throw new InvalidArgumentException('Le fichier contient plus de ' . $maximum . ' lignes.');
        }

        return ['rows' => $rows, 'count' => count($rows)];
    }

    /**
     * Lit la table brute (lignes et cellules) d'un CSV ou XLSX (réutilisé par le catalogue produits).
     *
     * @return list<list<string>>
     */
    public function parseTable(string $filename, string $bytes, int $maxBytes = self::MAX_BYTES): array
    {
        if (strlen($bytes) > $maxBytes) {
            $mo = max(1, (int) round($maxBytes / (1024 * 1024)));
            throw new InvalidArgumentException("Le fichier dépasse {$mo} Mo.");
        }
        $lower = mb_strtolower($filename);
        if (str_ends_with($lower, '.xlsx')) {
            return $this->readXlsx($bytes);
        }

        return $this->readCsv($bytes);
    }

    /**
     * CSV : séparateur `;` ou `,` détecté sur la première ligne, BOM retiré,
     * Windows-1252 converti si l'octet stream n'est pas de l'UTF-8 valide.
     *
     * @return list<list<string>>
     */
    private function readCsv(string $bytes): array
    {
        if (str_starts_with($bytes, "\xEF\xBB\xBF")) {
            $bytes = substr($bytes, 3);
        }
        if (!mb_check_encoding($bytes, 'UTF-8')) {
            $bytes = mb_convert_encoding($bytes, 'UTF-8', 'Windows-1252');
        }
        $lines = preg_split('/\r\n|\r|\n/', trim($bytes)) ?: [];
        $lines = array_values(array_filter($lines, static fn (string $line): bool => trim($line) !== ''));
        if ($lines === []) {
            throw new InvalidArgumentException('Le fichier est vide.');
        }
        $delimiter = $this->detectDelimiter($lines[0]);
        $rows = [];
        foreach ($lines as $line) {
            $rows[] = $this->splitLine($line, $delimiter);
        }

        return $rows;
    }

    private function detectDelimiter(string $headerLine): string
    {
        $semicolons = substr_count($headerLine, ';');
        $commas = substr_count($headerLine, ',');

        return $semicolons >= $commas ? ';' : ',';
    }

    /** Découpe une ligne CSV avec guillemets doubles échappés (""). */
    private function splitLine(string $line, string $delimiter): array
    {
        $fields = [];
        $current = '';
        $inQuotes = false;
        $length = strlen($line);
        for ($index = 0; $index < $length; $index++) {
            $char = $line[$index];
            if ($inQuotes) {
                if ($char === '"') {
                    if ($index + 1 < $length && $line[$index + 1] === '"') {
                        $current .= '"';
                        $index++;
                    } else {
                        $inQuotes = false;
                    }
                } else {
                    $current .= $char;
                }
                continue;
            }
            if ($char === '"') {
                $inQuotes = true;
                continue;
            }
            if ($char === $delimiter) {
                $fields[] = $current;
                $current = '';
                continue;
            }
            $current .= $char;
        }
        $fields[] = $current;

        return array_map(static fn (string $field): string => trim($field), $fields);
    }

    /**
     * XLSX natif : ZipArchive + SimpleXML, sharedStrings, première feuille.
     * Les heures Excel (fraction de jour) sont converties en HH:MM.
     *
     * @return list<list<string>>
     */
    private function readXlsx(string $bytes): array
    {
        $this->nombresTropLongs = [];
        if (!class_exists(ZipArchive::class)) {
            throw self::excelUnavailable();
        }
        $temp = tempnam(sys_get_temp_dir(), 'plx');
        if ($temp === false) {
            throw new RuntimeException('Lecture Excel impossible.');
        }
        try {
            file_put_contents($temp, $bytes);
            $zip = new ZipArchive();
            if ($zip->open($temp) !== true) {
                throw new InvalidArgumentException('Fichier Excel illisible.');
            }
            try {
                $shared = $this->readSharedStrings($zip);
                $sheetXml = $this->readZipEntryBounded($zip, 'xl/worksheets/sheet1.xml');
                if (!is_string($sheetXml) || $sheetXml === '') {
                    throw new InvalidArgumentException('Fichier Excel sans feuille lisible.');
                }
                $sheet = simplexml_load_string($sheetXml, \SimpleXMLElement::class, self::XML_FLAGS);
                if ($sheet === false) {
                    throw new InvalidArgumentException('Fichier Excel illisible.');
                }
                $table = [];
                foreach ($sheet->sheetData->row as $rowNode) {
                    // Audit SEC-02 : on arrête dès que la limite de lignes est dépassée
                    // (en-tête + quelques lignes vides tolérées), sans tout matérialiser.
                    if (count($table) > self::MAX_ROWS + 5) {
                        throw new InvalidArgumentException('Le fichier contient plus de ' . self::MAX_ROWS . ' lignes.');
                    }
                    $cells = [];
                    foreach ($rowNode->c as $cell) {
                        $reference = (string) ($cell['r'] ?? '');
                        $column = $this->columnIndex($reference);
                        $type = (string) ($cell['t'] ?? '');
                        $valueNode = $cell->v ?? null;
                        $raw = $valueNode === null ? '' : (string) $valueNode;
                        if ($type === 's') {
                            $cells[$column] = $shared[(int) $raw] ?? '';
                            continue;
                        }
                        if ($type === 'inlineStr' && isset($cell->is->t)) {
                            $cells[$column] = (string) $cell->is->t;
                            continue;
                        }
                        // Au-delà de 15 chiffres, Excel a déjà remplacé les derniers par des zéros.
                        if (($type === '' || $type === 'n') && is_numeric($raw) && abs((float) $raw) >= 1e15) {
                            $this->nombresTropLongs[count($table)][$column] = true;
                        }
                        $cells[$column] = $this->formatNumeric($raw, $type);
                    }
                    $table[] = $this->densify($cells);
                }

                return $table;
            } finally {
                $zip->close();
            }
        } finally {
            @unlink($temp);
        }
    }

    /**
     * Audit SEC-02 : lit une entrée de l'archive en refusant toute taille
     * décompressée annoncée ou réelle au-delà de MAX_XML_BYTES (bombe zip).
     */
    private function readZipEntryBounded(ZipArchive $zip, string $name): ?string
    {
        $stat = $zip->statName($name);
        if (!is_array($stat)) {
            return null;
        }
        if ((int) ($stat['size'] ?? 0) > self::MAX_XML_BYTES) {
            throw new InvalidArgumentException('Contenu Excel trop volumineux une fois décompressé.');
        }
        $stream = $zip->getStream($name);
        if ($stream === false) {
            return null;
        }
        try {
            // Lecture bornée : la taille annoncée dans l'archive peut mentir.
            $content = stream_get_contents($stream, self::MAX_XML_BYTES + 1);
        } finally {
            fclose($stream);
        }
        if (!is_string($content)) {
            return null;
        }
        if (strlen($content) > self::MAX_XML_BYTES) {
            throw new InvalidArgumentException('Contenu Excel trop volumineux une fois décompressé.');
        }

        return $content;
    }

    /** @return list<string> */
    private function readSharedStrings(ZipArchive $zip): array
    {
        $xml = $this->readZipEntryBounded($zip, 'xl/sharedStrings.xml');
        if (!is_string($xml) || $xml === '') {
            return [];
        }
        $root = simplexml_load_string($xml, \SimpleXMLElement::class, self::XML_FLAGS);
        if ($root === false) {
            return [];
        }
        $strings = [];
        foreach ($root->si as $item) {
            $text = '';
            if (isset($item->t)) {
                $text = (string) $item->t;
            } else {
                foreach ($item->r ?? [] as $run) {
                    $text .= (string) $run->t;
                }
            }
            $strings[] = $text;
        }

        return $strings;
    }

    /**
     * Nombre Excel → texte net, sans toucher aux entiers (1040 reste 1040).
     * Les heures (fraction de jour) ne sont converties que sur les colonnes de créneau.
     */
    private function formatNumeric(string $raw, string $type): string
    {
        if ($type === 'str' || $raw === '' || !is_numeric($raw)) {
            return $raw;
        }
        if (stripos($raw, 'e') !== false) {
            $entier = self::sansExposant($raw);
            if ($entier !== null) {
                return $entier;
            }
            $number = (float) $raw;

            return fmod($number, 1) === 0.0 ? sprintf('%.0f', $number) : $raw;
        }

        return str_contains($raw, '.') ? rtrim(rtrim($raw, '0'), '.') : $raw;
    }

    private function dayFractionToClock(float $fraction): string
    {
        $seconds = (int) round($fraction * 86400) % 86400;

        return sprintf('%02d:%02d', intdiv($seconds, 3600), intdiv($seconds % 3600, 60));
    }

    /** Colonne « B » → 1, « AB » → 27. */
    private function columnIndex(string $reference): int
    {
        preg_match('/^([A-Z]+)/', $reference, $match);
        $letters = $match[1] ?? 'A';
        $index = 0;
        foreach (str_split($letters) as $letter) {
            $index = $index * 26 + (ord($letter) - 64);
        }

        return $index - 1;
    }

    /** Complète une ligne clairsemée (cellules vides au milieu). */
    private function densify(array $cells): array
    {
        if ($cells === []) {
            return [];
        }
        $max = max(array_keys($cells));
        $row = [];
        for ($index = 0; $index <= $max; $index++) {
            $row[] = trim((string) ($cells[$index] ?? ''));
        }

        return $row;
    }

    /**
     * Normalise la table : en-têtes attendus puis valeurs.
     *
     * @param list<list<string>> $table
     * @return list<array{tour: ?string, name: string, address: string, type: string, enseigne: string, window_start: ?string, window_end: ?string, telephone: string, email: string, informations: string, lat: ?float, lng: ?float}>
     */
    private function normalize(array $table, ?string $activite = null, array $zones = [], ?array $definition = null): array
    {
        $def = $definition ?? ConfigurationLivraison::definition($activite);
        // Libellés de l'activité ; « Magasin » et « Boutique » restent toujours compris.
        $libelleBoutique = mb_strtolower((string) $def['types']['boutique']['nom']);

        // Trouve la ligne d'en-têtes (colonne Adresse obligatoire).
        $headerIndex = -1;
        $columns = [];
        foreach ($table as $index => $row) {
            $headers = array_map(
                static fn (string $cell): string => strtr(mb_strtolower(trim($cell, " \t\"")), [
                    'é' => 'e', 'è' => 'e', 'ê' => 'e', 'à' => 'a', 'ç' => 'c', 'ù' => 'u',
                ]),
                $row
            );
            $address = null;
            foreach ($headers as $position => $header) {
                if (in_array($header, ['adresse', 'address'], true)) {
                    $address = $position;
                    break;
                }
            }
            if ($address !== null) {
                $headerIndex = $index;
                $columns = $this->mapColumns($headers);
                break;
            }
        }
        if ($headerIndex < 0 || !isset($columns['address'])) {
            throw new InvalidArgumentException('Le fichier n’a pas de colonne « Adresse ».');
        }

        // V1.7.0.4 : palettes (SSCC). La colonne s'appelle aussi « Code ».
        $palette = (string) ($def['unite']['nature'] ?? '') === 'palette';
        if ($palette && !isset($columns['code_colis'])) {
            foreach ($table[$headerIndex] as $position => $cellule) {
                if (in_array(mb_strtolower(trim($cellule, " \t\"")), ['code', 'code palette', 'sscc'], true)) {
                    $columns['code_colis'] = $position;
                    break;
                }
            }
        }

        $rows = [];
        foreach (array_slice($table, $headerIndex + 1) as $decalage => $row) {
            $get = static function (string $key) use ($row, $columns): string {
                $position = $columns[$key] ?? null;

                return $position === null ? '' : self::retirerNeutralisation((string) ($row[$position] ?? ''));
            };
            $name = trim($get('name'));
            $address = trim($get('address'));
            if ($name === '' && $address === '') {
                continue;
            }
            $type = mb_strtolower(trim($get('type')));
            $type = str_contains($type, 'bout') || str_starts_with($type, $libelleBoutique) ? 'boutique' : 'magasin';
            $enseigne = $this->normalizeEnseigne(trim($get('enseigne')));
            $numero = mb_substr(trim($get('numero')), 0, 30);
            $ligne = [
                'tour' => trim($get('tour')) !== '' ? trim($get('tour')) : null,
                'name' => mb_substr($name, 0, 60),
                'numero' => $numero !== '' ? $numero : null,
                'address' => $address,
                'type' => $type,
                'enseigne' => $enseigne,
                'window_start' => $this->normalizeClock($get('window_start')),
                'window_end' => $this->normalizeClock($get('window_end')),
                'telephone' => mb_substr(trim($get('telephone')), 0, 40),
                'email' => mb_substr(trim($get('email')), 0, 120),
                'informations' => mb_substr(trim($get('informations')), 0, 500),
                'lat' => self::coordonnee($get('latitude')),
                'lng' => self::coordonnee($get('longitude')),
                'code_colis' => mb_substr(trim($get('code_colis')), 0, 64),
                'contenu' => mb_substr(trim($get('contenu')), 0, 160),
                'poids_g' => self::grammes($get('poids')),
            ] + ($zones === [] ? [] : [
                // Zone inconnue ou vide : la ligne sera montrée en erreur, jamais classée au hasard.
                'zone' => self::zoneDepuisTexte($get('zone'), $zones),
                'zone_saisie' => mb_substr(trim($get('zone')), 0, 40),
                'surveille' => in_array(mb_strtolower(trim($get('surveille'))), ['oui', 'o', '1', 'x', 'vrai'], true),
            ]);
            if ($palette) {
                $tropLong = isset($columns['code_colis'], $this->nombresTropLongs[$headerIndex + 1 + $decalage][$columns['code_colis']]);
                $ligne = array_replace($ligne, self::codePalette(trim($get('code_colis')), $tropLong));
            }
            $rows[] = $ligne;
        }
        if ($rows === []) {
            throw new InvalidArgumentException('Le fichier ne contient aucune ligne exploitable.');
        }

        return $rows;
    }

    /**
     * @param list<string> $headers
     * @return array<string, int>
     */
    private function mapColumns(array $headers): array
    {
        $aliases = [
            'tour' => ['tournee', 'tour', 'tournee type'],
            'name' => ['nom', 'name', 'lieu'],
            'numero' => ['numero', 'n° magasin', 'numero magasin', 'numero_magasin', 'n°'],
            'address' => ['adresse', 'address'],
            'type' => ['type'],
            'enseigne' => ['enseigne'],
            'window_start' => ['creneau debut', 'debut'],
            'window_end' => ['creneau fin', 'fin'],
            'telephone' => ['telephone', 'tel', 'phone'],
            'email' => ['e-mail', 'email', 'mail', 'courriel'],
            'informations' => ['informations', 'information', 'infos', 'notes', 'commentaire'],
            'latitude' => ['latitude', 'lat'],
            'longitude' => ['longitude', 'lng', 'lon'],
            // V1.7.0.1 : une ligne = un colis (« numero » reste le numéro du point).
            'code_colis' => ['code colis', 'code_colis', 'colis', 'n° colis', 'numero colis', 'tracking'],
            'contenu' => ['contenu'],
            'poids' => ['poids (kg)', 'poids', 'poids kg'],
            'zone' => ['zone'],
            'surveille' => ['surveille', 'surveillé'],
        ];
        $map = [];
        foreach ($aliases as $key => $variants) {
            foreach ($headers as $position => $header) {
                if (in_array($header, $variants, true)) {
                    $map[$key] = $position;
                    break;
                }
            }
        }

        return $map;
    }

    /**
     * « Froid », « 2-8 » ou « 2–8 °C » → code de la zone active ; null si inconnue ou vide.
     *
     * @param list<array<string, mixed>> $zones
     */
    public static function zoneDepuisTexte(string $texte, array $zones): ?string
    {
        $propre = mb_strtolower(trim($texte));
        if ($propre === '') {
            return null;
        }
        $plage = preg_replace('/\s|°c|°/u', '', str_replace(['–', '—', '−', ' à '], ['-', '-', '-', '-'], $propre));
        foreach ($zones as $zone) {
            if (empty($zone['actif'])) {
                continue;
            }
            if ($propre === mb_strtolower((string) $zone['libelle']) || $plage === $zone['min'] . '-' . $zone['max']) {
                return (string) $zone['code'];
            }
        }

        return null;
    }

    /** Coordonnée écrite avec un point ou une virgule ; null si vide ou illisible. */
    private static function coordonnee(string $value): ?float
    {
        $value = str_replace(',', '.', trim($value));

        return is_numeric($value) ? (float) $value : null;
    }

    /** Poids en kg écrit avec un point ou une virgule, converti en grammes. */
    private static function grammes(string $value): ?int
    {
        $kg = self::coordonnee($value);

        return $kg === null || $kg < 0 || $kg > 100000 ? null : (int) round($kg * 1000);
    }

    /**
     * Code d'une palette importée. Un nombre abîmé par Excel est mis en erreur, jamais importé faux.
     *
     * @return array<string, string>
     */
    private static function codePalette(string $brut, bool $tropLong): array
    {
        if ($tropLong || preg_match('/^\d+([.,]\d+)?[eE]\+?\d+$/', $brut) === 1) {
            return ['code_colis' => '', 'code_erreur' => 'Code illisible : mettez la colonne au format Texte'];
        }

        return ['code_colis' => mb_substr(CodePalette::normaliser($brut, 'palette'), 0, 64)];
    }

    /** « 3.40123456789E+17 » → « 340123456789000000 » sans passer par un nombre flottant. */
    private static function sansExposant(string $raw): ?string
    {
        if (preg_match('/^(\d+)(?:\.(\d*))?[eE]\+?(\d+)$/', $raw, $m) !== 1) {
            return null;
        }
        $decimales = $m[2];
        $exposant = (int) $m[3];
        if ($exposant > 40 || strlen(rtrim($decimales, '0')) > $exposant) {
            return null;
        }

        return ltrim($m[1] . str_pad(substr($decimales, 0, $exposant), $exposant, '0'), '0') ?: '0';
    }

    /** Enseigne reconnue sinon « autre » (accent et casse ignorés). */
    private function normalizeEnseigne(string $value): string
    {
        $fold = mb_strtolower(trim($value));
        $fold = strtr($fold, [
            'é' => 'e', 'è' => 'e', 'ê' => 'e', 'à' => 'a', 'ç' => 'c',
        ]);
        $aliases = [
            'carrefour city' => 'carrefour-city', 'carrefour' => 'carrefour-city',
            'franprix' => 'franprix', 'monoprix' => 'monoprix',
            'intermarche' => 'intermarche', 'intermarché' => 'intermarche',
            'g20' => 'g20', 'auchan' => 'auchan', 'autre' => 'autre',
        ];

        return $aliases[$fold] ?? 'autre';
    }

    /** HH:MM strict, sinon null (une saisie invalide est simplement ignorée). */
    private function normalizeClock(string $value): ?string
    {
        $value = trim($value);
        // Heure Excel : fraction de jour (0,2916… = 07:00), avec ou sans date devant.
        if (is_numeric($value) && (float) $value > 0 && (float) $value < 100000 && fmod((float) $value, 1) !== 0.0) {
            return $this->dayFractionToClock(fmod((float) $value, 1));
        }
        // « 7h », « 7h30 », « 07:30 » : une saisie invalide est simplement ignorée.
        if (preg_match('/^([01]?\d|2[0-3])h(?:([0-5]\d))?$/i', $value, $match) === 1) {
            return sprintf('%02d:%02d', (int) $match[1], (int) ($match[2] ?? 0));
        }
        if (preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value) === 1) {
            return $value;
        }

        return null;
    }

    /**
     * Lignes d'exemple du modèle téléchargeable.
     * @return list<list<string>>
     */
    public static function modelRows(?string $activite = null, array $zones = [], ?array $definition = null): array
    {
        $def = $definition ?? ConfigurationLivraison::definition($activite);
        $lignes = [
            self::HEADERS,
            ['Tournée 1', 'Carrefour City Vitton', '1042', '51 cours Vitton, 69006 Lyon', 'Magasin', 'Carrefour City', '07:00', '10:00', '04 78 00 00 00', 'vitton@exemple.fr', 'Code porte 1234', '', ''],
            ['Tournée 1', 'Boutique Bellecour', '', '8 place Bellecour, 69002 Lyon', 'Boutique', '', '', '', '', '', '', '', ''],
        ];
        if (!$def['modules']['unites']) {
            return $lignes;
        }

        if ((string) ($def['unite']['nature'] ?? '') === 'palette') {
            return [
                [...self::HEADERS, 'Code', 'Contenu', 'Poids (kg)'],
                ['', 'Entrepôt Exemple', '', '51 cours Vitton, 69006 Lyon', 'Quai', '', '08:00', '12:00', '04 00 00 00 00', 'quai@exemple.fr', 'Porte B', '', '', '376123450000000018', 'Boissons', '420'],
                ['', 'Entrepôt Exemple', '', '51 cours Vitton, 69006 Lyon', 'Quai', '', '08:00', '12:00', '04 00 00 00 00', 'quai@exemple.fr', 'Porte B', '', '', '376123450000000025', 'Conserves', '385,5'],
                ['', 'Commerce Exemple', '', '8 place Bellecour, 69002 Lyon', 'Sans quai (hayon)', '', '', '', '06 00 00 00 00', '', '', '', '', '376123450000000032', 'Papier', '610'],
            ];
        }

        // Modèle de colis : une ligne par colis, destinataires fictifs.
        $modele = [
            [...self::HEADERS, 'Code colis', 'Contenu', 'Poids (kg)'],
            ['', 'Cabinet Exemple', '', '51 cours Vitton, 69006 Lyon', 'Professionnel', '', '09:00', '12:00', '04 00 00 00 00', 'accueil@exemple.fr', 'Accueil au 1er étage', '', '', 'EX-0001', 'Documents', '0,5'],
            ['', 'Camille Exemple', '', '8 place Bellecour, 69002 Lyon', 'Particulier', '', '', '', '06 00 00 00 00', '', 'Digicode 1234', '', '', 'EX-0002', 'Carton', '2,4'],
            ['', 'Camille Exemple', '', '8 place Bellecour, 69002 Lyon', 'Particulier', '', '', '', '06 00 00 00 00', '', 'Digicode 1234', '', '', 'EX-0003', 'Enveloppe', '0,2'],
        ];
        $actives = array_values(array_filter($zones, static fn (array $z): bool => !empty($z['actif'])));
        if ($actives === []) {
            return $modele;
        }
        // Colonnes « Zone » et « Surveillé » des activités à zones.
        foreach ($modele as $i => $ligne) {
            if ($i > 0) {
                $types = $def['types'];
                $ligne[4] = (string) $types[$i === 1 ? 'magasin' : 'boutique']['nom'];
            }
            $modele[$i] = [...$ligne, ...($i === 0 ? ['Zone', 'Surveillé'] : [(string) $actives[($i - 1) % count($actives)]['libelle'], $i === 2 ? 'oui' : ''])];
        }

        return $modele;
    }

    /**
     * Audit SEC-05 : une cellule commençant par = + - @ tabulation ou retour
     * chariot serait interprétée comme formule par Excel/Calc. On la préfixe
     * d'une apostrophe (affichée comme texte) ; l'import retire ce préfixe.
     */
    public static function neutraliserFormule(string $cell): string
    {
        return preg_match('/^\s*[=+\-@\t\r]/u', $cell) === 1 ? "'" . $cell : $cell;
    }

    /** Inverse de neutraliserFormule() à l'import : « '+33 6… » redevient « +33 6… ». */
    private static function retirerNeutralisation(string $cell): string
    {
        return preg_match('/^\'\s*[=+\-@\t\r]/u', $cell) === 1 ? substr($cell, 1) : $cell;
    }

    /**
     * Export CSV `;` UTF-8 avec BOM.
     * @param list<list<string>> $table
     */
    public function buildCsv(array $table): string
    {
        $lines = [];
        foreach ($table as $row) {
            $lines[] = implode(';', array_map(static function ($cell): string {
                $cell = self::neutraliserFormule((string) $cell);
                $needsQuotes = str_contains($cell, ';') || str_contains($cell, '"') || str_contains($cell, "\n") || str_contains($cell, "\r") || str_contains($cell, ',');

                return $needsQuotes ? '"' . str_replace('"', '""', $cell) . '"' : $cell;
            }, $row));
        }

        return "\xEF\xBB\xBF" . implode("\r\n", $lines) . "\r\n";
    }

    /**
     * Export XLSX natif (ZipArchive) : une feuille, chaînes partagées.
     * @param list<list<string>> $table
     */
    public function buildXlsx(array $table, array $colonnesTexte = []): string
    {
        if (!class_exists(ZipArchive::class)) {
            throw self::excelUnavailable();
        }
        $temp = tempnam(sys_get_temp_dir(), 'plxw');
        if ($temp === false) {
            throw new RuntimeException('Export Excel impossible.');
        }
        try {
            $zip = new ZipArchive();
            if ($zip->open($temp, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
                throw new RuntimeException('Export Excel impossible.');
            }
            $shared = [];
            $sharedIndex = [];
            $rowsXml = [];
            foreach ($table as $rowIndex => $row) {
                $cells = [];
                foreach (array_values($row) as $columnIndex => $value) {
                    $value = (string) $value;
                    $reference = $this->columnLetter($columnIndex) . ($rowIndex + 1);
                    $sharedId = null;
                    if ($value !== '') {
                        if (!isset($sharedIndex[$value])) {
                            $sharedIndex[$value] = count($shared);
                            $shared[] = $value;
                        }
                        $sharedId = $sharedIndex[$value];
                    }
                    if ($sharedId !== null) {
                        $escaped = htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
                        $style = in_array($columnIndex, $colonnesTexte, true) ? ' s="1"' : '';
                        $cells[] = sprintf('<c r="%s" t="s"%s><v>%d</v></c>', $reference, $style, $sharedId);
                    } else {
                        $cells[] = sprintf('<c r="%s"/>', $reference);
                    }
                }
                $rowsXml[] = sprintf('<row r="%d">%s</row>', $rowIndex + 1, implode('', $cells));
            }
            $sharedXml = '';
            foreach ($shared as $text) {
                $escaped = htmlspecialchars($text, ENT_XML1 | ENT_QUOTES, 'UTF-8');
                $sharedXml .= "<si><t xml:space=\"preserve\">{$escaped}</t></si>";
            }
            // Colonnes au format Texte : un code de 18 chiffres saisi ensuite reste entier.
            $colonnes = '';
            foreach ($colonnesTexte as $position) {
                $colonnes .= sprintf('<col min="%1$d" max="%1$d" width="24" style="1" customWidth="1"/>', $position + 1);
            }
            $sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                . ($colonnes === '' ? '' : "<cols>{$colonnes}</cols>") . '<sheetData>'
                . implode('', $rowsXml)
                . '</sheetData></worksheet>';
            $sharedStringsXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                . '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' . count($shared) . '" uniqueCount="' . count($shared) . '">'
                . $sharedXml
                . '</sst>';
            $avecStyles = $colonnesTexte !== [];
            $zip->addFromString('[Content_Types].xml', $this->contentTypesXml($avecStyles));
            $zip->addFromString('_rels/.rels', $this->rootRelsXml());
            $zip->addFromString('xl/workbook.xml', $this->workbookXml());
            $zip->addFromString('xl/_rels/workbook.xml.rels', $this->workbookRelsXml($avecStyles));
            if ($avecStyles) {
                $zip->addFromString('xl/styles.xml', self::stylesTexteXml());
            }
            $zip->addFromString('xl/sharedStrings.xml', $sharedStringsXml);
            $zip->addFromString('xl/worksheets/sheet1.xml', $sheetXml);
            $zip->close();

            $bytes = (string) file_get_contents($temp);
        } finally {
            @unlink($temp);
        }

        return $bytes;
    }

    private function columnLetter(int $index): string
    {
        $letters = '';
        $index += 1;
        while ($index > 0) {
            $rest = ($index - 1) % 26;
            $letters = chr(65 + $rest) . $letters;
            $index = intdiv($index - $rest, 26);
        }

        return $letters;
    }

    /** Deux styles : standard, puis Texte (format 49). */
    private static function stylesTexteXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            . '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
            . '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            . '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
            . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            . '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
            . '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'
            . '</styleSheet>';
    }

    private function contentTypesXml(bool $avecStyles = false): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            . '<Default Extension="xml" ContentType="application/xml"/>'
            . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            . '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
            . '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            . ($avecStyles ? '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' : '')
            . '</Types>';
    }

    private function rootRelsXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            . '</Relationships>';
    }

    private function workbookXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            . 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            . '<sheets><sheet name="Tournées" sheetId="1" r:id="rId1"/></sheets>'
            . '</workbook>';
    }

    private function workbookRelsXml(bool $avecStyles = false): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            . '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
            . ($avecStyles ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' : '')
            . '</Relationships>';
    }
}
