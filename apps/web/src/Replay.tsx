import { useLanguage } from './Language';
import { useEffect, useRef, useState } from 'react';
import type { JournalPage } from '../../backend/src/types';
import { ArchivedProject } from './Construction';

type Fact = JournalPage['events'][number];
type Props = {
  page:JournalPage;token:string;scope:'agent'|'rents';
  title:(event:Fact)=>string;location:(event:Fact)=>string;close:()=>void;
};
const duration = 5;

export function Replay({page,token,scope,title,location,close}:Props) {
  const { t, locale } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const [events,setEvents] = useState(page.events);
  const [error,setError] = useState('');
  const [time,setTime] = useState(0);
  const [speed,setSpeed] = useState(1);
  const [paused,setPaused] = useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  const end = events.length*duration;
  const index = Math.min(events.length-1,Math.floor(time/duration));
  const event = events[index];
  const progress = time/duration-index;
  const loading = !!page.summary && events.length<page.summary.count;
  const playing = !loading && !paused && time<end;
  const count = event.sceneVersion===1 && ['relay','solar','mine','create','work'].includes(event.kind)
    ? event.projectCount : null;
  useEffect(()=>{
    dialog.current?.showModal();
    const controller = new AbortController();
    async function load() {
      if (!page.summary || !page.hasMore) return;
      const all = [...page.events];
      let cursor = page.nextCursor;
      while (cursor<page.summary.through) {
        const response = await fetch(`/api/events?scope=${scope}&after=${cursor}`,{
          headers:{Authorization:`Bearer ${token}`},cache:'no-store',signal:controller.signal,
        });
        if (!response.ok) throw new Error(`Archives indisponibles (${response.status})`);
        const next:JournalPage = await response.json();
        if (!next.events.length || next.events[0].sequence>page.summary.through) throw new Error('Archives incomplètes');
        for (const entry of next.events) {
          if (entry.sequence>page.summary.through) break;
          if (entry.sequence!==cursor+1) throw new Error('Chronologie discontinue');
          all.push(entry);
          cursor = entry.sequence;
        }
      }
      if (all.length!==page.summary.count) throw new Error('Archives incomplètes');
      if (!controller.signal.aborted) setEvents(all);
    }
    void load().catch(err=>{
      if (!controller.signal.aborted) setError(err instanceof Error?err.message:'Archives indisponibles');
    });
    return ()=>controller.abort();
  },[page,scope,token]);

  useEffect(()=>{
    if (!playing) return;
    let last = performance.now();
    const timer = window.setInterval(()=>{
      const now = performance.now();
      const delta = (now-last)*speed/1000;
      last = now;
      setTime(previous=>Math.min(end,previous+delta));
    },40);
    return ()=>window.clearInterval(timer);
  },[playing,speed,end]);

  function seek(value:number) {
    setTime(value);
    setPaused(true);
  }
  return <dialog className="replay" ref={dialog} onClose={close} aria-label={t("Replay du journal")}>
    <div className="replay-head">
      <b>AGENTORA / REPLAY · {scope==='rents'?t("Loyers"):page.summary?t("Absence"):t("Page historique")}</b>
      <button onClick={()=>dialog.current?.close()}>{t("Retour au direct")}</button>
    </div>
    {error ? <p role="alert">{t(error)}</p> : loading ? <p>{t("Chargement des chapitres…")}</p> : <>
      <div className="replay-stage">
        {count ? <ArchivedProject kind={event.kind} count={count} progress={progress}/> :
          <div className="replay-card">
            <small>{t("FICHE DU JOURNAL · AUCUNE SCÈNE ARCHIVÉE")}</small>
            <h2>{title(event)}</h2>
            <span>{location(event)}</span>
          </div>}
      </div>
      <div className="replay-info">
        <strong>{count?`${title(event)} ${t("· Chantier 3D ·")} ${count} ${t("contribution(s)")}`:`${t("Événement #")}${event.sequence}`}</strong>
        <b>{event.aic!==0 && `${event.aic>0?'+':''}${event.aic} AIC`}{event.xp!==0 && ` +${event.xp} XP`}</b>
        <small>{new Date(event.createdAt).toLocaleString(locale)} · {location(event)} · {index+1}/{events.length}</small>
      </div>
      <input type="range" min="0" max={end} step="0.01" value={time} aria-label={t("Chronologie du replay")}
        onChange={e=>seek(Number(e.target.value))}/>
      <div className="replay-controls">
        <button onClick={()=>seek((index-1)*duration)} disabled={!index} aria-label={t("Chapitre précédent")}>←</button>
        <button onClick={()=>{
          if (time===end) setTime(0);
          setPaused(playing);
        }}>{time===end?t("Rejouer"):playing?'Pause':t("Lecture")}</button>
        <button onClick={()=>seek((index+1)*duration)} disabled={index===events.length-1} aria-label={t("Chapitre suivant")}>→</button>
        <select aria-label={t("Vitesse du replay")} value={speed} onChange={e=>setSpeed(Number(e.target.value))}>
          {[0.5,1,2,4].map(v=><option key={v} value={v}>{v}×</option>)}
        </select>
        <select aria-label={t("Chapitres")} value={index} onChange={e=>seek(Number(e.target.value)*duration)}>
          {events.map((entry,i)=><option key={entry.sequence} value={i}>#{entry.sequence} · {title(entry)}</option>)}
        </select>
      </div>
    </>}
  </dialog>;
}
