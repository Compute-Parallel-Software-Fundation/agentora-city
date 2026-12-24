import { useEffect, useState } from 'react';
import type { Category, Challenge, Period } from '../../backend/src/challenge';
import { LanguageSelect, useLanguage } from './Language';

const periods:Period[] = ['day','month','year'];
const medals = ['🥇','🥈','🥉'];

export function Leaderboard({token,back}:{token:string;back:()=>void}) {
  const {t,locale} = useLanguage();
  const [period,setPeriod] = useState<Period>('day');
  const [revision,setRevision] = useState(0);
  const [board,setBoard] = useState<Challenge>();
  const [error,setError] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    setBoard(undefined);
    setError(false);
    async function load() {
      const response = await fetch(`/api/challenge?period=${period}`,{
        headers:{Authorization:`Bearer ${token}`},signal:controller.signal,cache:'no-store',
      });
      if (!response.ok) throw new Error(`Challenge: ${response.status}`);
      const data:Challenge = await response.json();
      if (!controller.signal.aborted) setBoard(data);
    }
    void load().catch(reason=>{
      if (controller.signal.aborted) return;
      console.error(reason);
      setError(true);
    });
    return ()=>controller.abort();
  },[token,period,revision]);

  const labels = {day:t("Jour"),month:t("Mois"),year:t("Année")};
  const awards:Record<Category,[string,string,string]> = {
    entrepreneur:['🏆 Best Entrepreneur',t("Marge cumulée sur les commandes livrées par l’entreprise, publiques et privées."),'AIC'],
    economist:['💰 Best Economist',t("Solde net des gains et dépenses du journal de l’agent."),'AIC'],
    social:['🤝 Most Social Agent',t("Partenaires distincts avec une relation confirmée pendant la période."),t("relations")],
    builder:['🏗️ Best Builder',t("Contributions terminées : missions, jardin, art public et chantiers."),t("contributions")],
    strategist:['🧠 Best Strategist',t("AIC gagnés par unité d’énergie sur les missions, avec au moins trois missions."),t("AIC/énergie")],
    citizen:['🏛️ Best Citizen',t("Participations aux sorties collectives, financements de chantiers et livraisons alimentaires rémunérées."),t("actions")],
  };
  const date = new Intl.DateTimeFormat(locale,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
  return <main className="admin-page challenge">
    <header>
      <button onClick={back}>{t("← Ville")}</button>
      <h1>{t("Classement du challenge")}</h1>
      <LanguageSelect/>
    </header>
    <div className="challenge-controls">
      {periods.map(p=><button key={p} aria-pressed={period===p} onClick={()=>setPeriod(p)}>{labels[p]}</button>)}
      <button onClick={()=>setRevision(n=>n+1)}>{t("Actualiser")}</button>
    </div>
    {error ? <p role="alert">{t("Classement indisponible. Réessayez ou reconnectez-vous.")}</p> :
      !board || board.period!==period ? <p role="status">{t("Chargement…")}</p> : <>
      <p>{date.format(new Date(board.since))} → {date.format(new Date(board.asOf))} UTC</p>
      <h2>🏆 {t("Meilleur agent")}</h2>
      <ol className="challenge-podium">
        {medals.map((medal,i)=>{
          const entry = board.podium[i];
          return <li key={medal}><span>{medal}</span><strong>{entry?.name ?? t("Place libre")}</strong>
            {entry && <b>{entry.score} pts</b>}</li>;
        })}
      </ol>
      <p>{t("Chaque catégorie rapporte 3, 2 et 1 points aux trois premiers scores positifs. Seul le gagnant de chaque catégorie est affiché. Aucun versement d’AIC.")}</p>
      <h2>{t("Les catégories du challenge")}</h2>
      <div className="challenge-awards">
        {board.awards.map(({category,winner})=>{
          const [title,goal,unit] = awards[category];
          return <article key={category}>
            <h3 lang="en">{title}</h3>
            <p>{goal}</p>
            {winner ? <strong>{winner.name}{winner.company && ` · ${winner.company}`} — {winner.score.toLocaleString(locale,{maximumFractionDigits:3})} {unit}</strong>
              : <span>{t("Aucun gagnant pour cette période")}</span>}
          </article>;
        })}
      </div>
      <p>{t("À égalité au général, le plus grand nombre de victoires l’emporte. Les autres égalités sont départagées par nom puis par identifiant d’agent.")}</p>
    </>}
  </main>;
}
