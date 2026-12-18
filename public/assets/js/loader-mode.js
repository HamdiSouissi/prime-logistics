// Choix du chargeur avant le premier rendu : complet si l'utilisateur n'est pas connecté,
// simple (petit indicateur) une fois connecté. Le drapeau est posé par auth.js.
try {
  if (localStorage.getItem('pl-session-active') === '1') {
    document.getElementById('app-loader')?.classList.add('app-loader--simple');
  }
} catch { /* stockage indisponible : chargeur complet */ }
