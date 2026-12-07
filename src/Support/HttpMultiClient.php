<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

use RuntimeException;

/** Exécute plusieurs GET en parallèle avec vérification TLS et délai borné. */
final class HttpMultiClient implements HttpMultiClientInterface
{
    /** @inheritDoc */
    public function getMany(array $requests): array
    {
        if ($requests === []) {
            return [];
        }

        $multi = curl_multi_init();
        if ($multi === false) {
            throw new RuntimeException('Appels parallèles impossibles.');
        }

        /** @var array<string, \CurlHandle> $handles */
        $handles = [];
        try {
            foreach ($requests as $key => $request) {
                $handle = curl_init((string) $request['url']);
                if ($handle === false) {
                    throw new RuntimeException('Appel parallèle impossible.');
                }
                $timeout = max(1, (int) ($request['timeout'] ?? 10));
                curl_setopt_array($handle, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_TIMEOUT => $timeout,
                    CURLOPT_CONNECTTIMEOUT => max(1, min(5, $timeout)),
                    CURLOPT_SSL_VERIFYPEER => true,
                    CURLOPT_SSL_VERIFYHOST => 2,
                    CURLOPT_FOLLOWLOCATION => false,
                    CURLOPT_HTTPHEADER => array_values((array) ($request['headers'] ?? [])),
                ]);
                curl_multi_add_handle($multi, $handle);
                $handles[(string) $key] = $handle;
            }

            $running = 0;
            do {
                $status = curl_multi_exec($multi, $running);
                if ($status !== CURLM_OK) {
                    throw new RuntimeException('Exécution parallèle impossible.');
                }
                if ($running > 0) {
                    curl_multi_select($multi, 1.0);
                }
            } while ($running > 0);

            $responses = [];
            foreach ($handles as $key => $handle) {
                $body = curl_multi_getcontent($handle);
                $error = curl_error($handle);
                $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
                $responses[$key] = [
                    'status' => $error === '' ? $status : 0,
                    'body' => $error === '' && is_string($body) ? $body : '',
                ];
            }

            return $responses;
        } finally {
            foreach ($handles as $handle) {
                curl_multi_remove_handle($multi, $handle);
            }
            curl_multi_close($multi);
        }
    }

    /**
     * Exécute plusieurs POST en parallèle avec vérification TLS et délai borné.
     *
     * @param array<string, array{url: string, headers: list<string>, body: string, timeout: int}> $requests
     * @return array<string, array{status: int, body: string}>
     */
    public function postMany(array $requests): array
    {
        if ($requests === []) {
            return [];
        }

        $multi = curl_multi_init();
        if ($multi === false) {
            throw new RuntimeException('Appels parallèles impossibles.');
        }

        /** @var array<string, \CurlHandle> $handles */
        $handles = [];
        try {
            foreach ($requests as $key => $request) {
                $handle = curl_init((string) $request['url']);
                if ($handle === false) {
                    throw new RuntimeException('Appel parallèle impossible.');
                }
                $timeout = max(1, (int) ($request['timeout'] ?? 5));
                curl_setopt_array($handle, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_POST => true,
                    CURLOPT_POSTFIELDS => (string) ($request['body'] ?? ''),
                    CURLOPT_TIMEOUT => $timeout,
                    CURLOPT_CONNECTTIMEOUT => max(1, min(5, $timeout)),
                    CURLOPT_SSL_VERIFYPEER => true,
                    CURLOPT_SSL_VERIFYHOST => 2,
                    CURLOPT_FOLLOWLOCATION => false,
                    CURLOPT_HTTPHEADER => array_values((array) ($request['headers'] ?? [])),
                ]);
                curl_multi_add_handle($multi, $handle);
                $handles[(string) $key] = $handle;
            }

            $running = 0;
            do {
                $status = curl_multi_exec($multi, $running);
                if ($status !== CURLM_OK) {
                    throw new RuntimeException('Exécution parallèle impossible.');
                }
                if ($running > 0) {
                    curl_multi_select($multi, 1.0);
                }
            } while ($running > 0);

            $responses = [];
            foreach ($handles as $key => $handle) {
                $body = curl_multi_getcontent($handle);
                $error = curl_error($handle);
                $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
                $responses[$key] = [
                    'status' => $error === '' ? $status : 0,
                    'body' => $error === '' && is_string($body) ? $body : '',
                ];
            }

            return $responses;
        } finally {
            foreach ($handles as $handle) {
                curl_multi_remove_handle($multi, $handle);
            }
            curl_multi_close($multi);
        }
    }
}
