<?php
declare(strict_types=1);

use PrimeLogistics\Config;
use PrimeLogistics\Http\Response;
use PrimeLogistics\Support\PagePublique;

require __DIR__ . '/../src/bootstrap.php';

Response::applySecurityHeaders();
header('Cache-Control: no-cache');

$v = PagePublique::version();
$legal = PagePublique::legal();
$e = [PagePublique::class, 'e'];
$ouverte = Config::get('inscription.ouverte', false) === true;
?>
<!doctype html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>Créer un compte entreprise — Prime Logistics</title>
    <?= PagePublique::partage('inscription', 'Prime Logistics', 'Créez le compte de votre entreprise et planifiez vos tournées de livraison.') ?>
    <link rel="icon" type="image/svg+xml" href="assets/brand/prime-icon.svg">
    <link rel="stylesheet" href="assets/css/public.css?v=<?= $e($v) ?>">
</head>
<body>
<?php if (!$ouverte): ?>
<div class="in-root in-root--simple">
    <main class="in-pad">
        <div class="in-top"><img class="in-logo" src="assets/brand/prime-logo.svg" alt="Prime Logistics"><a href="./">J'ai déjà un compte</a></div>
        <div class="in-body">
            <h1 class="in-h">Les inscriptions ouvrent bientôt.</h1>
            <p class="in-sub">Écrivez-nous : <a href="mailto:<?= $e($legal['contact']) ?>"><?= $e($legal['contact']) ?></a></p>
        </div>
        <?= PagePublique::liensLegaux() ?>
    </main>
</div>
<?php else: ?>
<div class="in-root">
<main class="in-pad">
    <div class="in-top"><img class="in-logo" src="assets/brand/prime-logo.svg" alt="Prime Logistics"><a href="./">J'ai déjà un compte</a></div>

    <svg class="in-mini" id="mini" role="img" aria-label="Étape 1 sur 4" viewBox="0 0 350 40">
        <path d="M12 20H338" stroke="#D5D9DE" stroke-width="4" stroke-linecap="round"></path>
        <path class="in-line" id="mini-line" d="M12 20H338" pathLength="1" stroke="#E5202E" stroke-width="4" fill="none" stroke-dasharray="1" stroke-dashoffset="1"></path>
        <?php for ($k = 0; $k < 5; $k++): ?>
            <circle class="mini-stop" cx="<?= 12 + $k * 81.5 ?>" cy="20" r="7" fill="#FFFFFF" stroke="#8E949B" stroke-width="3"></circle>
        <?php endfor; ?>
    </svg>

    <form class="in-body" id="form" novalidate>
        <section data-step="1">
            <h1 class="in-h" tabindex="-1">Quelle est votre entreprise ?</h1>
            <p class="in-sub">Entrez votre SIREN, nous remplissons le reste.</p>
            <div class="in-col">
                <div><label class="in-label" for="siren">Numéro SIREN</label><input id="siren" class="in-f in-f--siren" inputmode="numeric" maxlength="11" placeholder="9 chiffres" autocomplete="off"></div>
                <div class="in-found" id="found" hidden>
                    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="16" fill="#141414"></circle><path d="m9.500 16.500 4.300 4.300 8.700-9.300" fill="none" stroke="#FFF" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"></path></svg>
                    <div><strong>Entreprise trouvée</strong><span>Vérifiez les informations, puis continuez.</span></div>
                </div>
                <div><label class="in-label" for="nom">Nom de l'entreprise</label><input id="nom" class="in-f" maxlength="120" autocomplete="organization"></div>
                <div><label class="in-label" for="adresse">Adresse du siège</label><input id="adresse" class="in-f" maxlength="200" autocomplete="street-address"></div>
            </div>
        </section>

        <section data-step="2" hidden>
            <h1 class="in-h" tabindex="-1">D'où partent vos camions ?</h1>
            <p class="in-sub">Le dépôt sert de départ à toutes vos tournées.</p>
            <div class="in-col">
                <label class="in-check"><input type="checkbox" id="meme" checked>Le dépôt est à l'adresse du siège</label>
                <div id="depot-bloc" hidden>
                    <label class="in-label" for="depot">Adresse du dépôt</label>
                    <input id="depot" class="in-f" placeholder="Numéro, rue, ville" maxlength="200" autocomplete="off">
                    <ul class="in-suggest" id="suggestions" hidden></ul>
                </div>
                <div class="in-count">
                    <div><strong>Chauffeurs</strong><small>L'essai en accepte 3.</small></div>
                    <div class="in-step"><button type="button" id="moins" aria-label="Un chauffeur de moins">−</button><output id="nombre" aria-live="polite">3</output><button type="button" id="plus" aria-label="Un chauffeur de plus">+</button></div>
                </div>
                <div>
                    <div class="in-label" id="liv">Vous livrez surtout</div>
                    <div class="in-kinds" role="group" aria-labelledby="liv">
                        <button type="button" data-kind="magasins" aria-pressed="true">Des magasins</button>
                        <button type="button" data-kind="boutiques" aria-pressed="false">Des boutiques et restaurants</button>
                        <button type="button" data-kind="les_deux" aria-pressed="false">Les deux</button>
                    </div>
                </div>
            </div>
        </section>

        <section data-step="3" hidden>
            <h1 class="in-h" tabindex="-1">Créez votre accès.</h1>
            <p class="in-sub">Vous serez l'administrateur. Vous inviterez votre équipe ensuite.</p>
            <div class="in-col">
                <div class="in-two">
                    <div><label class="in-label" for="contact">Prénom et nom</label><input id="contact" class="in-f" maxlength="120" autocomplete="name"></div>
                    <div><label class="in-label" for="telephone">Téléphone</label><input id="telephone" class="in-f" type="tel" maxlength="40" placeholder="Facultatif" autocomplete="tel"></div>
                </div>
                <div><label class="in-label" for="email">E-mail professionnel</label><input id="email" class="in-f" type="email" maxlength="190" autocomplete="email"></div>
                <div><label class="in-label" for="mdp">Mot de passe</label><input id="mdp" class="in-f" type="password" maxlength="72" autocomplete="new-password" aria-describedby="mdpa"><div class="in-hint" id="mdpa">Encore 10 caractères.</div></div>
                <label class="in-check in-check--top"><input type="checkbox" id="cgv"><span>J'accepte les <a href="<?= $e($legal['cgv']) ?>" target="_blank" rel="noopener">conditions générales de vente et d'utilisation</a> et la <a href="<?= $e($legal['confidentialite']) ?>" target="_blank" rel="noopener">politique de confidentialité</a>.</span></label>
                <div class="in-trap" aria-hidden="true"><label for="site_web">Site web</label><input id="site_web" tabindex="-1" autocomplete="off"></div>
            </div>
        </section>

        <section data-step="4" hidden>
            <h1 class="in-h" tabindex="-1">Entrez le code reçu par e-mail.</h1>
            <p class="in-sub">Envoyé à <strong id="envoye-a"></strong>. Il est valable 15 minutes.</p>
            <label class="in-label" for="code">Code à 6 chiffres</label>
            <input id="code" class="in-f in-f--code" inputmode="numeric" autocomplete="one-time-code" maxlength="6">
            <div class="in-links"><button type="button" class="in-link" id="renvoyer">Renvoyer le code</button><button type="button" class="in-link" id="changer">Changer d'adresse e-mail</button></div>
        </section>

        <section data-step="5" hidden>
            <h1 class="in-h" tabindex="-1">Votre essai a commencé.</h1>
            <div class="in-big">14 jours</div>
            <p class="in-until" id="jusque"></p>
            <div class="in-limits"><div><span>Chauffeurs</span><strong>3</strong></div><div><span>Tournées</span><strong>30</strong></div><div><span>Points de livraison</span><strong>200</strong></div></div>
        </section>

        <p class="in-error" id="erreur" role="alert" hidden></p>
    </form>

    <div class="in-foot">
        <button type="button" class="in-b in-no" id="retour" hidden>Retour</button>
        <span class="in-stepno" id="numero">Étape 1 sur 4</span>
        <button type="submit" form="form" class="in-b in-go" id="suite">Continuer</button>
        <a class="in-b in-go in-go--full" id="ouvrir" href="./" hidden>Ouvrir Prime Logistics</a>
    </div>
    <?= PagePublique::liensLegaux() ?>
</main>

<aside class="in-map" aria-label="Votre progression">
    <svg id="carte" role="img" aria-label="Étape 1 sur 4" viewBox="0 0 640 900" preserveAspectRatio="xMidYMid slice">
        <path d="M-20 690C120 640 150 560 330 560S560 420 680 330" fill="none" stroke="#E3E7EB" stroke-width="64"></path>
        <path d="M60 0V900M300 0V900M560 0V900M0 90H640M0 240H640M0 390H640M0 545H640M0 830H640" fill="none" stroke="#FFFFFF" stroke-width="2.500"></path>
        <path d="M170 0V900M430 0V900M0 170H640M0 310H640M0 470H640M0 620H640M300 620V900M0 750H640" fill="none" stroke="#FFFFFF" stroke-width="9"></path>
        <path d="M170 170H430V310H170V470H430V620H300V750" fill="none" stroke="#A9AFB6" stroke-width="3" stroke-dasharray="2 9" stroke-linecap="round" stroke-linejoin="round"></path>
        <path class="in-line" id="trace" d="M170 170H430V310H170V470H430V620H300V750" pathLength="1" fill="none" stroke="#E5202E" stroke-width="7" stroke-linejoin="round" stroke-dasharray="1" stroke-dashoffset="1"></path>
        <?php
        $etapes = [[170, 170, 150, 122, 'Entreprise'], [430, 310, 462, 304, 'Dépôt'], [170, 470, 150, 518, 'Votre accès'], [430, 620, 462, 614, 'E-mail'], [300, 750, 338, 745, 'Essai ouvert']];
        foreach ($etapes as $k => [$x, $y, $tx, $ty, $titre]): ?>
            <g class="arret">
                <circle cx="<?= $x ?>" cy="<?= $y ?>" r="17" fill="#FFFFFF" stroke="#141414" stroke-width="3"></circle>
                <text class="arret-n" x="<?= $x ?>" y="<?= $y + 5 ?>" text-anchor="middle" font-size="15" font-weight="600" fill="#141414"><?= $k + 1 ?></text>
                <text x="<?= $tx ?>" y="<?= $ty ?>" font-size="19" font-weight="600" fill="#141414"><?= $e($titre) ?></text>
                <text class="arret-d" x="<?= $tx ?>" y="<?= $ty + 23 ?>" font-size="16" fill="#4A4F55"></text>
            </g>
        <?php endforeach; ?>
        <g class="in-truck" id="camion"><rect x="-19" y="-13" width="38" height="26" rx="8" fill="#141414"></rect><path d="M-10-5H2V5H-10ZM2-2H7L10 2V5H2Z" fill="#FFFFFF"></path></g>
    </svg>
</aside>
</div>
<script type="module" src="assets/js/public/inscription.js?v=<?= $e($v) ?>"></script>
<?php endif; ?>
</body>
</html>
