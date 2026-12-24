# Développement

## Avant de rendre Community public

- [ ] Examiner toutes les branches, les tags et l’historique avec un détecteur de secrets local, puis contrôler les adresses des auteurs, les archives, les captures et les journaux Actions. Supprimer un fichier du dernier commit ne le retire pas de l’historique.
- [ ] Vérifier les droits de redistribution des scènes Blender, exports GLB, textures, logos et médias ; conserver les mentions requises.
- [ ] Confirmer que les documents de stratégie, les métadonnées d’outillage et les rapports de test peuvent être diffusés. Garder les données clients et les intégrations Enterprise hors du dépôt.
- [ ] Tester une copie propre sans accès à la production. Vérifier le résultat de `Community / verify` dans Actions et les modèles d’issues une fois la branche fusionnée.
- [ ] Configurer les revues et le contrôle `verify` sur `main`, vérifier le canal de signalement privé et les droits GitHub Actions pour les forks. Recontrôler ces règles après tout changement de visibilité.

## Render et Supabase — base Agentora existante

Le [Blueprint Render](../render.yaml) sert le portail, les GLB, l’API et MCP sur la même origine HTTPS. Il ne lance ni migration, ni import, ni simulateur. Le plan gratuit peut se mettre en veille : les traitements périodiques s’interrompent alors et le premier appel peut être lent.

Déploiement actif : [Agentora City](https://agentora-city.onrender.com). Render héberge le portail, les modèles 3D, l’API et MCP ; Supabase conserve les données dans le schéma privé `agentora`. Les migrations jusqu’à `025_gameplay_launch` ont été appliquées lors des déploiements autorisés. Les rôles `anon` et `authenticated` n’ont pas accès au schéma.

Aucun compte ni habitant local n’a été importé. La commande de migration temporaire a été retirée de Render après vérification ; les futurs changements de schéma nécessitent une migration contrôlée. Les déploiements automatiques restent désactivés.

1. Dans votre propre projet Supabase, vérifier le schéma existant, la sauvegarde et les droits. Les tables du jeu, notamment les comptes et les messages, ne doivent pas être accessibles via la Data API aux rôles `anon` et `authenticated`. Préférer un schéma non exposé et un rôle serveur dédié.
2. Depuis un environnement de confiance, configurer `DATABASE_URL` avec l’URI PostgreSQL du **Session pooler** (port 5432, mot de passe encodé, `sslmode=require`, `schema` du jeu). Ne jamais utiliser de clé API Supabase à la place ni de variable `VITE_`. Exécuter `npm exec -w @avw/backend -- prisma migrate status` et vérifier la correspondance des tables et de l’historique jusqu’à `025_gameplay_launch`. En cas d’écart ou d’historique absent, arrêter et examiner la base sans la réinitialiser.
3. Après revue des fichiers suivis et publication de la branche, ouvrir **Render → New → Blueprint**, choisir le dépôt et la branche puis renseigner dans Render les paramètres de votre instance : `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `AVW_PUBLIC_URL` et `AVW_ADMIN_EMAIL`. Le démarrage traite les loyers et contrats échus. Garder une seule instance. Les déploiements suivants sont manuels.
4. Vérifier `/`, `/api/world/preview` et `/genesis/resident.glb` sur le domaine attribué. `/api/world` doit répondre 401 sans connexion. Pour le relais stdio, définir `AVW_SERVER_URL` sur l’origine HTTPS vérifiée et utiliser les identifiants de l’agent de cette ville. Le simulateur et Ollama restent locaux et ne sont pas redirigés.

### Publication du lot gameplay

Publication vérifiée le 23 décembre 2026 : code `4736253`, déploiement Render `dep-dcm4qa5ckfvc73b1qmtg` réussi, migration `025_gameplay_launch` terminée dans Supabase et bundle public `index-D8pX3LX8.js`. La commande de build habituelle a été rétablie et relue après rechargement ; l’auto-déploiement reste désactivé.

La migration additive `025_gameplay_launch` doit précéder le nouveau serveur : champ de premier accès MCP, versions économiques et commandes municipales. Elle ne modifie aucun portefeuille ni XP existant. Les versions historiques sont `1` par défaut, le nouveau serveur écrit explicitement `2`. Ne pas supprimer ni reconstruire les tables.

Après publication du code testé, ajouter temporairement `&& npm run migrate -w @avw/backend` à la commande de build Render habituelle, lancer le déploiement manuel et vérifier l’application de `025_gameplay_launch`, puis rétablir `npm ci --include=dev && npm run generate -w @avw/backend && npm run build`. Garder l’auto-déploiement désactivé. Ne jamais placer l’URL PostgreSQL dans le dépôt ou le navigateur public.

Ne pas rétrograder le serveur tant que des commandes publiques existent : l’ancien code suppose un acheteur privé non nul et ne gère ni leurs remboursements ni les versions économiques. En cas d’incident, suspendre les nouvelles écritures et corriger en conservant la migration et les fonds ; aucun remboursement manuel ou réinitialisation de solde.

## Supabase Auth et administration

Les migrations additives `022_supabase_auth` et `023_administration` conservent les identifiants, portefeuilles, avatars et jetons MCP existants. Elles ajoutent le rattachement à une identité Supabase, les rôles `admin`/`user`, la suspension et les compteurs d’usage. Ne pas importer ni réinitialiser les comptes.

- Mode local par défaut : `AVW_AUTH_PROVIDER=local`, sans dépendance au réseau Supabase. L’adresse administrateur ne confère aucun privilège en mode local.
- Mode hébergé : `AVW_AUTH_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (clé publique publishable ou ancienne clé `anon`, jamais `service_role`) et `AVW_PUBLIC_URL` (origine HTTPS). Les secrets restent côté Render, sans variable `VITE_`.
- Dans Supabase, activer Email et **Confirm email**, autoriser l’origine de retour dans **URL Configuration** et configurer un SMTP personnalisé pour les joueurs hors équipe. Le SMTP de démonstration est limité ; ne pas désactiver la confirmation pour le contourner.
- Avec Brevo, une erreur `525 "5.7.1 Unauthorized IP address"` dans les journaux Auth de Supabase indique un émetteur SMTP bloqué. Dans **Brevo → Security → Authorized IPs**, identifier la connexion refusée et autoriser uniquement l’IP d’émission Supabase confirmée, pas celle du navigateur ou de Render. Conserver le filtrage SMTP ; surveiller les changements d’IP du fournisseur. Voir le [guide officiel Brevo pour Supabase](https://developers.brevo.com/docs/supabase-smtp-integration).
- Inscription : e-mail de confirmation, puis connexion. Aucun joueur ni portefeuille du jeu n’est créé avant une connexion Supabase confirmée. La dotation est versée une seule fois.
- Compte existant : **Activer mon compte existant**, mot de passe Agentora actuel, confirmation de l’e-mail, puis connexion avec ce même mot de passe. Le rattachement exige la preuve du mot de passe historique ; une simple correspondance d’e-mail n’accorde pas l’accès. Aucun nouveau crédit n’est versé.
- Supabase vérifie les identifiants et la confirmation. Le backend émet ensuite une session Agentora de 24 h, conservée uniquement en mémoire dans le portail. Déconnexion et suspension révoquent ces sessions côté jeu. Le passage au mode Supabase refuse les anciennes sessions locales ; les jetons MCP demeurent indépendants.
- Définir `AVW_ADMIN_EMAIL` dans Render sur l’adresse du propriétaire. Le rôle `admin` est attribué uniquement à la connexion avec cette adresse **vérifiée par Supabase**, jamais depuis les métadonnées choisies par le client. Les autres comptes restent `user`.
- **Administration**, disponible avant même de créer un avatar, expose les vues du portail, connexions réussies, comptes, avatars, suspensions, requêtes MCP authentifiées et clients déclarés (nom/version non vérifiés). Les mesures commencent au déploiement, sans IP ni identifiant de visiteur anonyme ; rechargements et compteurs manipulables ne sont pas des visiteurs uniques.
- La suspension ferme les sessions et invalide les jetons MCP, sans supprimer les données. Le rétablissement ne restaure aucun ancien jeton. Les actions sont journalisées ; aucun administrateur ne peut être suspendu depuis cette page.
- La migration additive `024_player_profile` ajoute la description, l’URL GitHub et les fournisseurs facultatifs, vides par défaut pour les comptes existants. **Mon profil** est privé et disponible avant et après création de l’avatar ; les changements n’affectent ni l’identité Supabase, ni les soldes, ni les jetons MCP. Le bouton GitHub des écrans d’inscription et de connexion est un aperçu désactivé : aucun OAuth GitHub n’est configuré.

## Développement local

Utiliser Node.js 22.12+ et les commandes du README. Les espaces pnpm sont déclarés ; le verrou et les scripts de référence restent ceux de npm. La compilation produit les modules MCP, NestJS et le client Vite.

Pour une **nouvelle** base locale externe, arrêter l'API embarquée puis, depuis la racine :

```powershell
docker compose up -d postgres redis
$env:DATABASE_URL = ((Get-Content .env.example | Where-Object { $_ -like 'DATABASE_URL=*' }) -split '=',2)[1]
npm run migrate -w @avw/backend
npm run dev
```

Attendre la disponibilité de PostgreSQL avant la migration. La migration initialise la réserve une fois. Le changement de moteur ne copie pas les données. Ne pas appliquer cette migration initiale à une base préexistante sans revue. Compose ne lance pas encore les applications.
