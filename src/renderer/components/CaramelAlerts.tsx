import {useEffect, useState} from "react";
import type {CaramelLive} from "../../shared/ipc";

export function CaramelAlerts({expanded}: {expanded:boolean}) {
  const [lots,setLots]=useState<CaramelLive[]>([]);
  const [failed,setFailed]=useState(false);
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const timer=window.setInterval(()=>setNow(Date.now()),1000);return ()=>window.clearInterval(timer);},[]);
  useEffect(()=>{
    const live=window.api.colorMonitor?.caramelLive;
    if (!live) return;
    let stopped=false;
    let timer:number;
    async function refresh() {
      try {
        const result=await live!();
        if (!stopped) { setLots(result); setFailed(false); }
      } catch {
        if (!stopped) { setLots([]); setFailed(true); }
      } finally {
        if (!stopped) timer=window.setTimeout(refresh,3000);
      }
    }
    void refresh();
    return ()=>{stopped=true;window.clearTimeout(timer);};
  },[]);
  if (failed) return <div role="status" className="error">Avisos da Caramelização indisponíveis. Verifique a conexão e a migration 050.</div>;
  const visible=lots.filter(l=>expanded||l.active);
  if (!visible.length) return null;
  return <section aria-label="Caramelização" style={{maxHeight:"32vh",overflow:"auto",flexShrink:0}}>
    {visible.map(l=><article className="card" key={l.id} style={{padding:"10px 18px"}}>
      <strong>{l.product} · Lote {l.code}</strong> · {l.total} capturas · {l.status}
      {l.active ? <strong role="alert"> · Realizar a {l.total+1}ª captura de cor</strong> :
        l.due && <> · Próxima captura às {new Date(l.due).toLocaleTimeString("pt-BR")} · Restam {remaining(l.due,now)}</>}
      {expanded && <details>
        <summary>Curva de Caramelização · {l.reference.length ? "Média por posição" : "Coletando referência"}</summary>
        <Trajectory lot={l} />
        <table className="data-table"><thead><tr><th>Captura</th><th>Cor atual</th><th>Cor média</th><th>Intervalo médio</th><th>Lotes</th></tr></thead>
          <tbody>{Array.from({length:Math.max(l.total,l.reference.length)},(_,i)=>{
            const ref=l.reference[i];
            return <tr key={i}><td>{i+1}ª</td><td>{l.points[i]?.color ?? "—"}</td>
              <td>{ref?.color.toLocaleString("pt-BR",{maximumFractionDigits:6}) ?? "—"}</td>
              <td>{ref?.seconds==null?"—":(ref.seconds/60).toFixed(2)+" min"}</td><td>{ref?.samples ?? "—"}</td></tr>;
          })}</tbody>
        </table>
      </details>}
    </article>)}
  </section>;
}

function remaining(due:string,now:number) {
  const seconds=Math.max(0,Math.ceil((new Date(due).getTime()-now)/1000));
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,"0")}`;
}

function Trajectory({lot}:{lot:CaramelLive}) {
  const all=[...lot.points,...lot.reference];
  if (!all.length) return null;
  const min=Math.min(...all.map(p=>p.color));
  const max=Math.max(...all.map(p=>p.color));
  const count=Math.max(lot.total,lot.reference.length);
  const x=(pos:number)=>16+468*(pos-1)/Math.max(count-1,1);
  const y=(v:number)=>max===min?60:106-92*(v-min)/(max-min);
  const series=(points:{pos:number;color:number}[],color:string,reference=false)=>
    <g stroke={color} fill={color}>
      <polyline fill="none" strokeWidth={2} strokeDasharray={reference?"5 4":undefined}
        points={points.map(p=>[x(p.pos),y(p.color)].join(",")).join(" ")} />
      {points.map(p=><circle key={p.pos} cx={x(p.pos)} cy={y(p.color)} r={3}>
        <title>{p.pos}ª · {p.color}</title>
      </circle>)}
    </g>;
  return <figure style={{margin:8}}>
    <figcaption>Cor por captura · Lote em azul · Média do produto em tracejado</figcaption>
    <svg role="img" aria-label="Comparação da trajetória com a média por posição" viewBox="0 0 500 132"
      style={{display:"block",width:"100%",maxWidth:560}}>
      {series(lot.reference,"currentColor",true)}
      {series(lot.points,"#3289e7")}
      {Array.from({length:count},(_,i)=>i%Math.ceil(count/12)===0 &&
        <text key={i} x={x(i+1)} y={127} fill="currentColor" fontSize={11} textAnchor="middle">{i+1}ª</text>)}
    </svg>
  </figure>;
}
