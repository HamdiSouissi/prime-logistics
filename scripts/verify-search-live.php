<?php
declare(strict_types=1);

/** Contrôle en direct de la recherche sur l'API locale (serveur déjà démarré). */

$base = rtrim((string) ($argv[1] ?? 'http://localhost:8000'), '/');
$cases = [
    ['query' => 'orly terminal 3', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => 'Orly', 'max' => 1],
    ['query' => 'orly t3', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => 'Orly', 'max' => 1],
    ['query' => 'cdg terminal 1', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => 'Terminal 1', 'max' => 3],
    ['query' => 'CDG', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => 'Aéroport Paris-Charles de Gaulle', 'max' => 1],
    ['query' => 'cdg t2e', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => 'Terminal 2E', 'max' => 3],
    // Adresse italienne : validation explicite simulée, jamais pendant la frappe.
    ['query' => '12 via garibaldi parma', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => ['Parme', 'Parma'], 'max' => 1, 'action' => 'resolve_address'],
    ['query' => '12 rue de la Paix Paris', 'depot' => ['lat' => 48.8566, 'lng' => 2.3522], 'expected' => '12 Rue de la Paix 75002 Paris', 'max' => 1],
    ['query' => 'rue de la république', 'depot' => ['lat' => 45.764, 'lng' => 4.835], 'expected' => 'Lyon', 'max' => 1],
];

$failures = 0;
foreach ($cases as $case) {
    $payload = json_encode(['query' => $case['query'], 'depot' => $case['depot']], JSON_THROW_ON_ERROR);
    $action = $case['action'] ?? 'search_addresses';
    $request = curl_init($base . '/api/?action=' . $action);
    curl_setopt_array($request, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $payload,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'X-Requested-With: PrimeLogistics',
            'Origin: ' . $base,
        ],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 45,
    ]);
    $body = curl_exec($request);
    $status = (int) curl_getinfo($request, CURLINFO_HTTP_CODE);
    curl_close($request);

    $data = json_decode((string) $body, true);
    $results = is_array($data) ? ($data['data']['results'] ?? []) : [];
    $first = $results[0] ?? [];
    $expected = is_array($case['expected']) ? $case['expected'] : [$case['expected']];
    $position = null;
    foreach ($results as $index => $result) {
        $haystack = (string) ($result['label'] ?? '') . ' ' . (string) ($result['secondary'] ?? '');
        foreach ($expected as $value) {
            if (str_contains($haystack, $value)) {
                $position = $index + 1;
                break 2;
            }
        }
    }
    $passed = $status === 200 && $position !== null && $position <= $case['max'];
    if (!$passed) {
        $failures++;
    }

    printf(
        "%s %-26s 1er=%s [%s] (%s) — attendu « %s » position %s\n",
        $passed ? 'OK  ' : 'ÉCHEC',
        $case['query'],
        (string) ($first['label'] ?? '—'),
        (string) ($first['secondary'] ?? '—'),
        (string) ($first['source'] ?? '—'),
        implode('/', $expected),
        $position === null ? 'absente' : (string) $position
    );
}

printf("\n%d cas, %d échec(s)\n", count($cases), $failures);
exit($failures === 0 ? 0 : 1);
