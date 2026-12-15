# TVA des devis

Le choix **TVA du devis** est enregistré dans le dossier (`vatExempt`). Les dossiers
existants restent à 20 %. Le pays et la langue ne déclenchent aucune exonération.

| Choix              | Taux  | Code dans la société Sage Yeti |
| ------------------ | ----- | ------------------------------ |
| TVA 20 %           | 20,00 | `5`                            |
| Sans TVA / exonéré | 0,00  | `0`                            |

L’offre mail française ou anglaise et son PDF utilisent ce même choix, y compris
pour le prototype. Les prix HT et les marges ne sont pas modifiés par la TVA.

## Adaptation du modèle Sage avant utilisation

Le fichier tabulé Windows-1252 contient désormais **17 colonnes**. Les 16 colonnes
existantes conservent leurs positions et leurs significations. En particulier :

- colonne 12 : **Taux TVA**, valeur `20.00` ou `0.00` ;
- colonne 17 : **Code TVA**, texte `5` ou `0` sur chaque ligne facturable.

Le sélecteur de l’import **Pièces** de Sage 50 Données Mobiles propose **Lg Tx TVA**,
mais aucune destination distincte pour le code TVA. Le modèle **YetiQuote - Devis**
conserve donc la colonne 12 reliée à **Lg Tx TVA**, sans formule ni valeur par défaut.
La colonne 17 est informative et n’est pas associée : ne pas lui créer de rubrique
sans destination et ne pas envoyer le code `5` comme s’il s’agissait d’un taux de 5 %.
Les lignes d’en-tête et les commentaires laissent le code TVA vide.

La documentation de l’[import des pièces commerciales Sage](https://sage50c.online-help.sage.fr/quel-est-le-format-dimportation-des-pieces-commerciales/)
confirme que la taxe des lignes est importée par son taux. Les codes `0` et `5`
sont les correspondances indiquées pour la société Yeti.

Avant déploiement, vérifier ce paramétrage avec **Contrôler uniquement**, puis
valider sur des devis de test les deux cas (code 0 et code 5). Les tests du dépôt
valident le fichier produit ; ils ne remplacent pas cette recette dans Sage.

## Vérifications du dépôt

`node scripts/check-margin-tax.mjs` couvre les marges globales, les exceptions
individuelles, les trois modèles, les offres françaises et anglaises et les
codes TVA du fichier Sage. `node scripts/check-sage-selection.mjs` conserve les
contrôles de sélection, de regroupement et de précision des montants.
