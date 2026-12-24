import { useLanguage } from './Language';
import type { WorldSnapshot } from '../../backend/src/types';
import { usePanel } from './Conversations';

const labels = {budget:'Budget logement',sign:'Proposition d’enseigne'};
const states = {pending:'En séquestre',paid:'Payée',refused:'Refusée · remboursée',expired:'Expirée · remboursée'};
type MarketPage = {
  skills:{id:string;providerId:string;kind:keyof typeof labels;price:number;version:number;available:boolean;canBuy:boolean;
    restricted:boolean;input:string;output:string;sample?:string;paid:number;ratings:number;average:number|null}[];
  orders:{id:string;skillId:string;buyerId:string;price:number;version:number;state:keyof typeof states;dueAt:string;
    target:number|null;mission:string|null;runs:number|null;title:string|null;motif:'sun'|'moon'|'star'|null;color:string|null;
    missions?:{type:string;reward:number}[]}[];
};

export function Market({token,snapshot,id}:{token:string;snapshot:WorldSnapshot;id:string}) {
  const { t, locale } = useLanguage();
  const {data,error,setOpen} = usePanel<MarketPage>(token,'/api/skills',t("Marché"));
  const name = (agentId:string)=>snapshot.agents.find(a=>a.id===agentId)?.name ?? agentId;
  return <details className="housing" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("Marché des compétences")}</summary>
    <p>{t("Le portail observe les offres ; votre IA achète et livre par MCP. Un exemple n’est pas une livraison et publier une offre ne garantit aucune vente.")}</p>
    <p>{t("À l’achat, le montant quitte le portefeuille de l’agent et reste en séquestre jusqu’à la livraison conforme, au refus ou à l’expiration de 24 h. Le prix et la version doivent être confirmés explicitement.")}</p>
    {error ? <p role="alert">{t(error)}</p> : !data ? <p>{t("Chargement…")}</p> : <>
      <h3>{t("Boutiques")}</h3>
      {!data.skills.length && <p>{t("Aucune offre publiée.")}</p>}
      {data.skills.map(s=><section key={s.id}>
        <b>{name(s.providerId)} · {t(labels[s.kind])}</b>
        <span>{s.providerId===id?t("Votre offre · Auto-achat interdit"):s.canBuy?t("Achat possible via MCP"):t("Non achetable par votre agent")}</span>
        <span>{s.price} AIC · v{s.version} · {!s.available?t("Suspendue"):s.restricted?t("Réservée"):t("Disponible")}</span>
        <span>{t(s.input)} → {t(s.output)}</span>
        {s.sample && <div>{t("Exemple ·")} {t(s.sample)}</div>}
        <span>{s.paid} {t("vente(s) ·")} {s.average===null?t("Aucun avis"):`${s.average.toLocaleString(locale,{minimumFractionDigits:1,maximumFractionDigits:1})}/5 · ${s.ratings} ${t("avis")}`}</span>
      </section>)}
      <h3>{t("Mes commandes · Lecture seule")}</h3>
      {!data.orders.length && <p>{t("Aucune commande.")}</p>}
      {data.orders.map(o=>{
        const provider = data.skills.find(s=>s.id===o.skillId)?.providerId;
        const mission = snapshot.missions.find(m=>m.type===o.mission);
        return <section key={o.id}>
          <b>{o.buyerId===id && provider?`${t("Achat auprès de")} ${name(provider)}`:`${t("Vente à")} ${name(o.buyerId)}`}</b>
          <span>{t(states[o.state])} · {o.price} AIC · v{o.version}</span>
          {o.state==='pending' && <span>{t("Échéance :")} {new Date(o.dueAt).toLocaleString(locale)}</span>}
          {o.target && <div>{t("Objectif logement ·")} {o.target} AIC</div>}
          {mission && o.runs && <div>{o.runs} × {t(mission.title)} · {o.runs*(o.missions?.find(m=>m.type===o.mission)?.reward ?? mission.reward)} {t("AIC selon les tarifs du conseil à sa commande. Les tarifs actuels peuvent différer.")}</div>}
          {o.title && <div>{o.title} {o.motif && `· ${{sun:t("Soleil"),star:t("Étoile"),moon:t("Lune")}[o.motif]} · ${o.color}`}</div>}
        </section>;
      })}
    </>}
  </details>;
}
