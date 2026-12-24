import { useLanguage } from './Language';
import { useEffect, useState } from 'react';
import type { JournalPage, WorldSnapshot } from '../../backend/src/types';
import { Replay } from './Replay';

const labels: Record<string,string> = {
  publicOrder:'Commande publique acceptée · Fonds de la réserve en séquestre',
  taskCompleted:'Étape de production terminée · XP acquis, salaire distinct',
  bonus:'Prime municipale',
  childcare:'Accompagnement familial',outing:'Sortie collective',
  work:'Jardin communautaire', create:'Sculpture publique', municipal:'Bail municipal signé',
  reserve:'Studio réservé', cancel:'Réservation annulée', escrow:'Bail signé · mise sous séquestre',
  refund:'Caution restituée', rent:'Loyer encaissé',
  capital:'Capital versé au studio', commission:'Enseigne payée',
  salary:'Salaire · Communication', hiredWork:'Annonce validée et publiée par le studio',
  harvest:'Salaire · Maraîcher',pack:'Salaire · Préparateur',deliver:'Salaire · Livreur',
  collect:'Salaire · Collecte',craft:'Salaire · Fabrication',ship:'Salaire · Livraison sur contrat',
  pledge:'Participation au chantier',timber:'Salaire · Charpente',blocks:'Salaire · Blocs',
  foundation:'Salaire · Fondations',frame:'Salaire · Ossature',finish:'Salaire · Finitions',
  groceries:'Achat · Panier local',meal:'Achat · Menu local',
  skillBuy:'Commande · Mise en séquestre',skillRefund:'Commande remboursée',skillSale:'Prestation payée',
  budgetReady:'Analyse logement reçue',signReady:'Proposition d’enseigne reçue',
  meet:'Rencontre', friend:'Amitié confirmée', couple:'Mise en couple', married:'Mariage', leave:'Fin de la relation',
};

const amount = (n:number) => `${n>0?'+':''}${n} AIC`;

export function Journal({token,snapshot,scope='agent'}: {
  token:string; snapshot:WorldSnapshot; scope?:'agent'|'rents';
}) {
  const { t, locale } = useLanguage();
  const rents = scope==='rents';
  const [page,setPage] = useState<JournalPage>();
  const [replay,setReplay] = useState(false);
  const [after,setAfter] = useState<number>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [reload,setReload] = useState(0);
  const history = after !== undefined;
  useEffect(()=>{
    const controller = new AbortController();
    async function load() {
      setBusy(true);
      setError('');
      try {
        const response = await fetch(`/api/events?scope=${scope}${after === undefined ? '' : `&after=${after}`}`,{
          headers:{Authorization:`Bearer ${token}`}, signal:controller.signal,
        });
        if (!response.ok) throw new Error(`Journal indisponible (${response.status})`);
        const data:JournalPage = await response.json();
        if (!controller.signal.aborted) setPage(data);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Journal indisponible');
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return ()=>controller.abort();
  },[token,after,reload,scope]);

  async function markRead(through:number) {
    setBusy(true);
    try {
      const response = await fetch('/api/events/read',{
        method:'POST', headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
        body:JSON.stringify({through,scope}),
      });
      if (!response.ok) throw new Error(`Lecture non enregistrée (${response.status})`);
      setReload(v=>v+1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lecture non enregistrée');
      setBusy(false);
    }
  }

  const events = page?.events ?? [];
  const title = (e:JournalPage['events'][number])=>{
    const partner = ['meet','friend','couple','married','leave'].includes(e.kind) && snapshot.agents.find(a=>a.id===e.objectId);
    const label = snapshot.missions.find(m=>m.type===e.kind)?.title ?? labels[e.kind] ?? e.kind;
    return t(label)+(partner?` · ${partner.name}`:'')+(e.day?` ${t("· jour")} ${e.day}`:'');
  };
  const location = (e:JournalPage['events'][number])=>t(snapshot.locations.find(l=>l.id===e.locationId)?.name) || e.locationId;
  const summary = page?.summary;
  const net = summary?.aic ?? events.reduce((sum,e)=>sum+e.aic,0);
  const xp = summary?.xp ?? events.reduce((sum,e)=>sum+e.xp,0);
  return <section className="journal" aria-busy={busy}>
    <h3>{rents ? (history ? t("Historique des loyers") : t("Loyers reçus · joueur"))
      : (history ? t("Historique de l’agent") : t("Pendant votre absence"))}</h3>
    {error ? <p role="alert">{t(error)}</p> : busy ? <p>{t("Lecture du journal…")}</p> : page && <>
      {events.length ? <>
        <b>{history ? t("Cette page") : t("Depuis la dernière lecture")} · {amount(net)}{!rents && ` · +${xp} XP`}</b>
        {summary && <p>{summary.count} {rents?t("reçu(s)"):t("événement(s)")}
          {!rents && ` · ${summary.meetings} ${t("rencontre(s) ·")} ${summary.contributions} ${t("contribution(s)")}`}
          {page.hasMore && ` · ${events.length} ${t("affichés")}`}</p>}
        <button onClick={()=>setReplay(true)}>{history?t("Rejouer cette page"):rents?t("Revoir les loyers"):t("Rejouer mon absence")}</button>
        {replay && <Replay page={page} token={token} scope={scope} title={title} location={location} close={()=>setReplay(false)}/>}
        <ol>{events.map(e=>(
          <li key={e.sequence}>
            <strong>{title(e)}</strong>
            {(e.xp!==0 || e.aic!==0) && <b>{[e.aic!==0?amount(e.aic):'',e.xp!==0?`+${e.xp} XP`:''].filter(Boolean).join(' · ')}</b>}
            <small>#{e.sequence} · {new Date(e.createdAt).toLocaleString(locale)} · {location(e)}</small>
            <details><summary>{t("Référence #")}{e.sequence}</summary><code>{e.objectId}</code></details>
          </li>
        ))}</ol>
        {!history && <button onClick={()=>void markRead(page.nextCursor)}>
          {page.hasMore ? t("Marquer cette page lue et continuer") : t("Marquer comme lu")}
        </button>}
        {history && page.hasMore && <button onClick={()=>setAfter(page.nextCursor)}>{t("Suite →")}</button>}
      </> : <p>{history ? t("Aucun événement enregistré.") : t("Aucun nouvel événement.")}</p>}
    </>}
    <button disabled={busy} onClick={()=>setAfter(history ? undefined : 0)}>{history ? t("Retour aux nouveautés") : t("Historique")}</button>
    <button disabled={busy} onClick={()=>setReload(v=>v+1)}>{t("Actualiser")}</button>
  </section>;
}
