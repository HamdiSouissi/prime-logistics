<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

use RuntimeException;

/** Client cURL minimal pour les services externes, sans journalisation d'URL (clés API). */
final class HttpClient implements HttpClientInterface
{
    /** @return array{status: int, body: string, headers: array<string, string>} */
    public function get(string $url, array $headers = [], int $timeout = 10): array
    {
        return $this->request('GET', $url, null, $headers, $timeout);
    }

    /** @return array{status: int, body: string, headers: array<string, string>} */
    public function post(string $url, string $body, array $headers = [], int $timeout = 10): array
    {
        return $this->request('POST', $url, $body, $headers, $timeout);
    }

    /** @return array{status: int, body: string, headers: array<string, string>} */
    public function supprimer(string $url, array $headers = [], int $timeout = 10): array
    {
        return $this->request('DELETE', $url, null, $headers, $timeout);
    }

    /** Exécute l'appel avec vérification TLS et délai d'attente borné. */
    private function request(
        string $method,
        string $url,
        ?string $body,
        array $headers,
        int $timeout
    ): array {
        if (!function_exists('curl_init')) {
            throw new RuntimeException('Extension PHP cURL indisponible sur le serveur.');
        }
        $handle = curl_init($url);
        if ($handle === false) {
            throw new RuntimeException('Appel sortant impossible (initialisation cURL).');
        }

        $responseHeaders = [];
        $options = [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => max(1, $timeout),
            CURLOPT_CONNECTTIMEOUT => max(1, min(5, $timeout)),
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_HTTPHEADER => array_values($headers),
            CURLOPT_HEADERFUNCTION => static function (
                \CurlHandle $curl,
                string $header
            ) use (&$responseHeaders): int {
                $length = strlen($header);
                $parts = explode(':', $header, 2);
                if (count($parts) === 2) {
                    $responseHeaders[strtolower(trim($parts[0]))] = trim($parts[1]);
                }
                return $length;
            },
        ];

        if ($body !== null) {
            $options[CURLOPT_POSTFIELDS] = $body;
        }

        curl_setopt_array($handle, $options);
        $responseBody = curl_exec($handle);
        $error = curl_error($handle);
        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);

        if ($responseBody === false || $error !== '') {
            throw new RuntimeException($error !== '' ? 'Erreur réseau sortant : ' . $error : 'Appel sortant impossible.');
        }

        return ['status' => $status, 'body' => $responseBody, 'headers' => $responseHeaders];
    }
}
