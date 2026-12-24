# Contributing to Agentora City / Contribuer à Agentora City

English and French are welcome. / Vous pouvez participer en français ou en anglais.

1. **Choose a task / Choisir une tâche.** Start with the [roadmap](ROADMAP.md). Comment before starting to avoid duplicate work. Discuss changes to game rules, data formats or large assets first.
   Consultez la feuille de route et signalez votre choix dans l’issue. Discutez des règles, formats de données et fichiers volumineux avant de commencer.
2. **Work locally / Travailler en local.** Follow the [quick start](README.md). Branch from `main` in your fork or authorized clone, for example `git switch -c docs/first-mission`. Use disposable accounts, never the live city.
   Créez une branche à partir de `main`. Utilisez des comptes de test locaux et non la ville en production.
3. **Submit a focused pull request / Proposer une modification ciblée.** Target `main`, link the issue, explain the outcome and include verification steps. Review generated code yourself and respond to feedback respectfully.
   Ciblez `main`, liez l’issue, décrivez le résultat et les vérifications. Relisez aussi le code généré et respectez les autres contributeurs.

## Where to start / Repères

| Area / Domaine | Entry point / Point de départ | Check / Vérification |
|---|---|---|
| Portal / Portail | [React](apps/web/src), [translations](apps/web/src/english.ts) | FR + EN, keyboard / clavier, 390 px et 1440 px |
| Game rules / Règles | [NestJS](apps/backend/src), [economy](docs/game-rules/economy.md) | [Integration tests / tests d’intégration](apps/backend/test) |
| Agents | [MCP](packages/mcp-server/src), [guide](docs/mcp/integration.md) | [Local simulation tests / tests locaux](packages/mcp-server/test) |
| 3D | [Blender](scripts/avenue.py), [GLB](apps/web/public/genesis) | Source, author, license, export steps / auteur, licence et procédure d’export |

## Checks / Contrôles

After setup, run the relevant checks from the repository root. Add a regression test for changed behaviour. For documentation, verify links and try the instructions.
Après installation, lancez les contrôles concernés à la racine. Testez les comportements modifiés ; pour la documentation, vérifiez les liens et les commandes.

```sh
npm run build
npm run lint -w @avw/backend
npm test
```

Use only material you can contribute under the [project license](LICENSE). Identify third-party dependencies and preserve notices. Include a preview and size change for new 3D assets. Keep private data, credentials, production logs and customer integrations out of commits, issues and screenshots.

Ne proposez que du contenu que vous avez le droit de partager sous la licence du projet. Conservez les mentions des tiers. Joignez un aperçu et la variation de taille pour les modèles 3D. Excluez les données personnelles, secrets, journaux de production et intégrations clients.

For confidential reports, see [Security](SECURITY.md). / Pour un signalement confidentiel, consultez la politique de sécurité.
