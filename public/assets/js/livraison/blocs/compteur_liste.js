// Bloc « compteur_liste » : contenants consignés livrés et repris.

export default {
  type: 'compteur_liste',

  satisfait(action, reponse) {
    if (reponse?.aucun === true) return true;
    return Object.values(reponse?.lignes ?? {}).some((l) => Number(l?.livre) > 0 || Number(l?.repris) > 0);
  },
};
