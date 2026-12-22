<?php

declare(strict_types=1);

/**
 * Tests unitaires du lot L6 : lecture CSV (séparateur, BOM, Windows-1252),
 * normalisation, bornes, export CSV avec BOM, modèle. XLSX lu/écrit via
 * ZipArchive si l'extension est disponible (testé conditionnellement).
 */
use PrimeLogistics\Services\ScheduleFileService;

require __DIR__ . '/../src/bootstrap.php';

assert_options(ASSERT_ACTIVE, 1);
assert_options(ASSERT_EXCEPTION, 1);

$checks = 0;
$failures = [];
$check = static function (string $label, bool $condition, string $detail = '') use (&$checks, &$failures): void {
    $checks += 1;
    if (!$condition) {
        $failures[] = $label . ($detail !== '' ? ' — ' . $detail : '');
        fwrite(STDERR, "ECHEC {$label}" . ($detail !== '' ? " — {$detail}" : '') . PHP_EOL);
    }
};

$service = new ScheduleFileService();

// 1. CSV `;` UTF-8 : en-têtes, type, enseigne inconnue → Autre, créneau.
$parsed = $service->parse('tournees.csv', "\xEF\xBB\xBF" . "Tournée;Nom;Adresse;Type;Enseigne;Créneau début;Créneau fin\r\n"
    . "Tournée 3;Mairie;12 rue d'Austerlitz, 69001 Lyon;magasin;Banque;;07:00\r\n"
    . ";Boutique Bellecour;8 place Bellecour, 69002 Lyon;BOUTIQUE;Intermarché;7h;10h\r\n");
$check('compte de lignes', $parsed['count'] === 2, (string) $parsed['count']);
$check('tournée lue', ($parsed['rows'][0]['tour'] ?? '') === 'Tournée 3', (string) ($parsed['rows'][0]['tour'] ?? ''));
$check('type minuscule → magasin', $parsed['rows'][0]['type'] === 'magasin');
$check('enseigne inconnue → autre', $parsed['rows'][0]['enseigne'] === 'autre');
$check('BOUTIQUE majuscule → boutique', $parsed['rows'][1]['type'] === 'boutique');
$check('Intermarché reconnu', $parsed['rows'][1]['enseigne'] === 'intermarche');
$check('créneau 7h → 07:00', $parsed['rows'][1]['window_start'] === '07:00', (string) $parsed['rows'][1]['window_start']);
$check('sans colonne tournée → null', $parsed['rows'][1]['tour'] === null);

// 2. CSV `,` Windows-1252 (é = \xE9).
$parsed1252 = $service->parse('ancien.csv', "Tourn\xE9e;Nom;Adresse\nT1;Tourn\xE9e de nuit;10 rue de R\xE9publique, Lyon");
$check('Windows-1252 converti', ($parsed1252['rows'][0]['name'] ?? '') === 'Tournée de nuit', (string) ($parsed1252['rows'][0]['name'] ?? ''));
$parsedComma = $service->parse('comma.csv', "Tournée,Nom,Adresse,Type,Enseigne\nT2,Lieu,12 rue Paris,Boutique,Franprix\n");
$check('séparateur `,` détecté', ($parsedComma['rows'][0]['enseigne'] ?? '') === 'franprix');

// 3. Bornes : colonne Adresse absente, fichier vide.
$threw = false;
try {
    $service->parse('vide.csv', "\xEF\xBB\xBFPremière;Ligne;Sans;Adresse\n");
} catch (InvalidArgumentException) {
    $threw = true;
}
$check('sans colonne Adresse → erreur', $threw);

// 4. Export CSV : BOM, guillemets, \r\n.
$csv = $service->buildCsv([
    ['Tournée', 'Nom', 'Adresse'],
    ['T1', 'A;B', 'rue "Cité", Lyon'],
]);
$check('BOM UTF-8', str_starts_with($csv, "\xEF\xBB\xBF"));
$check('guillemets doublés', str_contains($csv, '"rue ""Cité"", Lyon"'));
$check('séparateur `;`', str_contains($csv, 'A;B'));

// 5. Modèle : 2 lignes d'exemple, mêmes en-têtes.
$model = ScheduleFileService::modelRows();
$check('modèle : en-tête + 2 lignes', count($model) === 3 && $model[0][0] === 'Tournée');

// 6. XLSX : écriture puis relecture si ZipArchive est actif.
if (class_exists(ZipArchive::class)) {
    $xlsx = $service->buildXlsx($model);
    $check('XLSX signé PK', str_starts_with($xlsx, 'PK'));
    $reread = $service->parse('modele.xlsx', $xlsx);
    $check('XLSX relu', $reread['count'] === 2, (string) $reread['count']);
    $check('XLSX cellule conservée', ($reread['rows'][0]['name'] ?? '') === 'Carrefour City Vitton', (string) ($reread['rows'][0]['name'] ?? ''));
} else {
    $threw = false;
    try {
        $service->buildXlsx($model);
    } catch (RuntimeException $error) {
        $threw = str_contains($error->getMessage(), 'Lecture Excel indisponible');
    }
    $check('XLSX sans ZipArchive → message dédié', $threw);
}

// 7. Heure Excel en fraction de jour : cellule numérique d'un vrai classeur.
if (class_exists(ZipArchive::class)) {
    $temp = tempnam(sys_get_temp_dir(), 'plxt');
    $zip = new ZipArchive();
    $zip->open($temp, ZipArchive::CREATE | ZipArchive::OVERWRITE);
    $zip->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
    $zip->addFromString('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    $zip->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="T" sheetId="1" r:id="rId1"/></sheets></workbook>');
    $zip->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
    $zip->addFromString('xl/worksheets/sheet1.xml', '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" t="s"><v>4</v></c><c r="F1" t="s"><v>5</v></c></row><row r="2"><c r="A2" t="s"><v>6</v></c><c r="B2" t="s"><v>7</v></c><c r="C2" t="s"><v>8</v></c><c r="D2" t="s"><v>9</v></c><c r="E2"/><c r="F2"><v>0.2916666</v></c></row></sheetData></worksheet>');
    $zip->addFromString('xl/sharedStrings.xml', '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="10" uniqueCount="10"><si><t>Tournée</t></si><si><t>Nom</t></si><si><t>Adresse</t></si><si><t>Type</t></si><si><t>Enseigne</t></si><si><t>Créneau début</t></si><si><t>T1</t></si><si><t>Test</t></si><si><t>12 rue, Lyon</t></si><si><t>Magasin</t></si></sst>');
    $zip->close();
    $bytes = (string) file_get_contents($temp);
    unlink($temp);
    $reread = $service->parse('heures.xlsx', $bytes);
    $check('fraction de jour → 07:00', ($reread['rows'][0]['window_start'] ?? '') === '07:00', (string) ($reread['rows'][0]['window_start'] ?? ''));
}

// V1.1.2 D3 : nom, téléphone, e-mail et informations lus ; nom absent laissé vide (ligne « douteuse » côté téléphone).
$contact = $service->parse('contact.csv', "\xEF\xBB\xBF" . "Tournée;Nom;Adresse;Type;Enseigne;Créneau début;Créneau fin;Téléphone;E-mail;Informations\r\n"
    . "T1;Franprix Garibaldi;24 rue Garibaldi, Lyon;Magasin;Franprix;07:00;10:00;04 78 00 00 00;garibaldi@exemple.fr;Code porte 1234\r\n"
    . "T1;;8 place Bellecour, Lyon;Boutique;;;;;;\r\n");
$first = $contact['rows'][0] ?? [];
$check('D3 import : téléphone, e-mail, informations lus',
    ($first['telephone'] ?? '') === '04 78 00 00 00' && ($first['email'] ?? '') === 'garibaldi@exemple.fr' && ($first['informations'] ?? '') === 'Code porte 1234');
$check('D3 import : nom absent laissé vide (pas d’adresse recopiée)', ($contact['rows'][1]['name'] ?? null) === '', (string) ($contact['rows'][1]['name'] ?? ''));
$check('D3 modèle : colonnes Téléphone, E-mail, Informations, Latitude, Longitude', array_slice(ScheduleFileService::HEADERS, -5) === ['Téléphone', 'E-mail', 'Informations', 'Latitude', 'Longitude']);

echo "{$checks} assertion(s), " . count($failures) . " échec(s)." . PHP_EOL;
exit($failures === [] ? 0 : 1);
