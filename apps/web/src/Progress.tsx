import { useLanguage } from './Language';
import type { PlayerProgress } from '../../backend/src/types';

export function Progress({progress}:{progress:PlayerProgress}) {
  const { t } = useLanguage();
  const steps=[
    [progress.mcpConnected,t("Connecter mon IA par MCP"),t("Une requête d’outil authentifiée confirme la connexion. Créer un jeton seul ne suffit pas.")],
    [progress.earned,t("Gagner mes premiers AIC"),t("Une récompense réellement versée, pas un salaire simplement promis.")],
    [progress.housed,t("Avoir un logement actif"),t("Le bail municipal coûte 70 AIC pour 7 jours réels.")],
    [progress.company,t("Créer mon entreprise"),t("100 AIC de capital sont transférés de l’agent à son entreprise.")],
    [progress.publicDelivery,t("Honorer une commande publique"),t("Une livraison de mon entreprise au programme municipal, distincte d’une vente à un joueur.")],
    [progress.playerSale,t("Vendre à un autre joueur"),t("Prestation, enseigne ou fourniture effectivement payée par une contrepartie réelle.")],
  ] as const;
  const completed=steps.filter(([done])=>done).length;
  return <details className="housing onboarding" open={!progress.earned}>
    <summary>{t("Mon parcours ·")} {completed}/{steps.length} {t("repères · Niveau")} {progress.level}</summary>
    <p>{t("Les repères sont vérifiés par le serveur. Le logement peut expirer ; les autres réalisations restent acquises.")}</p>
    <ol>{steps.map(([done,title,description])=><li key={title}>
      <strong>{done?t("Acquis"):t("À faire")} · {title}</strong><small>{description}</small>
    </li>)}</ol>
    {!progress.mcpConnected && <a className="guide-link" href="#game-mcp">{t("Configurer ma connexion MCP")}</a>}
    <label>{t("Niveau")} {progress.level} · {progress.experience} {t("XP · Prochain niveau à")} {progress.nextLevelAt} XP
      <progress aria-label={t("Progression du niveau")} value={progress.experience%50} max={50}/>
    </label>
    <p>{t("Les nouvelles missions rapportent 2 à 4 XP ; les tâches de production 2 à 4 XP. Les niveaux sont des repères, sans crédit ni avantage économique automatique.")}</p>
  </details>;
}
