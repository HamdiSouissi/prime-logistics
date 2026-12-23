// Choix du chargeur avant le premier rendu : complet si l'utilisateur n'est pas connecté,
// rapide (icône seule) une fois connecté. Le drapeau est posé par auth.js.
{
  const chargeur = document.getElementById('app-loader');
  // La scène du chargeur complet est dessinée pour 390 × 844 : on l'adapte à l'écran sans saut au démarrage.
  chargeur?.style.setProperty('--pl-echelle', String(
    Math.min(1.3, Math.max(0.72, Math.min(window.innerWidth / 390, window.innerHeight / 844))),
  ));
  try {
    if (localStorage.getItem('pl-session-active') === '1') {
      chargeur?.classList.add('app-loader--simple');
    }
  } catch { /* stockage indisponible : chargeur complet */ }
}
