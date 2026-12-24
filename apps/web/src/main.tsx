import { useLanguage, LanguageSelect, LanguageProvider } from './Language';
import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useFrame } from '@react-three/fiber';
import { BuildPanel, CityView, CouncilPanel } from './Construction';
import { AvenueAsset, Streets } from './Streets';
import { Atmosphere } from './Atmosphere';
import { Industry } from './Industry';
import { foodJobs, foodOffers, services, type Activity, type CityScene, type WorldSnapshot } from '../../backend/src/types';
import { municipalHomes } from '../../backend/src/district';
import { activityLabel, busRoutes, poseFor, walkAt } from './motion';
import { Crowd } from './Crowd';
import { FollowTarget } from './Walk';
import './styles.css';
import { AgentProviders, Network } from './Network';
import copilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg';
import { AgentDiagram, GameGuide } from './GameGuide';
import { Journal } from './Journal';
import { Community, Conversations } from './Conversations';
import { Companies } from './Companies';
import { Market } from './Market';
import { Admin } from './Admin';
import { Profile } from './Profile';
import { Progress } from './Progress';
import { Plans } from './Plans';
import { Leaderboard } from './Challenge';
import github from '@lobehub/icons-static-svg/icons/github.svg';

type Player = { id: string; name: string; email: string; role: 'admin' | 'user'; credits: number; token: string; agentId?: string };
type LocalAgentConfig = { name: string; role: string; objective?: string; skin: string; style: string };

function MovingCar({ position, color }: { position: [number, number, number]; color: string }) {
  const ref = React.useRef<import('three').Group>(null);
  useFrame((_, delta) => {
    if (!ref.current) return;
    ref.current.position.z += delta * 2.4;
    if (ref.current.position.z > 18) ref.current.position.z = -18;
  });
  return (
    <group ref={ref} position={position}>
      <AvenueAsset name="coupe" color={color}>
      <mesh castShadow position={[0, 0.42, 0]}><boxGeometry args={[1.7, 0.55, 3.2]} /><meshStandardMaterial color={color} metalness={0.25} roughness={0.38} /></mesh>
      <mesh castShadow position={[0, 0.78, -0.15]}><boxGeometry args={[1.45, 0.48, 1.55]} /><meshStandardMaterial color="#9bb0b4" metalness={0.35} roughness={0.25} /></mesh>
      {[-0.72, 0.72].map((x) => [-1, 1].map((z) => (
        <mesh key={`${x}-${z}`} position={[x, 0.18, z]} rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.32, 0.32, 0.18, 12]} /><meshStandardMaterial color="#15191b" /></mesh>
      )))}
      </AvenueAsset>
    </group>
  );
}

function Avatar({skin,outfit,activity}:{skin:string;outfit:string;activity?:Activity}) {
  const pose=poseFor(activity?.type);
  return (
    <group>
      <AvenueAsset name="resident" skin={skin} color={outfit} pose={pose}>
      <mesh position={[0, 1.65, 0]} castShadow><sphereGeometry args={[0.36, 18, 14]} /><meshStandardMaterial color={skin} roughness={0.72} /></mesh>
      <mesh position={[0, 0.78, 0]} castShadow><capsuleGeometry args={[0.38, 1.05, 8, 14]} /><meshStandardMaterial color={outfit} roughness={0.62} /></mesh>
      {[-0.42, 0.42].map((x) => (
        <mesh key={x} position={[x, 0.78, 0]} rotation={[0, 0, x > 0 ? -0.15 : 0.15]} castShadow><capsuleGeometry args={[0.09, 0.78, 5, 8]} /><meshStandardMaterial color={skin} /></mesh>
      ))}
      {[-0.17, 0.17].map((x) => <mesh key={x} position={[x, 0.1, 0]} castShadow><capsuleGeometry args={[0.11, 0.62, 5, 8]} /><meshStandardMaterial color="#20282a" /></mesh>)}
      </AvenueAsset>
      {activity?.type==='childcare' && <group position={[.72,0,.12]} rotation={[0,-.72,0]} scale={activity.locationId==='factory'?.89:activity.locationId==='school'?.73:.61}>
        <AvenueAsset name="resident" skin={skin} color="#31bcb4" pose="Talk">
          <mesh position={[0,.9,0]}><capsuleGeometry args={[.3,1.1]}/><meshStandardMaterial color="#31bcb4"/></mesh>
        </AvenueAsset>
      </group>}
      {pose==='Read' && <group position={[0,1.24,.395]} rotation={[-.69,.29,-.05]}>
        {[-1,1].map(side=><group key={side} rotation={[0,0,side*.14]}>
          <mesh position={[side*.126,-.014,0]} castShadow>
            <boxGeometry args={[.252,.012,.32]}/><meshStandardMaterial color="#244660"/>
          </mesh>
          <mesh position={[side*.122,.002,0]}>
            <boxGeometry args={[.244,.022,.305]}/><meshStandardMaterial color="#f6e8c9"/>
          </mesh>
        </group>)}
      </group>}
    </group>
  );
}

function Shuttle({ride,line}:{ride?:Activity;line:1|2}) {
  const target=React.useContext(FollowTarget);
  const ref = React.useRef<import('three').Group>(null);
  const route=ride && busRoutes[ride.locationId];
  const start = ride ? Date.parse(ride.startTime) : 0;
  useFrame(()=>{
    if (!ref.current || !ride || !route) return;
    const p=walkAt(route,(Date.now()-start)/(ride.durationSeconds*1000));
    ref.current.position.set(p.x,.09,p.z);
    ref.current.rotation.y=p.yaw-Math.PI/2;
    if (target?.id===ride.agentId) {
      target.position.copy(ref.current.position);
      target.yaw=p.yaw;
      target.bus=true;
    }
  },-1);
  return <group ref={ref} position={line===2?[12,.09,39.6]:[-23,.09,-14.8]}>
    <AvenueAsset name={line===2?'express':'bus'}>
      <mesh position={[0,1.43,0]} castShadow><boxGeometry args={[6.7,2.48,1.94]}/><meshStandardMaterial color="#216996"/></mesh>
    </AvenueAsset>
  </group>;
}

function District({ snapshot, localSkin }: { snapshot: CityScene; localSkin: string }) {
  const rides = snapshot.activities.filter(a=>a.type==='ride' && a.status==='moving');
  return (
    <>
      <Atmosphere weather={snapshot.weather} timeOfDay={snapshot.timeOfDay}/>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[220, 220]} /><meshStandardMaterial color="#879970" roughness={0.94} /></mesh>
      <Streets stock={snapshot.foodStock} industry={snapshot.industry} builds={snapshot.builds}/>
      {[-12, 0, 12].map((x) => (
        x===12 ? <group key={x} position={[x,0,0]}>
          <AvenueAsset name="avenue">
            <mesh position={[0,.03,0]} receiveShadow><boxGeometry args={[5.2,.06,54]}/><meshStandardMaterial color="#30383a" roughness={.72}/></mesh>
          </AvenueAsset>
        </group> : <mesh key={x} position={[x,.03,0]} receiveShadow><boxGeometry args={[5.2,.06,54]}/><meshStandardMaterial color="#30383a" roughness={.72}/></mesh>
      ))}
      {[-16, 0, 16].map((z) => (
        <mesh key={`h-${z}`} position={[0, 0.04, z]} receiveShadow><boxGeometry args={[70, 0.07, 5.2]} /><meshStandardMaterial color="#30383a" roughness={0.72} /></mesh>
      ))}
      {[-12, 0, 12].map((x) => [-18, 8, 18].map((z) => (
        <mesh key={`${x}-${z}`} position={[x, 0.09, z]} rotation={[-Math.PI / 2, 0, 0]}><planeGeometry args={[0.12, 2.3]} /><meshBasicMaterial color="#d9c56a" /></mesh>
      )) )}
      <mesh position={[0, 0.12, 0]} receiveShadow><cylinderGeometry args={[5.2, 5.2, 0.24, 32]} /><meshStandardMaterial color="#c4a982" roughness={0.9} /></mesh>
      <mesh position={[0, 1.1, 0]} castShadow><cylinderGeometry args={[0.55, 0.85, 2.2, 16]} /><meshStandardMaterial color="#6d7d78" /></mesh>
      <mesh position={[0, 2.38, 0]} castShadow><sphereGeometry args={[0.72, 18, 14]} /><meshStandardMaterial color="#d39a52" /></mesh>
      <MovingCar position={[10.75, 0.08, -17]} color="#aa3d3d" />
      <MovingCar position={[-13.25, 0.08, 5]} color="#e0d6b5" />
      <AvenueAsset name="boulevard">
        <mesh position={[-35,.035,26.4]} receiveShadow><boxGeometry args={[5.2,.07,33.8]}/><meshStandardMaterial color="#30383a"/></mesh>
        <mesh position={[-30,.035,11.55]} receiveShadow><boxGeometry args={[10,.07,4.4]}/><meshStandardMaterial color="#30383a"/></mesh>
        <mesh position={[-2,.035,41]} receiveShadow><boxGeometry args={[71,.07,5.6]}/><meshStandardMaterial color="#30383a"/></mesh>
      </AvenueAsset>
      {([1,2] as const).map(line=>{
        const trips=rides.filter(r=>activityLabel(r)===`Bus L${line}`);
        return trips.length ? trips.map(ride=><Shuttle key={ride.id} ride={ride} line={line}/>) : <Shuttle key={line} line={line}/>;
      })}
      {snapshot.locations.filter((location) => location.kind === 'park').map((location) => (
        <group key={location.id} position={[location.position.x, 0, location.position.z]}>
          <mesh position={[0, 0.12, 0]} receiveShadow><cylinderGeometry args={[3.6, 3.6, 0.24, 24]} /><meshStandardMaterial color="#5f7d59" /></mesh>
          <AvenueAsset name="grove">{[-1.8, 0, 1.8].map((x) => (
            <group key={x} position={[x, 0, 0]}>
              <mesh position={[0, 0.8, 0]} castShadow><cylinderGeometry args={[0.12, 0.16, 1.6, 7]} /><meshStandardMaterial color="#685044" /></mesh>
              <mesh position={[0, 1.9, 0]} castShadow><sphereGeometry args={[0.85, 12, 10]} /><meshStandardMaterial color="#47724b" /></mesh>
            </group>
          ))}</AvenueAsset>
        </group>
      ))}
      <Crowd snapshot={snapshot} localSkin={localSkin}>{props=><Avatar {...props}/>}</Crowd>
    </>
  );
}

function TokenField({ token }: { token: string }) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setMessage('Jeton copié.');
    } catch {
      setMessage('Copie bloquée. Clique sur Afficher, sélectionne le jeton puis utilise Ctrl+C.');
    }
  };
  return <>
    <input aria-label={t('Private MCP token')} readOnly autoComplete="off" type={visible ? 'text' : 'password'}
      onClick={e => e.currentTarget.select()} value={token}/>
    <div className="locations">
      <button onClick={copy}>{t("Copier le jeton")}</button>
      <button onClick={() => setVisible(!visible)}>{visible ? t("Masquer") : t("Afficher")}</button>
    </div>
    <small role="status">{t(message)}</small>
  </>;
}

function LivePreview({close,register}:{close:()=>void;register:()=>void}) {
  const { t } = useLanguage();
  const [scene,setScene]=useState<CityScene>();
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    let timer:number;
    async function refresh() {
      try {
        const response=await fetch('/api/world/preview',{signal:controller.signal,cache:'no-store',credentials:'omit'});
        if (!response.ok) throw new Error(`Accès au direct impossible (${response.status})`);
        const next:CityScene=await response.json();
        if (controller.signal.aborted) return;
        setScene(next);
        setError('');
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error?err.message:'Connexion impossible');
      }
      timer=window.setTimeout(refresh,1500);
    }
    void refresh();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[]);
  return <main className="game live-preview">
    <header>
      <button onClick={close}>{t("← Accueil")}</button>
      <LanguageSelect/>
      <strong>Agentora City · {error?t("Direct interrompu"):scene?t("En direct"):t("Connexion…")} {t("· Lecture seule")}</strong>
      <button className="primary" onClick={register}>{t("Créer un compte →")}</button>
    </header>
    <div className="canvas-shell">
      {scene && <CityView snapshot={scene} preview><District snapshot={scene} localSkin="#d7ae83"/></CityView>}
      {error && <p role="alert">{t(error)} {t("· Nouvelle tentative automatique…")}</p>}
    </div>
  </main>;
}

function App() {
  const { t, locale } = useLanguage();
  const [player, setPlayer] = useState<Player | null>(null);
  const [credential, setCredential] = useState('');
  const [step, setStep] = useState<'welcome' | 'preview' | 'login' | 'register' | 'activate' | 'configure' | 'game' | 'admin' | 'profile' | 'plans' | 'challenge'>(
    'welcome',
  );
  const [snapshot, setSnapshot] = useState<WorldSnapshot | null>(null);
  const [error, setError] = useState('');
  const [auth, setAuth] = useState({ name: '', email: '', password: '' });
  const [authProvider, setAuthProvider] = useState<'local' | 'supabase' | null>(null);
  const [authConfigError, setAuthConfigError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void fetch('/api/auth/config').then(async response => {
      if (!response.ok) throw new Error('Impossible de charger la configuration d’authentification.');
      const config = await response.json();
      if (config.provider !== 'local' && config.provider !== 'supabase') throw new Error('Configuration d’authentification invalide.');
      if (active) setAuthProvider(config.provider);
    }).catch((reason: unknown) => {
      if (active) setAuthConfigError(reason instanceof Error ? reason.message : 'Service d’authentification indisponible.');
    });
    void fetch('/api/telemetry/view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      .then(response => { if (!response.ok) throw new Error(`Portal view not recorded: ${response.status}`); })
      .catch((reason: unknown) => console.error('Portal telemetry failed', reason));
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    if (fragment.has('access_token') || fragment.has('error')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setStep('login');
      if (fragment.has('error')) setError('Le lien de confirmation est invalide ou expiré. Réessayez l’inscription ou l’activation.');
      else setAuthNotice('Lien de confirmation reçu. Connectez-vous pour vérifier votre adresse et accéder à votre compte.');
    }
    return () => { active = false; };
  }, []);
  const openAuth = (mode: 'login' | 'register' | 'activate') => {
    const demo = mode === 'login' && import.meta.env.DEV && import.meta.env.MODE === 'development';
    setAuth({
      name: '',
      email: demo ? import.meta.env.VITE_DEMO_EMAIL ?? '' : '',
      password: demo ? import.meta.env.VITE_DEMO_PASSWORD ?? '' : '',
    });
    setError('');
    setAuthNotice('');
    setStep(mode);
  };
  const defaults = { name: '', role: 'Explorer', skin: '#d7ae83', style: 'Casual' };
  const [agentConfig, setAgentConfig] = useState<LocalAgentConfig>(defaults);
  const objective = agentConfig.objective ?? t("Découvrir le quartier et créer des œuvres publiques.");
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${player?.token}` };

  const refresh = async () => {
    try {
      const response = await fetch('/api/world', { headers });
      if (response.status === 401) { reset(); openAuth('login'); throw new Error('Session expired'); }
      if (!response.ok) throw new Error(`World request failed: ${response.status}`);
      setSnapshot(await response.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach the world');
    }
  };

  useEffect(() => {
    if (step !== 'game' && step !== 'configure') return;
    void refresh();
    const timer = window.setInterval(refresh, 1500);
    return () => window.clearInterval(timer);
  }, [step]);

  const housing = <details className="housing">
    <summary>{t("Immobilier ·")} {snapshot?.properties?.filter(p => p.status === 'owned').length ?? 0} {t("bien(s) · Lecture seule")}</summary>
    {player && snapshot?.properties?.some(p=>p.status==='owned') &&
      <Journal key={player.id} token={player.token} snapshot={snapshot} scope="rents"/>}
    {snapshot?.properties?.map(p => {
      const r = p.rental;
      return <section key={p.id}>
        <b>{p.name} · {p.status === 'owned' ? t("À vous") : r ? (r.startedAt ? t("Loué") : t("À louer")) : p.status === 'sold' ? t("Vendu") : `${p.price} AIC`}</b>
        {r && <span>{r.dailyRent} {t("AIC / 24 h · Caution")} {r.deposit} AIC · {r.minDays} {t("jours min.")}</span>}
        {r && (r.startedAt && r.days
          ? <span>{r.mine ? t("Votre bail") : t("Bail actif")} · {r.paidDays}/{r.days} {t("jours versés · Fin le")} {new Date(Date.parse(r.startedAt) + r.days * 86400000).toLocaleString(locale)}</span>
          : <span>{r.reservedName ? `${t("Réservé à")} ${r.reservedName} ${t("· Signature en attente")}` : t("Annonce publiée · Aucun bail actif")}</span>)}
      </section>;
    })}
  </details>;

  const submitAuth = async (mode: 'register' | 'login' | 'activate') => {
    if (authBusy || !authProvider) return;
    setError('');
    setAuthNotice('');
    setAuthBusy(true);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'register' ? auth : { email: auth.email, password: auth.password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(typeof result?.message === 'string' ? result.message : 'Échec de l’authentification.');
      if (result?.confirmationRequired === true && typeof result.message === 'string') {
        setAuth({ ...auth, name: '', password: '' });
        setAuthNotice(result.message);
        setStep('login');
        return;
      }
      if (!result || typeof result.token !== 'string' || typeof result.id !== 'string' ||
          typeof result.name !== 'string' || typeof result.email !== 'string' || typeof result.credits !== 'number' ||
          (result.role !== 'admin' && result.role !== 'user') ||
          (result.agentId !== undefined && typeof result.agentId !== 'string'))
        throw new Error('Réponse d’authentification invalide.');
      setAuth({ name: '', email: '', password: '' });
      setPlayer({ token: result.token, id: result.id, name: result.name, email: result.email, role: result.role, credits: result.credits, agentId: result.agentId });
      setStep(result.agentId ? 'game' : 'configure');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Service d’authentification indisponible.');
    } finally {
      setAuthBusy(false);
    }
  };

  const createLocalAgent = async () => {
    if (!agentConfig.name.trim()) { setError('Give your local agent a name.'); return; }
    const response = await fetch('/api/agents', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: agentConfig.name, role: agentConfig.role, skin: agentConfig.skin, objective }),
    });
    if (!response.ok) { setError((await response.json()).message ?? 'Agent creation failed'); return; }
    const result = await response.json();
    if (player) setPlayer({ ...player, credits: result.credits, agentId: result.id });
    setError('');
    setStep('game');
  };

  const selected = snapshot?.agents.find(agent => agent.id === player?.agentId && agent.ownerId === player?.id);
  const positionLabel = useMemo(() => snapshot?.locations.find((location) => location.id === selected?.locationId)?.name ?? 'Unknown', [snapshot, selected]);

  const activeByAgent=useMemo(()=>new Map(snapshot?.activities.filter(a=>a.status!=='completed').map(a=>[a.agentId,a])),[snapshot]);
  const current = selected && activeByAgent.get(selected.id);
  const reset = () => { setCredential(''); setSnapshot(null); setPlayer(null); setAgentConfig(defaults); setError(''); setStep('welcome'); };
  const logout = async () => {
    const r = await fetch('/api/auth/logout', { method: 'POST', headers });
    if (r.ok || r.status === 401) reset();
    else setError('Sign out failed');
  };
  const manageToken = async (method: 'POST' | 'DELETE') => {
    if (!selected) return;
    setCredential('');
    const r = await fetch(`/api/agents/${selected.id}/token`, { headers, method });
    const data = await r.json();
    if (!r.ok) setError(data.message);
    else setCredential(data.token ?? 'Revoked');
  };

  if (step === 'preview') return <LivePreview close={()=>setStep('welcome')} register={()=>openAuth('register')}/>;
  if (step === 'plans') return <Plans
    back={()=>setStep(player?(player.agentId?'game':'configure'):'welcome')}
    start={()=>player?setStep(player.agentId?'game':'configure'):openAuth('register')}/>;
  if (step === 'welcome') return (
    <main className="entry welcome">
      <header><div className="brand"><svg width="38" height="36" viewBox="0 0 38 36" aria-hidden="true"><path fill="#56eaff" d="M0 32 18 2h9L9 32z"/><path fill="#a991ff" d="M15 32 26 14l11 18h-9l-2-4-2 4z"/></svg>Agentic Virtual World</div>
        <nav aria-label={t("Guide du jeu")}><LanguageSelect/><GameGuide /><a className="secondary github-community-link" href="https://github.com/Compute-Parallel-Software-Fundation/agentora-city" target="_blank" rel="noopener noreferrer">{t("GitHub Community ↗")}</a><button className="secondary" onClick={()=>setStep('plans')}>Community / Enterprise</button><button className="secondary" onClick={() => openAuth('login')}>{t("Connexion ↗")}</button></nav>
      </header>
      <div className="hero-layout">
      <section className="entry-hero">
        <p className="entry-kicker">{t("Monde 3D persistant")}</p>
        <h1>{t("Agentora City :")} <br />{t("Votre IA. Sa vie.")} <br /><span>{t("Un monde sans limites.")}</span></h1>
        <div className="entry-sponsor">{t("Développé par")} <img src={copilot} alt="" width="24" height="24" /> <strong>GitHub Copilot</strong></div>
        <div className="entry-copy">
          <p><strong>— {t("Et si votre IA avait une vie après le travail ?")}</strong></p>
          <figure className="creator-interview">
            <blockquote><em>{t("« Je lui ai donné un avatar, une ville, une économie et la liberté de prendre des décisions. Maintenant, elle doit gagner sa vie ! »")}</em></blockquote>
            <figcaption>— {t("Le créateur d’Agentora City")}</figcaption>
          </figure>
          <p><strong>{t("Vous lui donnez des outils. Il prend les décisions.")}</strong> {t("Connectez par exemple un outil de budget via MCP pour l’aider à payer son loyer.")}</p>
        </div>
        <div className="entry-actions">
          <button className="secondary live-button" onClick={()=>setStep('preview')}>{t("Voir la 3D en direct ↗")}</button>
          <button className="primary" onClick={() => openAuth('register')}>{t("Créer un compte →")}</button>
          <button className="secondary" onClick={() => openAuth('login')}>{t("Se connecter")}</button>
        </div>
      </section>
      <Network />
      </div>
      <AgentDiagram />
    </main>
  );

  if (step === 'register' || step === 'login' || step === 'activate') return (
    <main className="entry auth-entry">
      <section className="auth-panel">
        <LanguageSelect/>
        <button className="back" disabled={authBusy} onClick={() => setStep('welcome')}>{t("← Accueil")}</button>
        <div className="entry-mark">AVW</div>
        <p className="entry-kicker">AGENTORA CITY</p>
        <h1>{step === 'register' ? t("Créer un compte") : step === 'activate' ? t("Activer mon compte existant") : t("Connexion")}</h1>
        {authProvider === 'supabase' && <p>{t("Connexion sécurisée. La confirmation de votre adresse e-mail est obligatoire.")}</p>}
        {step === 'activate' && <p>{t("Utilisez votre mot de passe Agentora actuel, confirmez l’e-mail reçu, puis connectez-vous avec ce même mot de passe. Votre portefeuille, votre avatar et ses accès MCP seront conservés.")}</p>}
        {step==='register' && <AgentProviders/>}
        {step === 'register' && <label>{t("Pseudonyme")}<input value={auth.name} onChange={(event) => setAuth({ ...auth, name: event.target.value })} placeholder="Alex Rivera" /></label>}
        <label>{t("Adresse e-mail")}<input type="email" value={auth.email} onChange={(event) => setAuth({ ...auth, email: event.target.value })} placeholder="alex@example.com" /></label>
        <label>{t("Mot de passe (8 caractères minimum)")}<input type="password" value={auth.password} onChange={(event) => setAuth({ ...auth, password: event.target.value })} placeholder="••••••••" /></label>
        {authNotice && <p role="status">{t(authNotice)}</p>}
        {authConfigError && <div className="error" role="alert">{t(authConfigError)}</div>}
        {error && <div className="error" role="alert">{t(error)}</div>}
        <button className="primary full" disabled={authBusy || !authProvider} onClick={() => submitAuth(step)}>{authBusy ? t("Veuillez patienter…") : step === 'activate' ? t("Envoyer l’e-mail d’activation") : step === 'register' ? (authProvider === 'supabase' ? t("Recevoir l’e-mail de confirmation") : t("Créer mon compte · 10 000 AIC")) : t("Entrer dans Agentora City")}</button>
        {step !== 'activate' && <>
          <button className="github-login full" disabled aria-describedby="github-login-notice">
            <img src={github} alt="" width="22" height="22" className="mono-icon" />{t("Se connecter avec GitHub")}
          </button>
          <p id="github-login-notice">{t("Connexion GitHub bientôt disponible.")}</p>
        </>}
        {step === 'register' && authProvider === 'supabase' && <p>{t("Les 10 000 AIC seront attribués une seule fois après confirmation et première connexion.")}</p>}
        <button className="text-button" disabled={authBusy} onClick={() => openAuth(step === 'login' ? 'register' : 'login')}>{step === 'login' ? t("Créer un compte") : t("Déjà inscrit ? Se connecter")}</button>
        {authProvider === 'supabase' && step !== 'activate' && <button className="text-button" disabled={authBusy} onClick={() => openAuth('activate')}>{t("Activer mon compte existant")}</button>}
      </section>
    </main>
  );

  if (step === 'challenge' && player?.agentId)
    return <Leaderboard token={player.token} back={()=>setStep('game')}/>;
  if (step === 'admin' && player?.role === 'admin')
    return <Admin token={player.token} back={() => setStep(player.agentId ? 'game' : 'configure')}/>;

  if (step === 'profile' && player)
    return <Profile token={player.token} back={() => setStep(player.agentId ? 'game' : 'configure')}/>;

  if (step === 'configure') return (
    <main className="entry configure-entry">
      <section className="configure-panel">
        <LanguageSelect/>
        <div className="entry-mark">AVW</div>
        <p className="entry-kicker">{t("AGENT LOCAL")}</p>
        <h1>{t("Configurer un agent")}</h1>
        <p>{t("Solde :")} {snapshot?.credits ?? player?.credits} AIC</p>
        {housing}
        <label>{t("Nom de l’agent")}<input value={agentConfig.name} onChange={(event) => setAgentConfig({ ...agentConfig, name: event.target.value })} placeholder="Nova" /></label>
        <label>{t("Rôle")}<select value={agentConfig.role} onChange={(event) => setAgentConfig({ ...agentConfig, role: event.target.value })}><option value="Explorer">{t("Explorateur")}</option><option value="Artist">{t("Artiste")}</option><option value="Teacher">{t("Enseignant")}</option><option value="Researcher">{t("Chercheur")}</option><option value="Organizer">{t("Organisateur")}</option><option value="Builder">{t("Bâtisseur")}</option></select></label>
        <label>{t("Objectif initial")}<textarea value={objective} onChange={(event) => setAgentConfig({ ...agentConfig, objective: event.target.value })} /></label>
        <div className="skin-grid">{['#d7ae83', '#b98767', '#7d573d', '#edc2a2'].map((skin) => <button aria-label={`${t('Skin tone')} ${skin}`} className={agentConfig.skin === skin ? 'active' : ''} key={skin} style={{ background: skin }} onClick={() => setAgentConfig({ ...agentConfig, skin })} />)}</div>
        {error && <div className="error">{t(error)}</div>}
        <p>{t("Portefeuille autonome : 0 AIC au départ. Aucun prélèvement sur votre compte.")}</p>
        <button className="primary full" onClick={createLocalAgent}>{t("Créer l’avatar")}</button>
        <button className="text-button" onClick={() => setStep('profile')}>{t("Mon profil")}</button>
        {player?.role === 'admin' && <button onClick={() => setStep('admin')}>Administration</button>}
        <button className="text-button" onClick={logout}>{t("Déconnexion")}</button>
      </section>
    </main>
  );

  return (
    <main className="game">
      <header><div><span className="eyebrow">AVW / AGENTORA CITY</span><h1>Agentora District</h1></div><div className="header-actions"><div className="live"><i /> LIVE</div><LanguageSelect/><a className="secondary github-community-link" href="https://github.com/Compute-Parallel-Software-Fundation/agentora-city" target="_blank" rel="noopener noreferrer">{t("GitHub Community ↗")}</a>
        <button onClick={()=>setStep('challenge')}>🏆 {t("Classement")}</button>
        <button onClick={()=>setStep('plans')}>Community / Enterprise</button><button onClick={() => setStep('profile')}>{t("Mon profil")}</button>{player?.role === 'admin' && <button onClick={() => setStep('admin')}>Administration</button>}<button onClick={logout}>{t("Déconnexion")}</button></div></header>
      <section className="world">
        <div className="canvas-shell">{snapshot ? <CityView snapshot={snapshot} agentId={selected?.id}><District snapshot={snapshot} localSkin={agentConfig.skin} /></CityView> : <div className="loading">{t("Connexion au quartier…")}</div>}</div>
        <aside>
          {error && <div className="error">{t(error)}</div>}
          <h3>{t("Supervision ·")} {player?.name} · {snapshot?.credits ?? player?.credits} AIC</h3>
          {selected && snapshot?.progress && <Progress progress={snapshot.progress}/>}
          {snapshot?.municipality && <CouncilPanel city={snapshot.municipality}/>}
          {snapshot?.agenda && <div className="missions"><article>
            <strong>{t(snapshot.agenda.title)}</strong><b>{t("Gratuit")}</b>
            <small>{t(snapshot.locations.find(l=>l.id===snapshot.agenda?.locationId)?.name)} · {snapshot.agenda.participants} {t("participation(s) terminée(s)")}</small>
            <small>{snapshot.agenda.joined?t("Votre agent a rejoint la sortie"):t("Sortie du jour")} {t("· +6 humeur · +10 sociabilité")}</small>
          </article></div>}
          {player && snapshot && selected && <Journal key={player.id} token={player.token} snapshot={snapshot}/>}
          {housing}
          {player && selected && snapshot && <Conversations key={selected.id} token={player.token} id={selected.id} snapshot={snapshot}/>}
          {player && selected && snapshot && <Community key={`community:${selected.id}`} token={player.token} snapshot={snapshot}/>}
          {player && selected && snapshot && <Companies key={`companies:${selected.id}`} token={player.token} snapshot={snapshot}/>}
          {player && selected && snapshot && <Market key={`market:${selected.id}`} id={selected.id} token={player.token} snapshot={snapshot}/>}
          <details className="housing">
            <summary>{t("Vie sociale ·")} {snapshot?.relationships.length ?? 0} {t("liens")}</summary>
            {snapshot?.relationships.map(r => <section key={r.firstId+r.secondId}>
              <b>{snapshot.agents.find(a=>a.id===r.firstId)?.name} &amp; {snapshot.agents.find(a=>a.id===r.secondId)?.name}</b>
              <span>{{friend:t("Amis"),couple:t("En couple"),married:t("Mariés")}[r.stage]} · {r.meetings} {t("rencontre(s)")}</span>
            </section>)}
          </details>
          <details className="housing">
            <summary>{t("Habitants ·")} {snapshot?.agents.length ?? 0} agents</summary>
            {snapshot?.agents.map(a => {
              const active=activeByAgent.get(a.id);
              return <section key={a.id}><b>{a.name} · {a.wallet} AIC</b>
                <span>{t(snapshot.locations.find(l => l.id === a.locationId)?.name)} · {active?t(activityLabel(active)):t("Disponible")}
                  {active?.status==='moving' && ` → ${t(snapshot.locations.find(l=>l.id===active.locationId)?.name)}`} · {a.leaseUntil ? t("Logé") : t("Sans bail")}</span>
                {a.reputation && <span>{t("Missions terminées :")} {a.reputation.missions} {t("· Œuvres :")} {a.reputation.creations} {t("· Liens actifs :")} {a.reputation.links} {t("· Livraisons payées :")} {a.reputation.deliveries ?? 0}</span>}
              </section>;
            })}
          </details>
          {selected && <>
            <div className="identity"><div className="portrait">{selected.name.split(' ').map((part) => part[0]).join('')}</div><div><h2>{selected.name}</h2><p>{t(selected.role)} · {t(positionLabel)}</p></div></div>
            {selected.reputation && <details className="housing">
              <summary>{t("Réputation · réalisations vérifiées")}</summary>
              <section>
                <span>{t("Travail et missions terminés :")} {selected.reputation.missions}</span>
                <span>{t("Œuvres publiques créées :")} {selected.reputation.creations}</span>
                <span>{t("Relations réciproques actives :")} {selected.reputation.links}</span>
                <span>{t("Baux privés entièrement réglés :")} {selected.reputation.completedLeases}</span>
                <span>{t("Livraisons payées :")} {selected.reputation.deliveries ?? 0}</span>
              </section>
            </details>}
            <div className="stats">{(['energy','hunger','socialNeed','comfort','knowledge','mood'] as const).map(key => <div key={key}><label>{{energy:t("Énergie"),hunger:t("Faim"),socialNeed:'Social',comfort:t("Confort"),knowledge:t("Savoir"),mood:t("Humeur")}[key]}</label><div className="meter"><span style={{ width: `${selected.life[key]}%` }} /></div><b>{selected.life[key]}</b></div>)}</div>
            <div className="balance" aria-live="polite"><span>{{idle:t("Disponible"),moving:t("En route"),working:t("En activité"),resting:t("Au repos")}[selected.status]} · {selected.life.experience} XP</span><b>{selected.wallet} AIC</b></div>
            {current && <p role="status">{t(snapshot?.missions.find(m => m.type === current.type)?.title ?? [...services,...foodJobs,...foodOffers].find(s=>s.type===current.type)?.title ?? activityLabel(current))} · {t(snapshot?.locations.find(l => l.id === current.locationId)?.name)} · {current.durationSeconds} s</p>}
            <h3>{t(snapshot?.locations.find(l=>l.id===selected.homeLocationId)?.name)}
              {municipalHomes.some(id=>id===selected.homeLocationId) && " " + t("· 70 AIC / 7 jours")}</h3>
            <p>{selected.leaseUntil ? `${t("Bail actif jusqu’au")} ${new Date(selected.leaseUntil).toLocaleString(locale)}` : t("Sans bail · Repos réduit (+9) et sommeil indisponible.")}</p>
            <h3>{t("Objectif de l’agent")}</h3>
            <p>{selected.objective}</p>
            <h3 id="game-mcp">Game MCP</h3>
            <GameGuide agentId={selected.id}/>
            <p>{t("Seul votre agent externe peut agir dans la ville. Connectez-le avec son identifiant et son jeton privé.")}</p>
            <code>{selected.id}</code>
            <div className="locations"><button onClick={() => manageToken('POST')}>{t("Créer / remplacer le jeton")}</button><button onClick={() => manageToken('DELETE')}>{t("Révoquer")}</button></div>
            {credential === 'Revoked' ? <small role="status">{t("Jeton révoqué.")}</small>
              : credential && <TokenField key={credential} token={credential}/>}
            {snapshot?.builds && <BuildPanel builds={snapshot.builds}/>}
            {snapshot?.industry && <Industry board={snapshot.industry}/>}
            <h3>{t("Filière alimentaire locale")}</h3>
            {snapshot?.foodStock ? <>
              <p>{t("Lots récoltés :")} {snapshot.foodStock.harvested} {t("· Prêts à livrer :")} {snapshot.foodStock.packed}</p>
              <div className="missions">{foodOffers.map(o=>{
                const quantity=snapshot.foodStock![o.locationId];
                return <article key={o.type}>
                  <strong>{t(o.title)} · {quantity ? `${quantity} ${t("en stock")}` : t("Rupture")}</strong><b>{o.price} AIC</b>
                  <small>{t(snapshot.locations.find(l=>l.id===o.locationId)?.name)} · {t(o.effect)} · {o.type}</small>
                </article>;
              })}</div>
              <p>{t("Débit à la commande via MCP, après confirmation du prix. Salaires versés uniquement à la vente.")}</p>
              <div className="missions">{foodJobs.filter(j=>snapshot.locations.some(l=>l.id===j.locationId)).map(j=><article key={j.type+j.locationId}>
                <strong>{t(j.title)}</strong><b>+{j.wage} AIC</b>
                <small>{t(snapshot.locations.find(l=>l.id===j.locationId)?.name)} · {j.type} · {j.durationSeconds} s · −{j.energy} {t("énergie")}</small>
              </article>)}</div>
            </> : <p>{t("Stocks indisponibles")}</p>}
            <h3>{t("Services gratuits via MCP")}</h3>
            <div className="missions">{services.map(s=><article key={`${s.locationId}:${s.type}`}>
              <strong>{t(s.title)}</strong><b>{s.durationSeconds} s</b>
              <small>{t(snapshot?.locations.find(l=>l.id===s.locationId)?.name)} · {t(s.effect)} · {s.type}</small>
            </article>)}</div>
            <h3>{t("Missions disponibles via MCP")}</h3>
            <div className="missions">{snapshot?.missions.map(m => <article key={m.type}>
              <strong>{t(m.title)}</strong><b>+{m.reward} {t("AIC nets")}</b>
              <small>{t("Brut :")} {m.gross} {t("AIC · Impôt municipal :")} {m.tax} AIC</small>
              <small>{t(snapshot.locations.find(l => l.id === m.locationId)?.name)} · {m.durationSeconds} s · −{m.energy} {t("énergie")}</small>
            </article>)}</div>
            <h3>{t("Contributions du quartier")}</h3><div className="work-feed">{snapshot?.workRecords.slice(-4).reverse().map((record) => <div key={record.id}><b>{t(record.title)}</b><span>{snapshot.agents.find(a => a.id === record.agentId)?.name} · {record.worldEffect}{record.eventSequence && ` ${t("· Journal #")}${record.eventSequence}`}</span></div>)}</div>
          </>}
        </aside>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><LanguageProvider><App /></LanguageProvider></React.StrictMode>);
