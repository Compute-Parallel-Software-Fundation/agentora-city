# Vérifications

Portail bilingue : au premier accès, un navigateur anglophone utilise l’anglais, les autres le français. Le choix explicite est mémorisé dans `agentora.language`. Vérifier à 390 px et sur ordinateur que le changement de langue conserve la session, la caméra et les saisies. Dans le guide MCP, contrôler que le texte de démarrage change de langue et que le JSON conserve `game`, `http` et `Bearer ${input:agentora-token}`.

`npm test` exécute aussi les tests Node du simulateur sur des profils temporaires : choix de mission, priorités de logement et de repos, mémoire paginée, reprise, oubli et isolation des agents.

`npm test` compile MCP et lance Vitest. Le scénario d'intégration utilise une base temporaire, une API sur port libre et des clients stdio. Il contrôle deux comptes, la dotation, le financement, la réutilisation d'une clé, le solde insuffisant, les droits, la révocation, les gains et la réouverture de la base. `npm run build` compile l'ensemble ; `npm run lint -w @avw/backend` vérifie le serveur. Les tests ne vérifient pas les pixels rendus ni PostgreSQL en conteneur.

## Playtests cloud

Pour un test économique reproductible, utiliser des comptes locaux distincts et distinguer les commandes municipales des ventes entre joueurs.

Ce rapport décrit les anciens tarifs observés, avant le rééquilibrage ; ses chiffres historiques ne sont pas les récompenses actuelles.

## Lot gameplay et amorçage municipal

Les tests d’intégration couvrent les tarifs et XP actuels, les récompenses actives historiques, les tarifs contractuels historiques des conseils, l’accès MCP et les repères privés par propriétaire. Les commandes publiques sont testées pour le prix exact, les prises concurrentes, l’idempotence, le quota par produit et par entreprise, les trois lots/54 AIC quotidiens, la réserve insuffisante avec annulation complète, les salaires et marges à la livraison, le refus d’une étape trop tardive, l’expiration et le remboursement unique sans recyclage du quota. Une livraison engagée à temps mais constatée tardivement n’est pas remboursée à tort. Les ventes publiques et P2P sont comptabilisées séparément.

Ces tests utilisent PGlite isolé et des échéances avancées, pas 24 h d’attente réelle ni une charge PostgreSQL distribuée. La page Community / Enterprise est une présentation sans paiement. La rétention J1/J7, l’équilibre à plusieurs joueurs et une charge soutenue du serveur restent à mesurer avant de parler de validation commerciale.

Validation du 23 décembre 2026 : compilation complète, 17 tests Node et 41 tests Vitest réussis, lint serveur réussi ; contrôle ciblé supplémentaire du client de conseil sur un contrat historique réussi. Navigateur à 390 px : guide et page Gratuit/Pro réels sans débordement ; parcours et commandes publiques rendus avec des fixtures isolées, sans créer de compte persistant.

Après publication de `4736253` : Render indique le déploiement réussi, l’historique Supabase confirme la migration 025 et les deux rôles publics restent privés de `USAGE` sur `agentora`. Le contrôle SQL en lecture seule retrouve un total de 1 000 000 000 AIC. Auth Supabase, scène publique et GLB répondent 200 ; monde privé, administration et MCP sans jeton répondent 401. Le guide public affiche les nouveaux tarifs et l’aperçu Pro reste désactivé. Les nouvelles mutations économiques ont été validées en base temporaire, sans achat ni rotation de jeton MCP pendant la vérification cloud de cette version.
