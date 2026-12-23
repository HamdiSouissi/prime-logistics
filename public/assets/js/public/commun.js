// Pages publiques : appel de l'API sans session.

export async function appeler(action, corps = {}) {
  let reponse;
  try {
    reponse = await fetch(`api/?action=${encodeURIComponent(action)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'PrimeLogistics' },
      credentials: 'same-origin',
      body: JSON.stringify(corps),
    });
  } catch {
    throw new Error('Pas de réseau. Réessayez dans un instant.');
  }
  const contenu = await reponse.json().catch(() => null);
  if (!reponse.ok || contenu?.ok !== true) {
    const erreur = new Error(contenu?.error?.message ?? 'Erreur serveur, réessayez.');
    erreur.code = contenu?.error?.code ?? '';
    throw erreur;
  }
  return contenu.data ?? {};
}
