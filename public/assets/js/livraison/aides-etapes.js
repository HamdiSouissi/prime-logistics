// V1.4 — Textes d'aide affichés sous la barre des étapes (chauffeur).
const AIDES = {
  chargement_depot: {
    CH: 'Comptez les cagettes trouvées pour chaque point, puis prenez les 3 photos : température du camion, cagettes chargées et plaque. Tout est obligatoire avant de partir.',
  },
  produits_frais_magasin: {
    A: 'Avant d’ouvrir les portes, photographiez le thermomètre du camion. Saisissez la température si elle est lisible.',
    B: 'Retirez les produits périmés de la vitrine. Prenez les photos demandées, puis scannez ou recherchez chaque produit retiré et indiquez sa quantité.',
    C: 'Rangez les produits livrés et photographiez la vitrine. Vérifiez ensuite le bon de livraison : si une quantité ne correspond pas, corrigez-la et choisissez le motif.',
    D: 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
  },
  chargement_colis: {
    CH: 'Scannez chaque colis en le chargeant, en commençant par le dernier arrêt. Marquez manquants ceux que vous ne trouvez pas.',
  },
  colis_professionnel: {
    A: 'Scannez chaque colis remis. Touchez un colis pour signaler un refus, un colis abîmé ou un retour.',
    B: 'Indiquez où vous laissez les colis. Si c’est un lieu sûr, précisez l’endroit et photographiez le dépôt.',
    C: 'Vérifiez le résumé. Si quelqu’un reçoit les colis, saisissez son nom puis faites-le signer.',
  },
  colis_particulier: {
    A: 'Scannez chaque colis remis. Touchez un colis pour signaler un refus, un colis abîmé ou un retour.',
    B: 'Indiquez à qui ou où vous laissez les colis. Photographiez le dépôt quand personne ne le reçoit.',
    C: 'Vérifiez le résumé. Si quelqu’un reçoit les colis, saisissez son nom puis faites-le signer.',
  },
  depose_boutique: {
    A: 'Avant d’ouvrir les portes, photographiez le thermomètre du camion. Saisissez la température si elle est lisible.',
    B: 'Déposez les cartons et photographiez-les. Vérifiez ensuite le bon de livraison : si une quantité ne correspond pas, corrigez-la et choisissez le motif.',
    C: 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
  },
};

const PAR_REGLE = {
  ouverture: 'Première étape : faites-la avant les autres.',
  groupe_libre: 'Vous pouvez faire cette étape dans l’ordre de votre choix.',
  sequence: 'Faites cette étape dans l’ordre indiqué.',
  cloture: 'Relisez le résumé avec le responsable, saisissez son nom puis faites-le signer. Après la signature, la livraison ne peut plus être modifiée.',
};

/** Texte d'aide d'une étape : `etape.aide` du protocole s'il existe, sinon le texte prévu, sinon celui de sa règle. */
export function aideEtape(codeProtocole, etape) {
  if (!etape) return '';
  if (typeof etape.aide === 'string' && etape.aide.trim() !== '') return etape.aide.trim();
  if (AIDES[codeProtocole]?.[etape.code]) return AIDES[codeProtocole][etape.code];
  // Aucune aide automatique qui parle de signature quand il n'y en a pas dans la clôture.
  if (etape.regle === 'cloture' && !(etape.actions || []).some((a) => a.bloc === 'signature')) return '';
  if (etape.regle === 'cloture' && String(codeProtocole || '').startsWith('personnalise_')) {
    const actNom = (etape.actions || []).find((a) => a.bloc === 'texte' && a.role === 'nom');
    const libNom = String(actNom?.libelle ?? '').trim();
    return libNom
      ? `Relisez le résumé, saisissez « ${libNom} » puis faites signer. Après la signature, la livraison ne peut plus être modifiée.`
      : 'Relisez le résumé, saisissez le nom puis faites signer. Après la signature, la livraison ne peut plus être modifiée.';
  }
  return PAR_REGLE[etape.regle] ?? '';
}
