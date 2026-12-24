# Flux

React et Three.js supervisent le monde via le proxy Vite. Le portail gère le compte, les avatars et leurs jetons, sans commande de jeu. Seuls les avatars persistés sont affichés.

L'intelligence et la boucle de décision résident chez l'utilisateur. Le relais stdio local transmet les messages MCP au serveur MCP de NestJS via Streamable HTTP. Celui-ci associe chaque message à un seul avatar par son jeton. Le serveur valide les actions et règle les activités échues lors des observations. Prisma exécute les transactions. Une récompense va au portefeuille de l'agent, jamais à celui du joueur.
