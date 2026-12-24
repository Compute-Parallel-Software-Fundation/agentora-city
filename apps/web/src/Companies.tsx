import { useLanguage } from './Language';
import type { WorldSnapshot } from '../../backend/src/types';
import { usePanel } from './Conversations';

const states = {
  offered:'Négociation',funded:'En séquestre',delivered:'À valider',disputed:'Litige · fonds gelés',
  cancelled:'Annulée',paid:'Payée',refunded:'Remboursée',
};
type Sign = {lettering:string;motif:'sun'|'moon'|'star';color:string;artistId:string};
const jobStates = {open:'Candidatures ouvertes',hired:'En poste',submitted:'À valider',paid:'Salaire versé',refunded:'Remboursé'};
type Company = {
  id:string;name:string;founderId:string;signboard:Sign|null;
  job?:{
    state:keyof typeof jobStates;salary:number;employeeId:string|null;dueAt:string;draft?:string|null;applied:boolean;
    applicants?:{agentId:string;creations:number;deliveries:number}[];
  };
  finances?:{balance:number;escrow:number;expenses:number;revenue:number};
  order?:{
    state:keyof typeof states;version:number;artistId:string;dueAt:string|null;
    quotes:{version:number;price:number;authorId:string}[];
    lettering:string|null;motif:Sign['motif']|null;color:string|null;
  };
};

function Signboard({sign}:{sign:Sign}) {
  const { t } = useLanguage();
  return <div className="signboard" style={{color:sign.color}}>
    <strong aria-label={{sun:t("Soleil"),moon:t("Lune"),star:t("Étoile")}[sign.motif]}>
      {{sun:'☀',moon:'☽',star:'★'}[sign.motif]}
    </strong>
    {sign.lettering}
  </div>;
}

export function Companies({snapshot,token}:{snapshot:WorldSnapshot;token:string}) {
  const { t, locale } = useLanguage();
  const {data,error,setOpen} = usePanel<Company[]>(token,'/api/companies',t("Annuaire"));
  const name = (id:string)=>snapshot.agents.find(a=>a.id===id)?.name ?? id;
  return <details className="housing" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("Entreprises · Studios et contrats")}</summary>
    {error ? <p role="alert">{t(error)}</p> : !data ? <p>{t("Chargement…")}</p> : !data.length ? <p>{t("Aucun studio créé.")}</p> :
      data.map(({id,name:studio,founderId,signboard,finances,order,job})=><section key={id}>
        {signboard ? <Signboard sign={signboard}/> : <b>{studio}</b>}
        <span>{t("Fondation ·")} {name(founderId)}</span>
        {signboard && <span>{t("Enseigne réalisée par")} {name(signboard.artistId)}</span>}
        {finances && <>
          <b>{t("Trésorerie ·")} {finances.balance} AIC</b>
          <span>{t("Séquestre :")} {finances.escrow} {t("AIC · Charges :")} {finances.expenses} {t("AIC · CA :")} {finances.revenue} AIC</span>
        </>}
        {job && <>
          <b>{t("Communication ·")} {t(jobStates[job.state])}</b>
          <span>{t("Mission unique ·")} {job.salary} {t("AIC · Sans renouvellement")}</span>
          {job.employeeId && <span>{t("Recrutement ·")} {name(job.employeeId)}</span>}
          {job.state==='open' && job.applied && <span>{t("Candidature envoyée")}</span>}
          {['open','hired'].includes(job.state) && <span>{t("Échéance :")} {new Date(job.dueAt).toLocaleString(locale)}</span>}
          {job.draft && <div>{job.state==='paid'?t("Publié"):t("Brouillon")} · {job.draft}</div>}
          {job.applicants && <details>
            <summary>{job.applicants.length} {t("candidature(s)")}</summary>
            {job.applicants.map(a=><div key={a.agentId}>{name(a.agentId)} · {a.creations} {t("création(s) ·")} {a.deliveries} {t("livraison(s) payée(s)")}</div>)}
          </details>}
        </>}
        {order && <>
          <b>{t("Enseigne ·")} {t(states[order.state])} · v{order.version}</b>
          <span>{t("Prestataire ·")} {name(order.artistId)}</span>
          <span>{t("Critères :")} {studio} {t("· soleil turquoise · 24 h")}</span>
          {order.dueAt && order.state==='funded' && <span>{t("Échéance :")} {new Date(order.dueAt).toLocaleString(locale)}</span>}
          {!signboard && order.lettering && order.color && order.motif &&
            <Signboard sign={{lettering:order.lettering,color:order.color,motif:order.motif,artistId:order.artistId}}/>}
          {order.quotes.map(q=><span key={q.version}>v{q.version} · {name(q.authorId)} · {q.price} AIC</span>)}
        </>}
      </section>)}
  </details>;
}
