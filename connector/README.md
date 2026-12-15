# Connecteur clients Sage 50

Ce connecteur Windows lit les fiches clients de Sage 50 via l'interface COM installée avec
Gestion Commerciale. Il ne modifie aucune donnée Sage. Il attend en arrière-plan sans ouvrir Sage.
Lorsqu'un utilisateur clique sur « Récupérer la fiche Sage » dans YetiQuote, il lit uniquement la
fiche demandée et renvoie l'instantané à YetiQuote par HTTPS.

Une fiche YetiQuote peut rester un simple prospect sans code Sage. Le code et la récupération Sage
peuvent être ajoutés plus tard, lorsque le prospect devient réellement client.

Les informations synchronisées sont les adresses de facturation et de livraison, les coordonnées,
le SIRET, le numéro de TVA, le mode et le délai de règlement, le contact et le représentant.
Quand la fiche Sage n'a aucun représentant, YetiQuote utilise **Yovan Nalovic** comme commercial par
défaut. Un représentant renseigné dans Sage reste toujours prioritaire.

## Installation

1. Déployer YetiQuote avec une variable serveur `SAGE_CONNECTOR_TOKEN` longue et aléatoire.
2. Ouvrir PowerShell avec le compte Windows qui utilisera le connecteur.
3. Exécuter `Install-YetiQuoteSageConnector.ps1` et saisir le même jeton lorsqu'il est demandé.

Le jeton est chiffré avec la protection Windows du compte courant. Le planificateur lance la version
32 bits de Windows PowerShell, nécessaire pour l'interface COM de Sage 50.

### Source locale ou Données Mobiles

`-SageDataFile` accepte un chemin local existant (fichier ou dossier `CDMDATA`) ou la
chaîne complète `!Srv!...` d'un alias Sage Données Mobiles. Une valeur explicite est
prioritaire. Sans ce paramètre, l'installateur recherche les alias `*.SgWgcAlias` (Windows-1252)
dans `Compléments utilisateur\Alias`, l'ancien chemin local et la source déjà installée.
Il ne choisit automatiquement qu'une source distincte et valide ; si plusieurs sources
sont possibles, indiquer explicitement celle de Yeti Factory. Une source distante n'est
validée que syntaxiquement à l'installation : la connexion réelle n'a lieu qu'à la demande.
Ne pas publier le contenu des alias ni le fichier `config.json`.

Le moteur clients COM (`97004`) est créé sur le document Sage ouvert, en local comme en
Données Mobiles. Aucune lecture de fiche n'a lieu tant qu'aucune demande n'est en attente.
L'export CSV Sage existant reste indépendant de cette récupération des fiches clients.
Le journal et YetiQuote indiquent l'étape qui a échoué sans reprendre le détail de l'exception Sage.

### Mise à jour d'un poste existant

Vérifier qu'aucune synchronisation n'est en cours ; sauvegarder le script installé,
le `config.json` et la définition de la tâche planifiée, dans un emplacement protégé
sur le même poste. Arrêter la tâche existante avant de réinstaller avec le même compte
Windows. L'adresse de YetiQuote, le nom du connecteur, le jeton chiffré et les autres
paramètres existants sont conservés. Indiquer `-ApiBaseUrl` ou `-Token` uniquement pour
remplacer la valeur correspondante. Vérifier la source et préciser `-SageDataFile` si
plusieurs dossiers sont possibles. Saisir tout nouveau jeton sans le transmettre ni le journaliser.
Après installation, contrôler que la tâche lance bien le nouveau script et que Sage
n'est pas ouvert en l'absence de demande. Ne pas laisser un autre connecteur relié à un
jeu de données différent consommer la même file de demandes pendant la recette.

### Tests sans Sage ni réseau

Depuis la racine du dépôt, sur Windows PowerShell 5.1 :

```powershell
powershell.exe -NoProfile -File .\connector\tests\Test-SageConnector.ps1
```

Ce test analyse les scripts et vérifie la sélection des sources et la réinstallation dans
un répertoire temporaire, avec des tâches planifiées simulées. Il n'appelle pas COM et ne
contacte ni Sage ni YetiQuote.
La recette réelle reste nécessaire sur un poste Sage local et un poste Données Mobiles.
