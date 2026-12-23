<?php
declare(strict_types=1);

use PrimeLogistics\Http\Response;
use PrimeLogistics\Support\PagePublique;

require __DIR__ . '/../src/bootstrap.php';

Response::applySecurityHeaders();
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');

$v = PagePublique::version();
$e = [PagePublique::class, 'e'];
?>
<!doctype html>
<html lang="fr">
<head>
    <meta charset="utf-8">
    <meta name="referrer" content="no-referrer">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <title>Nouveau mot de passe — Prime Logistics</title>
    <link rel="icon" type="image/svg+xml" href="assets/brand/prime-icon.svg">
    <link rel="stylesheet" href="assets/css/public.css?v=<?= $e($v) ?>">
</head>
<body>
<div class="in-root in-root--simple">
<main class="in-pad">
    <div class="in-top"><img class="in-logo" src="assets/brand/prime-logo.svg" alt="Prime Logistics"><a href="./">J'ai déjà un compte</a></div>
    <div class="in-body">
        <form id="form-mdp" novalidate hidden>
            <h1 class="in-h">Choisissez votre mot de passe.</h1>
            <p class="in-sub">Compte <strong id="compte"></strong></p>
            <div class="in-col">
                <div><label class="in-label" for="mdp">Mot de passe</label><input id="mdp" class="in-f" type="password" maxlength="72" autocomplete="new-password" aria-describedby="mdpa"><div class="in-hint" id="mdpa">Encore 10 caractères.</div></div>
                <button type="submit" class="in-b in-go" id="valider">Enregistrer</button>
            </div>
        </form>
        <form id="form-lien" novalidate hidden>
            <h1 class="in-h">Ce lien a expiré.</h1>
            <p class="in-sub">Entrez votre e-mail pour en recevoir un nouveau.</p>
            <div class="in-col">
                <div><label class="in-label" for="email">E-mail</label><input id="email" class="in-f" type="email" maxlength="190" autocomplete="email"></div>
                <button type="submit" class="in-b in-go" id="recevoir">Recevoir un lien</button>
            </div>
        </form>
        <section id="fini" hidden>
            <h1 class="in-h" id="fini-titre"></h1>
            <p class="in-sub" id="fini-texte"></p>
            <a class="in-b in-go" href="./">Ouvrir Prime Logistics</a>
        </section>
        <p class="in-error" id="erreur" role="alert" hidden></p>
    </div>
    <?= PagePublique::liensLegaux() ?>
</main>
</div>
<script type="module" src="assets/js/public/mot-de-passe.js?v=<?= $e($v) ?>"></script>
</body>
</html>
