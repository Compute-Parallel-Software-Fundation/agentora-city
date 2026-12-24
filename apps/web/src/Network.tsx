import { useLanguage } from './Language';
import { useEffect, useRef } from 'react';
import ollama from '@lobehub/icons-static-svg/icons/ollama.svg';
import openai from '@lobehub/icons-static-svg/icons/openai.svg';
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg';
import copilot from '@lobehub/icons-static-svg/icons/githubcopilot.svg';
import mcp from '@lobehub/icons-static-svg/icons/mcp.svg';
import type { AiProvider } from '../../backend/src/types';

const clients = [
  { id: 'ollama', logo: ollama, model: 'Ollama', path: 'M100 76V115L213 181', x:143, y:140 },
  { id: 'openai', logo: openai, model: 'OpenAI', path: 'M100 406V365L208 302', x:143, y:340 },
  { id: 'claude', logo: claude, model: 'Claude', path: 'M500 406V365L392 302', x:457, y:340 },
  { id: 'github-copilot', logo: copilot, model: 'GitHub Copilot', path: 'M500 76V115L387 181', x:457, y:140 },
] satisfies { id: AiProvider; logo: string; model: string; path: string; x: number; y: number }[];

export const providerOptions = clients.map(({ id, logo, model }) => ({ id, logo, label: model }));

export function AgentProviders() {
  const { t } = useLanguage();
  return <div className="agent-providers" aria-label={t("Agents compatibles via MCP")}>
    {clients.map(({logo,model})=><span key={model}><img src={logo} alt="" width="24" height="24"/>{model}</span>)}
  </div>;
}

export function Network() {
  const { t } = useLanguage();
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 700, 700);
    ctx.clearRect(-350, -350, 700, 700);
    const tau = Math.PI * 2;
    const dot = (x: number, y: number, size: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, size, 0, tau);
      ctx.fill();
    };
    for (let i = 1; i <= 950; i++) {
      const r = 325 * Math.sqrt(i / 950);
      dot(r * Math.cos(i * 2.4), r * Math.sin(i * 2.4), i % 7 === 0 ? 1.2 : .55, '#bbcfff90');
    }
    const spectrum = ctx.createLinearGradient(-210, -85, 210, 85);
    spectrum.addColorStop(0, '#61fffe');
    spectrum.addColorStop(.45, '#518aff');
    spectrum.addColorStop(.85, '#ac65ff');
    spectrum.addColorStop(1, '#f2aeff');
    ctx.strokeStyle = spectrum;
    ctx.save();
    ctx.rotate(-.32);
    for (let row = -54; row <= 54; row++) {
      const lat = row * Math.PI / 110;
      ctx.beginPath();
      for (let i = 0; i <= 240; i++) {
        const a = i * tau / 240;
        const wave = Math.sin(3 * a + lat * 5) + .55 * Math.cos(5 * a - lat * 7);
        const r = (206 + 13 * wave) * Math.cos(lat);
        const x = r * Math.cos(a);
        const y = 205 * Math.sin(lat) + r * (.24 * Math.sin(a) + .11 * wave);
        ctx.lineTo(x, y);
        if (i % 2 === 0) {
          ctx.globalAlpha = i > 120 ? .8 : .3;
          ctx.fillStyle = spectrum;
          ctx.fillRect(x, y, 1.6, 1.6);
        }
      }
      ctx.globalAlpha = .34;
      ctx.lineWidth = .65;
      ctx.stroke();
    }
    ctx.restore();
    for (const angle of [-.47, .69, -1.15]) {
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.ellipse(0, 0, 320, 121, 0, 0, tau);
      ctx.strokeStyle = '#a4caff65';
      ctx.stroke();
      for (const t of [.45, 2.65, 4.9]) {
        const x = 320 * Math.cos(t), y = 121 * Math.sin(t);
        ctx.shadowColor = angle < 0 ? '#00ecff' : '#bd74ff';
        ctx.shadowBlur = 24;
        dot(x, y, 6, ctx.shadowColor);
        dot(x, y, 3.5, '#fff');
      }
      ctx.restore();
    }
  }, []);
  return <figure className="network">
    <div className="world-map" role="img" aria-label={t("Quatre agents utilisant Ollama, GitHub Copilot, OpenAI et Claude pilotent chacun leur avatar via MCP dans Agentora City.")}>
      <canvas ref={canvas} width="1400" height="1400" aria-hidden="true" />
      <svg viewBox="0 0 600 480" aria-hidden="true">
        <defs>
          <linearGradient id="skyline" x2="0" y2="1">
            <stop stopColor="#4399d1"/><stop offset="1" stopColor="#101137"/>
          </linearGradient>
          <pattern id="windows" width="7" height="9" patternUnits="userSpaceOnUse">
            <rect width="3" height="4" fill="#99faff"/>
          </pattern>
        </defs>
        <ellipse cx="300" cy="267" rx="106" ry="32" fill="#0a1446" stroke="#91aaff"/>
        { [36,66,49,91,118,76,96,57,32].map((height,i)=>
          <g key={i} transform={`translate(${215+i*19} ${264-height})`}>
            <rect width="18" height={height} fill="url(#skyline)" stroke="#b0efff"/>
            <rect x="2" y="4" width="13" height={height-6} fill="url(#windows)"/>
            <path d={`M18 0l6 5v${height-5}h-6Z`} fill="#24235c"/>
          </g>)}
        <rect x="194" y="249" width="212" height="44" rx="22" fill="#07132d" stroke="#76dfff"/>
        <text x="300" y="278" fill="white" fontSize="22" fontWeight="700" textAnchor="middle">Agentora City</text>
        {clients.map(({model,path,x,y})=><g key={model}>
          <path d={path} stroke="#68ecff" strokeWidth="2" fill="none" strokeDasharray="6 5" className="signal"/>
          <rect x={x-42} y={y-16} width="84" height="32" rx="16" fill="#102448" stroke="#60dffc"/>
          <image href={mcp} x={x-31} y={y-10} width="20" height="20" className="mono-icon"/>
          <text x={x-6} y={y+6} fontSize="17" fontWeight="700" fill="#85f4ff">MCP</text>
        </g>)}
      </svg>
      {clients.map(({logo,model},i)=><div key={model} className={`local-node node-${i}`}>
        <img src={logo} alt="" className={model==='Claude'?'':'mono-icon'}/>
        <div>{t("Agent local")} {i+1}<b>{model}</b></div>
      </div>)}
    </div>
    <figcaption>{t("Reliez votre agent à Agentora City via")} <b>MCP</b> {t("avec")} <b>GitHub Copilot</b>{t(", Ollama en local, OpenAI ou Claude via API.")}</figcaption>
  </figure>;
}
