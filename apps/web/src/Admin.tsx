import { useLanguage, LanguageSelect } from './Language';
import { useEffect, useState } from 'react';

type ManagedPlayer = { id: string; name: string; email: string; role: 'admin' | 'user'; suspendedAt: string | null; _count: { agents: number } };
type Players = { players: ManagedPlayer[]; total: number; page: number; pages: number };
type Stats = {
  players: number; agents: number; suspended: number; since: string | null; pageViews: number; logins: number; mcpRequests: number;
  daily: { day: string; pageViews: number; logins: number; mcpRequests: number }[];
  clients: { name: string; version: string; connections: number; lastSeen: string }[];
  audit: { id: string; actorId: string; playerId: string; action: string; createdAt: string }[];
  activation:{connected:number;earning:number;housed:number;companies:number;publicOrders:number;playerSales:number};
};

export function Admin({ token, back }: { token: string; back: () => void }) {
  const { t, locale } = useLanguage();
  const [stats, setStats] = useState<Stats | null>(null);
  const [players, setPlayers] = useState<Players | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<ManagedPlayer | null>(null);
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  async function request<T>(url: string, body?: { suspended: boolean }): Promise<T> {
    const response = await fetch(url, { headers, method: body ? 'POST' : 'GET', body: body ? JSON.stringify(body) : undefined });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result?.message === 'string' ? result.message : 'Administration indisponible.');
    return result;
  }
  async function refresh() {
    setError('');
    const [stats, players] = await Promise.all([
      request<Stats>('/api/admin/stats'), request<Players>(`/api/admin/players?page=${page}`),
    ]);
    setStats(stats);
    setPlayers(players);
  }
  useEffect(() => {
    let active = true;
    setBusy(true);
    void Promise.all([request<Stats>('/api/admin/stats'), request<Players>(`/api/admin/players?page=${page}`)])
      .then(([stats, players]) => { if (active) { setStats(stats); setPlayers(players); setError(''); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Administration indisponible.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [page, token]);
  async function access() {
    if (!target || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const suspended = !target.suspendedAt;
      await request(`/api/admin/players/${encodeURIComponent(target.id)}/access`, { suspended });
      setTarget(null);
      setNotice(suspended ? 'Joueur suspendu. Sessions et jeton MCP révoqués.' : 'Accès rétabli. Le joueur devra se reconnecter et créer un nouveau jeton MCP.');
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Modification des accès impossible.');
    } finally { setBusy(false); }
  }
  return <main className="admin-page">
    <header><button onClick={back} disabled={busy}>{t("← Ville")}</button><h1>Administration</h1><LanguageSelect/></header>
    {error && <p className="error" role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {busy && <p role="status">{t("Chargement…")}</p>}
    {stats && <>
      <p>{t("Mesures depuis")} {stats.since ?? t("le premier événement")}{t(". Compteurs agrégés, sans IP ni identifiant de visiteur anonyme. Les vues incluent les rechargements ; elles ne représentent pas des visiteurs uniques.")}</p>
      <section className="missions" aria-label={t("Statistiques")}>
        {[
          [t("Vues du portail"), stats.pageViews], [t("Connexions réussies"), stats.logins], [t("Comptes"), stats.players],
          [t("Avatars"), stats.agents], [t("Joueurs suspendus"), stats.suspended], [t("Requêtes MCP authentifiées"), stats.mcpRequests],
        ].map(([label, value]) => <article key={label}><strong>{label}</strong><b>{value}</b></article>)}
      </section>
      <h2>{t("Activation et économie réelle")}</h2>
      <p>{t("Connexion : au moins une requête d’outil MCP authentifiée depuis cette version, pas nécessairement une action réussie. Revenus : gains réellement versés, hors remboursements. Les comptes historiques sont inclus dans les réalisations. Ces compteurs ne mesurent pas la rétention à J1/J7.")}</p>
      <section className="missions" aria-label={t("Activation et économie")}>
        {[
          [t("Agents avec accès MCP confirmé"),stats.activation.connected],[t("Agents ayant gagné des AIC"),stats.activation.earning],
          [t("Agents actuellement logés"),stats.activation.housed],[t("Entreprises créées"),stats.activation.companies],
          [t("Commandes publiques livrées"),stats.activation.publicOrders],[t("Ventes payées entre joueurs"),stats.activation.playerSales],
        ].map(([label,value])=><article key={label}><strong>{label}</strong><b>{value}</b></article>)}
      </section>
      <h2>{t("Clients MCP déclarés")}</h2>
      <p>{t("Nom et version annoncés par le logiciel lors de sa connexion, non vérifiés. Ce ne sont ni des personnes uniques ni une preuve du fournisseur d’IA utilisé.")}</p>
      <div className="admin-table"><table><thead><tr><th>Client</th><th>Version</th><th>{t("Initialisations")}</th><th>{t("Dernière connexion")}</th></tr></thead>
        <tbody>{stats.clients.map(client => <tr key={`${client.name}:${client.version}`}><td>{client.name}</td><td>{client.version}</td><td>{client.connections}</td><td>{new Date(client.lastSeen).toLocaleString(locale)}</td></tr>)}</tbody>
      </table></div>
      {!stats.clients.length && <p>{t("Aucun client MCP déclaré depuis le début des mesures.")}</p>}
      <h2>{t("Activité quotidienne · 30 derniers jours mesurés (UTC)")}</h2>
      <div className="admin-table"><table><thead><tr><th>{t("Jour")}</th><th>{t("Vues")}</th><th>{t("Connexions")}</th><th>{t("Requêtes MCP")}</th></tr></thead>
        <tbody>{stats.daily.map(day => <tr key={day.day}><td>{day.day}</td><td>{day.pageViews}</td><td>{day.logins}</td><td>{day.mcpRequests}</td></tr>)}</tbody>
      </table></div>
    </>}
    <h2>{t("Joueurs")}</h2>
    {players && <>
      <p>{players.total} {t("compte(s) · page")} {players.page}/{players.pages}</p>
      <div className="admin-table"><table><thead><tr><th>{t("Joueur")}</th><th>{t("E-mail")}</th><th>{t("Rôle")}</th><th>{t("Avatars")}</th><th>{t("Accès")}</th><th>Action</th></tr></thead>
        <tbody>{players.players.map(player => <tr key={player.id}>
          <td>{player.name}</td><td>{player.email}</td><td>{t(player.role)}</td><td>{player._count.agents}</td><td>{player.suspendedAt ? t("Suspendu") : t("Actif")}</td>
          <td>{player.role === 'user' && <button disabled={busy} onClick={() => { setTarget(player); setNotice(''); }}>{player.suspendedAt ? t("Rétablir") : t("Suspendre")}</button>}</td>
        </tr>)}</tbody>
      </table></div>
      <button disabled={busy || page <= 1} onClick={() => setPage(page - 1)}>{t("Précédent")}</button>
      <button disabled={busy || page >= players.pages} onClick={() => setPage(page + 1)}>{t("Suivant")}</button>
    </>}
    {target && <section aria-label={t("Confirmer la modification des accès")}>
      <h2>{target.suspendedAt ? t("Rétablir") : t("Suspendre")} {target.name} ?</h2>
      <p>{target.suspendedAt ? t("Le joueur pourra se reconnecter. Son ancien jeton MCP restera invalide.") : t("Les sessions seront fermées et le jeton MCP révoqué. Les crédits, biens et avatar seront conservés.")}</p>
      <button disabled={busy} onClick={access}>{t("Confirmer")}</button><button disabled={busy} onClick={() => setTarget(null)}>{t("Annuler")}</button>
    </section>}
    {stats && <details><summary>{t("Journal des 20 dernières actions administratives")}</summary><ul>
      {stats.audit.map(event => <li key={event.id}>{new Date(event.createdAt).toLocaleString(locale)} · {t(event.action)} {t("· joueur")} {event.playerId} {t("· administrateur")} {event.actorId}</li>)}
    </ul></details>}
  </main>;
}
