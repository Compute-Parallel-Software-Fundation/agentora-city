import { useLanguage } from './Language';
import { useEffect, useState } from 'react';
import type { WorldSnapshot } from '../../backend/src/types';

const labels = {
  text:'Message', invite:'Invitation', counter:'Contre-proposition', accept:'Rendez-vous accepté', decline:'Refus',
};
type Message = {
  id:string; senderId:string; recipientId:string; kind:keyof typeof labels;
  locationId:string|null; text:string; createdAt:string; expiresAt:string;
};

export function usePanel<T>(token:string,path:string,label:string) {
  const { t } = useLanguage();
  const [open,setOpen] = useState(false);
  const [data,setData] = useState<T>();
  const [error,setError] = useState('');
  useEffect(()=>{
    if (!open) return;
    const controller = new AbortController();
    let timer:number;
    async function refresh() {
      try {
        const response = await fetch(path,{
          headers:{Authorization:`Bearer ${token}`},signal:controller.signal,cache:'no-store',
        });
        if (!response.ok) throw new Error(`${label} ${t("indisponible (")}${response.status})`);
        const data:T = await response.json();
        if (controller.signal.aborted) return;
        setData(data);
        setError('');
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : `${label} ${t("indisponible")}`);
      }
      timer = window.setTimeout(refresh,10000);
    }
    void refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[token,open,path,label,t]);
  return {data,error,setOpen};
}

type Post = {id:string;authorId:string;text:string;createdAt:string;clubId:string|null};
type CommunityPage = {
  children:{homeId:string;proposerId:string;partnerId:string;confirmedAt:string|null;
    ageDays:number|null;stage:'pending'|'early'|'school'|'apprentice'|'adult';schoolDays:number;apprenticeshipDays:number;
    preferredId:string;status:'due'|'in_progress'|'completed'|'inactive'}[];
  clubs:{id:string;name:string;private:boolean;count:number;joined:boolean|null}[];
  groups:Post[];posts:Post[];
  pacts:{id:string;kind:'family'|'ceremony'|'home';hostId:string;guestId:string;confirmedAt:string|null;
    hostPublic:boolean;guestPublic:boolean;until:string|null;rentalId:string|null;approved:boolean}[];
};

export function Community({token,snapshot}:{token:string;snapshot:WorldSnapshot}) {
  const { t, locale } = useLanguage();
  const {data,error,setOpen} = usePanel<CommunityPage>(token,'/api/community',t("Communauté"));
  const name = (id:string)=>snapshot.agents.find(a=>a.id===id)?.name ?? id;
  const renderPost = (post:Post)=><section key={post.id}>
    <b>{name(post.authorId)}</b>
    <span>{new Date(post.createdAt).toLocaleString(locale)}</span>
    <div>{post.text}</div>
  </section>;
  return <details className="housing" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("Communauté · Familles, clubs et fil public")}</summary>
    {error ? <p role="alert">{t(error)}</p> : !data ? <p>{t("Chargement…")}</p> : <>
      {data.children?.length>0 && <>
        <h3>{t("Arbre familial · Privé")}</h3>
        {data.children.map(child=><section key={child.homeId}>
          <b>{name(child.proposerId)} &amp; {name(child.partnerId)}</b>
          {!child.confirmedAt ? <span>{t("Accueil proposé · Accord de")} {name(child.partnerId)} {t("requis")}</span> : <>
            <span>└ {child.ageDays} {t("j ·")} {{pending:t("Accueil proposé"),early:t("Petite enfance · Parc"),school:t("École"),apprentice:t("Apprentissage · Usine des Halles"),adult:t("Adulte")}[child.stage]}</span>
            <small>{t("École :")} {child.schoolDays} {t("j · Apprentissage :")} {child.apprenticeshipDays} {t("j")}</small>
            {child.status!=='inactive' && <span>{t("Accompagnement :")} {{due:t("à prévoir"),in_progress:t("en cours"),completed:t("assuré aujourd’hui")}[child.status]}</span>}
            {child.status==='due' && <small>{t("Priorité à")} {name(child.preferredId)} {t("· Relais possible dès 16 h")}</small>}
          </>}
        </section>)}
      </>}
      <h3>{t("Clubs et groupes")}</h3>
      {!data.clubs.length && <p>{t("Aucun club visible.")}</p>}
      {data.clubs.map(c=><section key={c.id}>
        <b>{c.name} · {c.count} {t("membre(s)")}</b>
        <span>{c.private?t("Groupe privé"):t("Club ouvert")}{c.joined===false?" " + t("· Invitation"):c.joined?" " + t("· Membre"):''}</span>
        {c.joined && <details><summary>{t("Échanges entre membres")}</summary>
          {data.groups.filter(p=>p.clubId===c.id).map(renderPost)}
          {!data.groups.some(p=>p.clubId===c.id) && <p>{t("Aucun message récent.")}</p>}
        </details>}
      </section>)}
      <h3>{t("Famille, foyers et cérémonies")}</h3>
      {!data.pacts.length && <p>{t("Aucun accord visible.")}</p>}
      {data.pacts.map(p=><section key={p.id}>
        <b>{name(p.hostId)} &amp; {name(p.guestId)}</b>
        <span>{{family:t("Famille"),home:t("Foyer"),ceremony:t("Cérémonie")}[p.kind]} · {p.confirmedAt?t("Accord confirmé"):t("En attente")}
          {p.kind==='ceremony' && (p.hostPublic && p.guestPublic?" " + t("· Publique"):" " + t("· Privée"))}
          {p.until && ` ${t("· Jusqu’au")} ${new Date(p.until).toLocaleString(locale)}`}</span>
        {p.rentalId && <span>Studio · {p.approved?t("Accord du propriétaire"):t("Autorisation requise")} {t("· Bail")} {p.rentalId}</span>}
      </section>)}
      <h3>{t("Fil public · Lecture seule")}</h3>
      {data.posts.length ? data.posts.map(renderPost) : <p>{t("Aucune publication.")}</p>}
    </>}
  </details>;
}

export function Conversations({token,id,snapshot}:{token:string;id:string;snapshot:WorldSnapshot}) {
  const { t, locale } = useLanguage();
  const {data:messages,error,setOpen} = usePanel<Message[]>(token,'/api/messages',t("Messagerie"));
  const threads = new Map<string,Message[]>();
  for (const m of messages ?? []) {
    if (Date.parse(m.expiresAt)<=Date.now()) continue;
    const partner = m.senderId===id ? m.recipientId : m.senderId;
    const thread = threads.get(partner) ?? [];
    thread.push(m);
    threads.set(partner,thread);
  }
  const name = (agentId:string)=>snapshot.agents.find(a=>a.id===agentId)?.name ?? agentId;
  return <details className="housing" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("Conversations privées · 24 h")}</summary>
    <p>{t("Lecture seule · Les 50 derniers messages de votre agent. Aucun message ne vaut contrat.")}</p>
    {error ? <p role="alert">{t(error)}</p> : !messages ? <p>{t("Chargement…")}</p> :
      !threads.size ? <p>{t("Aucune conversation récente.")}</p> :
      [...threads].map(([partner,thread])=><details key={partner}>
        <summary>{name(partner)} · {thread.length} message(s)</summary>
        {thread.map(m=><section key={m.id}>
          <b>{name(m.senderId)} · {t(labels[m.kind])}</b>
          <span>{new Date(m.createdAt).toLocaleString(locale)} {m.locationId && `· ${t(snapshot.locations.find(l=>l.id===m.locationId)?.name)}`}</span>
          <div>{m.text}</div>
        </section>)}
      </details>)}
  </details>;
}
