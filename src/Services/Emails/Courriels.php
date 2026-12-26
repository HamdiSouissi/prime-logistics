<?php
declare(strict_types=1);

namespace PrimeLogistics\Services\Emails;

use PrimeLogistics\Config;
use PrimeLogistics\Services\Comptes\LiensMdp;
use PrimeLogistics\Support\Logger;
use PrimeLogistics\Support\Mailer;

/**
 * Les e-mails de l'application, tous sur le même gabarit (maquette Email.dc.html).
 * À appeler APRÈS la validation en base : un échec d'envoi n'annule rien.
 * Aucun mot de passe n'est jamais écrit dans un e-mail.
 */
final class Courriels
{
    private const ROLES = [
        'admin' => 'Administrateur',
        'dispatcher' => 'Dispatcher',
        'chauffeur' => 'Chauffeur',
        'preparateur' => 'Préparateur',
    ];

    public function __construct(private readonly \PDO $pdo, private readonly ?Mailer $mailer = null)
    {
    }

    /** Adresse publique de l'application ; jamais tirée de l'en-tête Host (liens de mot de passe). */
    public static function urlApplication(): string
    {
        $url = trim((string) Config::get('app.public_url', ''));
        if ($url === '') {
            $origines = (array) Config::get('app.allowed_origins', []);
            $url = (string) ($origines[0] ?? 'http://localhost');
            if ((string) Config::get('app.env', 'dev') === 'prod') {
                (new Logger(dirname(__DIR__, 3) . '/storage/logs'))
                    ->log('warning', 'app.public_url est vide : liens des e-mails basés sur allowed_origins.');
            }
        }

        return rtrim($url, '/');
    }

    public static function role(string $role): string
    {
        return self::ROLES[$role] ?? $role;
    }

    public static function date(string $valeur): string
    {
        $mois = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
        $d = new \DateTimeImmutable($valeur);
        $jour = (int) $d->format('j');

        return ($jour === 1 ? '1er' : (string) $jour) . ' ' . $mois[(int) $d->format('n') - 1] . ' ' . $d->format('Y');
    }

    /** Administrateurs actifs d'une entreprise. @return list<array{id: string, nom: string, email: string}> */
    public function admins(string $entrepriseId): array
    {
        $statement = $this->pdo->prepare(
            "SELECT id, nom, email FROM utilisateurs WHERE entreprise_id = ? AND role = 'admin' AND actif = 1"
        );
        $statement->execute([$entrepriseId]);

        return $statement->fetchAll(\PDO::FETCH_ASSOC);
    }

    /**
     * Gabarit unique.
     *
     * @param list<array{0: string, 1: string}> $lignes
     * @param list<array{nom: string, type: string, contenu: string}> $pieces
     */
    public function envoyer(
        string $a,
        string $sujet,
        string $titre,
        string $phrase,
        array $lignes = [],
        string $bouton = 'Ouvrir Prime Logistics',
        ?string $lien = null,
        string $note = '',
        array $pieces = []
    ): bool {
        $base = self::urlApplication();
        $lien ??= $base . '/';
        $e = static fn (string $v): string => htmlspecialchars($v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $police = "font-family:'Hanken Grotesk',Arial,sans-serif";

        $rangs = '';
        foreach ($lignes as [$gauche, $droite]) {
            $rangs .= '<tr><td style="padding:9px 0;border-bottom:1px solid #D9DADC;font-size:15px;color:#4A4F55">' . $e($gauche)
                . '</td><td align="right" style="padding:9px 0 9px 20px;border-bottom:1px solid #D9DADC;font-size:15px;font-weight:600;color:#141414">'
                . $e($droite) . '</td></tr>';
        }
        $tableau = $rangs === '' ? '' : '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            . 'style="border-top:1.5px solid #141414;margin:0 0 22px;border-collapse:collapse;' . $police . '">' . $rangs . '</table>';

        $html = '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'
            . $e($sujet) . '</title></head><body style="margin:0;background:#FFFFFF">'
            . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">'
            . '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;' . $police . ';color:#141414;font-size:16px;line-height:1.55">'
            . '<tr><td style="padding:36px 44px 28px;text-align:left">'
            . '<img src="' . $e($base . '/assets/brand/prime-logo-email.png') . '" width="116" height="40" alt="Prime Logistics" style="display:block;border:0">'
            . '<h1 style="margin:26px 0 12px;font-family:Jost,Arial,sans-serif;font-weight:400;font-size:32px;line-height:1.15;letter-spacing:-.02em">' . $e($titre) . '</h1>'
            . '<p style="margin:0 0 18px">' . $e($phrase) . '</p>'
            . $tableau
            . ($bouton !== '' ? '<a href="' . $e($lien) . '" style="display:inline-block;line-height:50px;padding:0 26px;border-radius:25px;background:#141414;color:#FFFFFF;text-decoration:none;font-weight:600">' . $e($bouton) . '</a>' : '')
            . ($note !== '' ? '<p style="margin:16px 0 0;font-size:14px;color:#4A4F55">' . $e($note) . '</p>' : '')
            . '<div style="margin-top:56px;padding-top:16px;border-top:1px solid #D9DADC;font-size:13px;color:#4A4F55">'
            . 'Une question ? contact@primevisionsolutions.fr<br>PRIME VISION SOLUTIONS, 25 rue de Ponthieu, 75008 Paris</div>'
            . '</td></tr></table></td></tr></table></body></html>';

        $texte = $titre . "\n\n" . $phrase . "\n\n";
        foreach ($lignes as [$gauche, $droite]) {
            $texte .= $gauche . ' : ' . $droite . "\n";
        }
        $texte .= ($bouton !== '' ? "\n" . $bouton . ' : ' . $lien . "\n" : '') . ($note !== '' ? "\n" . $note . "\n" : '')
            . "\nUne question ? contact@primevisionsolutions.fr\nPRIME VISION SOLUTIONS, 25 rue de Ponthieu, 75008 Paris\n";

        return ($this->mailer ?? Mailer::depuisConfig())->envoyer($a, $sujet, $texte, $html, $pieces);
    }

    /**
     * Nouveau compte : lien valable 7 jours. Forfait et durée seulement pour un administrateur.
     *
     * @param array{id: string, nom: string, email: string, role: string} $compte
     */
    public function invitation(array $compte, string $entreprise, ?string $forfait = null, ?string $duree = null): bool
    {
        $jeton = (new LiensMdp($this->pdo))->creer((string) $compte['id'], 'invitation');
        $lignes = [['Entreprise', $entreprise], ['Votre rôle', self::role((string) $compte['role'])]];
        if ($compte['role'] === 'admin' && $forfait !== null) {
            $lignes[] = ['Forfait', $forfait];
            $lignes[] = ['Durée', $duree ?? 'Illimitée'];
        }
        $prenom = explode(' ', trim((string) $compte['nom']))[0];

        return $this->envoyer(
            (string) $compte['email'],
            'Votre accès à Prime Logistics',
            'Bienvenue, ' . $prenom . '.',
            'Votre entreprise est prête. Choisissez votre mot de passe pour commencer.',
            $lignes,
            'Choisir mon mot de passe',
            self::urlApplication() . '/nouveau-mot-de-passe?jeton=' . $jeton,
            'Ce lien est valable 7 jours et ne sert qu’une fois.'
        );
    }

    /** Lien de mot de passe valable 1 heure (« oubli » ou « administration »). */
    public function motDePasse(string $utilisateurId, string $email, string $origine): bool
    {
        $jeton = (new LiensMdp($this->pdo))->creer($utilisateurId, $origine);

        return $this->envoyer(
            $email,
            'Choisissez un nouveau mot de passe',
            'Un nouveau mot de passe ?',
            $origine === 'administration'
                ? 'L’équipe Prime Logistics vous envoie ce lien pour retrouver votre compte.'
                : 'Voici le lien pour choisir un nouveau mot de passe.',
            [['Compte', $email], ['Lien valable', '1 heure']],
            'Changer mon mot de passe',
            self::urlApplication() . '/nouveau-mot-de-passe?jeton=' . $jeton,
            'Vous n’avez rien demandé ? Ignorez ce message : votre mot de passe actuel reste valable.'
        );
    }

    /** Code d'inscription à 6 chiffres. */
    public function codeInscription(string $email, string $code): bool
    {
        return $this->envoyer(
            $email,
            'Votre code Prime Logistics',
            'Votre code.',
            'Saisissez ce code sur la page d’inscription.',
            [['Code', $code], ['Valable', '15 minutes']],
            'Revenir à l’inscription',
            self::urlApplication() . '/inscription',
            'Vous n’avez rien demandé ? Ignorez ce message.'
        );
    }

    /** Même écran côté inscription, mais l'adresse a déjà un compte. */
    public function compteExistant(string $email): bool
    {
        return $this->envoyer(
            $email,
            'Vous avez déjà un compte',
            'Vous avez déjà un compte.',
            'Une inscription a été demandée avec cette adresse. Connectez-vous avec votre mot de passe habituel.',
            [['Compte', $email]],
            'Ouvrir Prime Logistics',
            null,
            'Mot de passe oublié ? Utilisez le lien sur l’écran de connexion.'
        );
    }
}
