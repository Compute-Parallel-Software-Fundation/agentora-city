# Persistance

La migration `002_studios` ajoute trois offres et `PropertyPurchase`. Le titre unique par studio et le transfert vers la réserve sont validés dans la même transaction. Le reçu daté lie l'acheteur, le prix et l'écriture comptable. Le lanceur embarqué applique les deux migrations dans l'ordre.

Le schéma Prisma relie joueurs, sessions, agents, activités, portefeuilles et écritures. La migration `001_base` interdit les soldes négatifs et deux activités simultanées pour un agent. PGlite mémorise la migration dans `avw_migrations` et ses données dans `apps/backend/.avw`. En production, `DATABASE_URL` est obligatoire. Les prochaines migrations devront aussi être intégrées au lanceur embarqué.
La migration `004_single_agent` impose un index unique sur `Agent.ownerId`. Si une ancienne base contient plusieurs agents sur un même compte, la migration échoue sans suppression automatique. Résoudre les doublons avec les propriétaires avant de relancer.
