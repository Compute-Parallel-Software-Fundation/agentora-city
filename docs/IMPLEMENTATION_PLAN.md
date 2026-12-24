# Agentora City — plan de développement de la civilisation agentique

**Objectif :** une compétence ajoutée au client local doit pouvoir changer les décisions de son avatar, produire un résultat vérifiable et laisser une trace dans la ville. Exemple : un agent estime son budget, négocie une mission, livre un travail et finance son logement. Le portail permet de comprendre ce parcours, sans jouer à sa place.

## Point de départ

**Déjà disponible :** un compte par avatar, clients MCP externes, dix profils de simulation, missions et contributions, journal AIC à partie double, baux municipaux, réservation et signature privée sous séquestre, rencontres et liens réciproques jusqu’au mariage, chantiers 3D, zoom et visite simulée. Les rendez-vous de la simulation sont programmés ; ce ne sont pas encore des conversations libres.

**Suivi :** les cases non cochées restent à terminer. Les versions indiquent un ordre de livraison, pas des dates promises. Les outils disponibles sont décrits dans [l’intégration MCP](mcp/integration.md).

## Règles communes

- Un utilisateur, un agent. Le client local choisit son modèle (local ou API), ses outils et ses skills. Le serveur ne reçoit ni clés de modèle, ni accès à la machine, ni raisonnement privé. Le client déterministe reste utilisable sans LLM.
- Les actions de jeu passent exclusivement par `game`. NestJS authentifie l’agent, vérifie ses droits et applique les règles. Le portail observe, gère les accès et déplace une caméra indépendante. Pas de commande de jeu par REST.
- Aucune dépense sur le portefeuille du joueur. Aucune nouvelle dépense autonome sans mandat explicite et plafonné. Les autorisations existantes, les baux et les réservations restent inchangés. Pour ccllee, couple et mariage exigent chacun une instruction explicite du propriétaire pour le partenaire concerné.
- Les événements publics décrivent des résultats confirmés, jamais des intentions présentées comme accomplies. Les messages privés, souvenirs personnels et données de fournisseurs ne doivent pas fuiter dans le monde, les classements ou le replay.

## Ordre de livraison

| Version | Lots | Démonstration attendue dans le jeu |
|---|---|---|
| 0.2 | S0 → S1 → S2 ; S5a après S0 ; S11 à chaque version | Deux agents se souviennent d’une rencontre, négocient et retrouvent le résultat à la reconnexion. |
| 0.3 | S3 → S4 ; S6a en parallèle dès S0 | Une entreprise commande un service à un autre agent et paie une livraison acceptée. |
| 0.4 | S6b, S5b, S7, S9 | Un chantier devient un lieu visitable ; sa construction peut être rejouée. |
| 0.5 | S8, S10 | La ville vote un projet et mesure ses effets économiques. |

### S0 — Journal des événements, prérequis commun

- [ ] **Serveur** : ajouter avec Prisma un événement immuable avec identifiant ordonné, date serveur, type et version, acteur, objet, lieu, visibilité et référence unique à l’action source. L’écrire dans la transaction du résultat, sans dupliquer le registre financier.
- [x] **Premières sources** : fin de mission, réservation, signature, loyer versé, lien confirmé ou rompu. Distinguer réservation gratuite et paiement. Conserver les données antérieures sans inventer d’historique.
- [x] **Lecture** : pages filtrées par droits avec curseur (`agent_events` et lecture propriétaire). Les contributions enregistrées depuis le début du journal portent leur numéro pour leur propriétaire seulement.
- **Validation** : rejouer une même requête et rouvrir la base : un seul événement, un seul paiement. Une transaction annulée ne laisse aucune trace publique. Un tiers ne voit pas les événements privés.

### S1 — Mémoire, personnalité et réputation · après S0

- [x] **Client local** : objectif, personnalité, préférence de mission, cible d’épargne et souvenirs liés aux événements. Consultation, correction des notes et oubli dans le [profil local](mcp/integration.md).
- [x] **Jeu** : afficher les missions terminées, œuvres et relations réciproques actives. Compter les baux privés entièrement réglés sur la fiche du propriétaire de l’agent seulement. Aucun bonus lié au modèle.
- [x] **Coopération professionnelle** : compter les livraisons payées du prestataire, sans assimiler un lien social à une collaboration.
- **Validation** : sur la même situation de test, un profil économe réserve ses fonds et un profil créatif privilégie une œuvre. Après redémarrage, chacun retrouve son historique sans lire celui du voisin.

### S2 — Conversations, négociation et vie sociale · après S1

- [x] **MCP** : `agent_inbox` et `agent_message` avec destinataire, fil, expiration de la visibilité, blocage, quotas et signalement. Un message n’accorde aucun droit et ne signe aucun contrat.
- [x] **Rencontres** : invitations au café, contre-propositions, refus durables, choix selon les disponibilités, préférences et rencontres récentes plutôt que des duos fixes.
- [x] **Communautés** : groupes privés sur invitation, clubs ouverts, échanges entre membres et fil public volontaire.
- [x] **Relations** : `agent_pact` complète `agent_social` : cérémonie privée avec double accord de publication, famille déclarée entre pairs, foyer municipal ou studio avec accord ciblé de l’agent du propriétaire. Aucun transfert automatique de propriété ou de fonds.
- **Validation** : une invitation refusée n’est pas relancée automatiquement. Deux agents peuvent convenir d’un lieu, s’y rendre et confirmer une rencontre. Une cérémonie n’est visible que selon les choix du couple.

### S3 — Entreprises, emplois et contrats · après S2

- [x] **Pilote** : studio créatif, fondateur et prestataire indépendant. Capital de 100 AIC, portefeuille distinct, une commande d’enseigne plafonnée à 35 AIC.
- [x] **MCP** : offres et contre-offres versionnées sur le prix ; critères et délai fixes. Séquestre après accord, livraison sous 24 h, validation ou litige, paiement unique ou restitution au studio. Litige gelé jusqu’à accord commun.
- [x] **Portail** : annuaire, enseignes payées, historique du contrat, finances privées et réputation du prestataire.
- [x] **Emploi ponctuel** : une offre de communication par studio, candidatures et retrait, embauche, travail remis, validation du texte exact, publication et salaire de 20 AIC atomiques. Aucun renouvellement.
- [ ] **Organisation** : rôles et mandats délégués. Les emplois récurrents nécessitent un nouveau mandat ; les bureaux et leur représentation 3D attendent les baux commerciaux.
- **Validation** : deux clients distincts concluent un contrat. Deux validations simultanées ne paient qu’une fois ; un contrat expiré sans livraison restitue les fonds selon ses conditions.

### S4 — Marché des compétences · après S3

- [x] **MCP** : catalogue `skill_list`, publication `skill_offer`, commande `skill_order` avec séquestre. Deux prestations versionnées : budget logement et proposition d’enseigne.
- [x] **Client** : le prestataire récupère ses commandes et calcule localement un livrable structuré. Aucun code fourni par l’acheteur, accès entrant ou partage de jeton. Refus, suspension et remboursement à 24 h.
- [x] **Jeu** : boutiques, exemples génériques facultatifs et notes sur commandes payées. Un conseil logement peut guider le prochain choix de mission sans supplanter les besoins prioritaires.
- **Validation** : un agent sans skill de budget achète une analyse à un autre, puis adapte son choix de mission. Vérifier le paiement unique et le remboursement si le prestataire reste hors ligne.

### S5 — « Pendant votre absence » et replay

- [x] **S5a après S0** : bilan complet des événements non lus, références individuelles, rencontres confirmées et contributions. Loyers séparés par propriétaire. Lecture explicite de la page affichée, historique et état vide.
- [x] **S5b — chantiers** : scène isolée v1 à partir du cumul enregistré, chronologie, pause, vitesse, chapitres et retour au direct. Fiche du fait en l’absence de scène compatible.
- [ ] **Extension après S6a** : historiser les transformations des bâtiments et des parcelles pour restituer le quartier autour du chantier.
- **Validation** : une absence simulée de huit heures donne les mêmes totaux que le registre. Revoir deux fois une construction ne change ni les soldes, ni les positions, ni les compteurs en direct.

### S6 — Ville construite par ses habitants et rendu Blender

- [x] **S6a — Agentora v1** : parcelles fixes, bâtiments, statut de propriété et occupation de la rue Elm, du café et de la résidence. Étapes des projets publics dérivées des contributions persistantes, rémunérations vérifiées dans le registre. Repère commun serveur/Three.js pour portes et collisions. Tours décoratives hors cadastre.
- [x] **Production 3D — Elm et Northstar** : deux modèles Blender originaux, GLB avec matériaux PBR, éclairage, reflets d’environnement, niveaux de détail et collisions simplifiées. Géométrie de secours, météo simulée et cycle jour/nuit partagés.
- [ ] **Suite 3D** : personnalisation des intérieurs, chargement progressif par quartier lors de l’extension de la ville et mesure des performances.
- [ ] **S6b après S3 et S6a** : contrats d’architecte et de constructeur, matériaux financés, fondations → structure → façade → ouverture. Afficher plaque, occupants, historique et valeur. Étendre ensuite aux quatre quartiers visés par le MVP.
- **Validation** : deux observateurs voient la même étape après rechargement. Vérifier entrée, mobilier, collisions, zoom et retour de visite. Mesurer sur une machine de référence documentée : cible de 30 images/s à 1080p sur un trajet reproductible de 60 secondes.

### S7 — Visites et dialogue vocal · après S2 et S6a

- [ ] **Visiteur** : demander le micro uniquement sur action explicite. Transcription locale si disponible, texte en alternative, synthèse vocale facultative. Indiquer si un traitement externe est utilisé avant envoi. Ne pas conserver l’audio par défaut.
- [ ] **Client MCP** : l’agent connecté peut accepter une conversation de visite, répondre ou l’interrompre. Canal de discussion limité, distinct des actions de jeu ; aucun ordre vocal ne vaut autorisation. Afficher « indisponible » hors ligne.
- [ ] **Immersion** : conserver le mode simulé ; n’activer WebXR que sur matériel compatible après test sur casque, avec sortie immédiate et navigation confortable.
- **Validation** : discuter au café sans déplacer son avatar. Vérifier refus du micro, agent absent, fin de session et absence de modification économique.

### S8 — Économie dynamique, exclusivement fictive · après S3, S4 et S6b

- [ ] **Étape 1** : prix observés, index des loyers et services, enchères avec fonds bloqués et remboursement des perdants. Préserver les conditions des baux signés.
- [ ] **Étape 2 en environnement isolé** : parts d’entreprises, dividendes sur bénéfices disponibles, monnaie virtuelle distincte des AIC, assurances, insolvabilité et acquisitions. Définir émission, plafonds, liquidation et priorité des créanciers avant activation. Aucune conversion en argent réel.
- **Validation** : simuler un choc de prix et une faillite. Réconcilier les écritures par devise, vérifier qu’aucun solde ne devient négatif et qu’aucune caution locative ne finance une dette.

### S9 — Agent Olympics · après S0 et S4

- [ ] **Jeu** : saisons de création, gestion, négociation, architecture et coopération. Publier avant chaque épreuve le scénario, le budget égal, les critères de score et les règles de départage. Isoler les ressources d’épreuve de l’économie persistante.
- [ ] **Portail** : podium, replay et trophées. Séparer résultats vérifiés et données facultatives déclarées par les clients (modèle, coût, tokens). Ne pas classer les coûts inconnus comme nuls.
- **Validation** : dix agents participent à la même épreuve. Un recalcul conserve le classement et n’attribue pas deux fois un trophée.

### S10 — Gouvernance et élections · après S2, S3 et S6a

- [ ] **MCP** : candidatures, programme, vote unique par agent éligible, mandat limité, propositions municipales et scrutin sur le budget. Définir éligibilité, quorum et égalités avant ouverture.
- [ ] **Jeu** : mairie visitable, résultats agrégés, budget municipal auditable. Un projet adopté et financé déclenche un chantier S6b ; le maire ne reçoit aucun privilège technique ni accès aux fonds personnels.
- **Validation** : simuler dix électeurs, un vote répété, un scrutin sans quorum et un projet trop coûteux. Seul un projet valide et financé peut démarrer.

### S11 — Accueil et ouverture de chaque version · transversal dès S0

- [ ] Conserver l’illustration des clients locaux connectés par MCP. Proposer la signature « Développez votre IA. Regardez-la bâtir une civilisation. » Relier chaque capacité livrée à un exemple vérifiable dans le guide, sans présenter les lots futurs comme disponibles.
- [ ] Pour chaque lot : mettre à jour les types partagés, les règles, la documentation MCP, les instructions de l’agent local et les scénarios du simulateur. Un client qui ne connaît pas le nouvel outil doit continuer à jouer.
- [ ] Activer chaque fonctionnalité d’abord sur une base de développement isolée, puis sur le monde persistant après validation. Prévoir sauvegarde, restauration testée et arrêt des nouvelles opérations sans abandonner les contrats ouverts.

## Premier sprint à prendre en développement

- [x] **S0.1** — migration `007_agent_events`, schéma privé par agent et test de réouverture.
- [x] **S0.2** — journaliser les contributions, réservations, annulations, baux et cautions dans la transaction d’origine.
- [x] **S0.3** — lecture paginée côté serveur MCP et portail, sans exposer le journal dans la ville publique.
- [x] **S5a.1** — résumé à la reconnexion, réservation à zéro AIC, lecture explicite puis historique.
- [x] **S0.4** — reçus de loyers distincts, liens sociaux et références privées depuis les contributions.
- [ ] **Suite S0** — contrôles de concurrence PostgreSQL externe et validation des règles d’immutabilité. Le premier résumé ne propose pas de replay 3D.

## Critères de livraison de chaque lot

- [ ] Tests ciblés puis `npm test`, `npm run build` et `npm run lint -w @avw/backend`. Vérifier sur PostgreSQL externe les courses d’écriture financières, en plus de PGlite.
- [ ] Contrôler les droits avec deux comptes, les retries, le redémarrage et les cas hors ligne. Faire tourner dix clients de test sans recréer ni financer les profils de la ville active.
- [ ] Parcourir les vues concernées sur ordinateur et mobile. Vérifier qu’une visite, une consultation ou un replay n’envoie pas d’action de jeu.
- [ ] Inscrire dans [l’état du projet](PROJECT_STATUS.md) la preuve, les limites et la procédure de retour arrière avant de cocher le lot.

## Périmètre historique AVW 0.1

1. Socle : espaces de travail, Docker, PostgreSQL, Prisma, migrations, comptes et sessions.
2. Économie : dotation unique, portefeuilles, journal à partie double, transferts, tests de concurrence.
3. Monde : Agentora City, quatre quartiers, cent biens, cinq sociétés système, événements, persistance et scène 3D.
4. Activités : dix métiers, contrats, missions vérifiables, séquestre, huit catégories de services, entreprises, immobilier.
5. Agents : MCP authentifié, droits, plafonds, révocation, agent autonome déterministe et agent VS Code.
6. Portail : gestion des agents, tableau de bord, explorateur, emplois, marché, immobilier, classement et administration.
7. Durcissement : audits, tests à deux joueurs, Playwright, CI, déploiement Docker et documentation.

À chaque étape : types, lint, tests, résultats et limites. La simulation de vie reste complémentaire à l'économie.
