<?php
declare(strict_types=1);

namespace PrimeLogistics\Support;

use PrimeLogistics\Config;

/**
 * Envoi d'e-mails en SMTP natif (TLS, authentification), texte + HTML, pièces jointes.
 * Sans configuration : en local le message est écrit dans storage/logs/mails/,
 * en production l'échec est journalisé. Jamais de code, de lien ni de mot de passe
 * dans les journaux.
 */
final class Mailer
{
    public function __construct(private readonly array $config, private readonly bool $production, private readonly string $racine, private readonly string $repondreA = '')
    {
    }

    public static function depuisConfig(): self
    {
        return new self(
            (array) Config::get('mail', []),
            (string) Config::get('app.env', 'dev') === 'prod',
            dirname(__DIR__, 2),
            (string) Config::get('legal.contact', 'contact@primevisionsolutions.fr')
        );
    }

    public function configure(): bool
    {
        return trim((string) ($this->config['hote'] ?? '')) !== '';
    }

    /**
     * Vrai si le message est parti (ou a été écrit dans le dossier local en développement).
     *
     * @param list<array{nom: string, type: string, contenu: string}> $pieces
     */
    public function envoyer(string $destinataire, string $sujet, string $texte, string $html, array $pieces = []): bool
    {
        $destinataire = trim($destinataire);
        if (!self::adresseSure($destinataire)) {
            return false;
        }
        $sujet = self::ligne($sujet);
        $expediteur = self::ligne((string) ($this->config['expediteur'] ?? 'ne-pas-repondre@localhost'));
        $nom = self::ligne((string) ($this->config['nom_expediteur'] ?? 'Prime Logistics'));
        $message = $this->composer($expediteur, $nom, $destinataire, $sujet, $texte, $html, $pieces);

        try {
            if (!$this->configure()) {
                if ($this->production) {
                    $this->journal('Envoi d’e-mail impossible : SMTP non configuré.');

                    return false;
                }
                $dossier = $this->racine . '/storage/logs/mails';
                if (!is_dir($dossier) && !mkdir($dossier, 0775, true) && !is_dir($dossier)) {
                    return false;
                }

                return file_put_contents($dossier . '/' . date('Ymd-His') . '-' . bin2hex(random_bytes(4)) . '.eml', $message) !== false;
            }
            $this->smtp($expediteur, $destinataire, $message);

            return true;
        } catch (\Throwable $erreur) {
            // Le message d'erreur SMTP ne contient ni le corps ni les identifiants.
            $this->journal('Envoi d’e-mail en échec : ' . $erreur->getMessage());

            return false;
        }
    }

    private function journal(string $message): void
    {
        (new Logger($this->racine . '/storage/logs'))->log('error', $message);
    }

    /** Adresse unique, sans caractère qui permettrait d’ajouter un en-tête ou un second destinataire. */
    private static function adresseSure(string $adresse): bool
    {
        return filter_var($adresse, FILTER_VALIDATE_EMAIL) !== false && preg_match('/[\r\n\0<>,;]/', $adresse) !== 1;
    }

    /** Une seule ligne : empêche toute injection d'en-tête. */
    private static function ligne(string $valeur): string
    {
        return trim((string) preg_replace('/[\r\n\0]+/', ' ', $valeur));
    }

    private static function entete(string $valeur): string
    {
        return preg_match('/[^\x20-\x7E]/', $valeur) === 1
            ? mb_encode_mimeheader($valeur, 'UTF-8', 'B', "\r\n")
            : $valeur;
    }

    private function composer(string $de, string $nom, string $a, string $sujet, string $texte, string $html, array $pieces): string
    {
        $domaine = substr((string) strrchr($de, '@'), 1) ?: 'localhost';
        $alternative = 'alt-' . bin2hex(random_bytes(12));
        $corps = "--$alternative\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($texte))
            . "--$alternative\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
            . chunk_split(base64_encode($html))
            . "--$alternative--\r\n";
        $type = "multipart/alternative; boundary=\"$alternative\"";
        if ($pieces !== []) {
            $mixte = 'mix-' . bin2hex(random_bytes(12));
            $ensemble = "--$mixte\r\nContent-Type: $type\r\n\r\n" . $corps;
            foreach ($pieces as $piece) {
                $fichier = str_replace('"', '', self::ligne($piece['nom']));
                $ensemble .= "--$mixte\r\nContent-Type: " . self::ligne($piece['type']) . "; name=\"$fichier\"\r\n"
                    . "Content-Disposition: attachment; filename=\"$fichier\"\r\nContent-Transfer-Encoding: base64\r\n\r\n"
                    . chunk_split(base64_encode($piece['contenu']));
            }
            $corps = $ensemble . "--$mixte--\r\n";
            $type = "multipart/mixed; boundary=\"$mixte\"";
        }

        return 'Date: ' . date(DATE_RFC2822) . "\r\n"
            . 'From: ' . self::entete($nom) . " <$de>\r\n"
            . "To: <$a>\r\n"
            . (self::adresseSure($this->repondreA) ? "Reply-To: <{$this->repondreA}>\r\n" : '')
            . 'Subject: ' . self::entete($sujet) . "\r\n"
            . 'Message-ID: <' . bin2hex(random_bytes(16)) . "@$domaine>\r\n"
            . "MIME-Version: 1.0\r\nContent-Type: $type\r\n\r\n"
            . $corps;
    }

    private function smtp(string $de, string $a, string $message): void
    {
        $hote = trim((string) $this->config['hote']);
        $port = (int) ($this->config['port'] ?? 587);
        $securite = strtolower((string) ($this->config['securite'] ?? 'starttls'));
        $delai = max(3, (int) ($this->config['delai'] ?? 10));
        $flux = @stream_socket_client(
            ($securite === 'tls' ? 'ssl://' : 'tcp://') . $hote . ':' . $port,
            $code,
            $erreur,
            $delai
        );
        if ($flux === false) {
            throw new \RuntimeException('Connexion au serveur SMTP impossible.');
        }
        stream_set_timeout($flux, $delai);
        try {
            $this->attendre($flux, [220]);
            $nomLocal = 'primelogistics.local';
            $this->commande($flux, "EHLO $nomLocal", [250]);
            if ($securite === 'starttls') {
                $this->commande($flux, 'STARTTLS', [220]);
                if (stream_socket_enable_crypto($flux, true, STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT | STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT) !== true) {
                    throw new \RuntimeException('Chiffrement TLS refusé.');
                }
                $this->commande($flux, "EHLO $nomLocal", [250]);
            }
            $utilisateur = (string) ($this->config['utilisateur'] ?? '');
            if ($utilisateur !== '') {
                $this->commande($flux, 'AUTH LOGIN', [334]);
                $this->commande($flux, base64_encode($utilisateur), [334]);
                $this->commande($flux, base64_encode((string) ($this->config['mot_de_passe'] ?? '')), [235]);
            }
            $this->commande($flux, "MAIL FROM:<$de>", [250]);
            $this->commande($flux, "RCPT TO:<$a>", [250, 251]);
            $this->commande($flux, 'DATA', [354]);
            // Point en début de ligne doublé (RFC 5321).
            $this->commande($flux, preg_replace('/^\./m', '..', rtrim($message, "\r\n")) . "\r\n.", [250]);
            fwrite($flux, "QUIT\r\n");
        } finally {
            fclose($flux);
        }
    }

    private function commande($flux, string $ligne, array $attendus): void
    {
        if (fwrite($flux, $ligne . "\r\n") === false) {
            throw new \RuntimeException('Connexion SMTP interrompue.');
        }
        $this->attendre($flux, $attendus);
    }

    private function attendre($flux, array $attendus): void
    {
        do {
            $reponse = fgets($flux, 1024);
            if ($reponse === false) {
                throw new \RuntimeException('Le serveur SMTP ne répond pas.');
            }
        } while (isset($reponse[3]) && $reponse[3] === '-');
        $code = (int) substr($reponse, 0, 3);
        if (!in_array($code, $attendus, true)) {
            throw new \RuntimeException('Réponse SMTP inattendue (code ' . $code . ').');
        }
    }
}
