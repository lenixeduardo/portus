import {useEffect,useState} from "react";
import type {ColorMonitorStatus} from "../../shared/color-monitor-ipc";
const fmt=(v?:string|null)=>v?new Date(v).toLocaleString("pt-BR"):"—";
const stateLabel=(status?:string)=>({NO_APPROVED_PROFILE:"Aguardando capturas válidas suficientes para a curva",PROFILE_INACTIVE:"Perfil preditivo desativado",INVALID_PROFILE:"Parâmetros preditivos inválidos",DATA_REVIEW_REQUIRED:"Dados para revisão",FINAL_RELEASE_REVIEW:"Liberação final para revisão",AWAITING_FIRST_ANALYSIS:"Aguardando primeira análise",COLLECTING_INITIAL_SAMPLES:"Coletando medições iniciais",MONITORING:"Em monitoramento",ALARM_DUE:"Análise pendente",REVIEW_REQUIRED:"Revisão necessária",LIMIT_REACHED:"Limite atingido",FINAL_RANGE_REVIEW:"Faixa final para revisão"} as Record<string,string>)[status??""]??(status?"Estado indisponível":"—");
export function ColorMonitor(){
 const [data,setData]=useState<ColorMonitorStatus|null>(null),[error,setError]=useState("");
 useEffect(()=>{let active=true,busy=false;async function refresh(){if(busy)return;busy=true;try{
  if(!window.api.colorMonitor)throw Error("Atualize o PORTUS para acessar o monitoramento.");
  const r=await window.api.colorMonitor.status();if(!r.ok)throw Error(r.error);
  if(active){setData(r.data);setError("")}
 }catch(e){if(active){setData(null);setError(e instanceof Error?e.message:"Dados indisponíveis.")}}finally{busy=false}}
 void refresh();const timer=window.setInterval(refresh,10000);return()=>{active=false;window.clearInterval(timer)}},[]);
 if(error)return <p role="alert" className="error">{error}</p>;
 if(!data)return <p role="status">Consultando monitoramento…</p>;
 const labels=[["Alarmes",data.indicators.issued],["Atendidos",data.indicators.attended],["Pendentes",data.indicators.pending],["Vencidos",data.indicators.overdue],["Com atraso",data.indicators.late],["Atraso médio (s)",data.indicators.meanDelaySeconds]];
 return <div style={{display:"grid",gap:16}}>
  {!data.snapshot && <p role="status">Aguardando primeira coleta do servidor.</p>}
  <p role="status" className="muted">{data.stale?"ATENÇÃO: dados desatualizados. ":""}Piloto consultivo — última coleta: {fmt(data.snapshot?.observed_at)}</p>
  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(135px,1fr))",gap:12}}>{labels.map(([label,value])=><div className="card" key={label} style={{padding:16}}><small>{label}</small><h2>{typeof value==="number"?Math.round(value):"—"}</h2></div>)}</div>
  <section className="card" style={{overflowX:"auto",padding:16}}><h2>Lotes acompanhados</h2><table className="data-table"><thead><tr><th>Lote</th><th>Absorbância</th><th>Estado</th><th>Próxima análise</th><th>Alarme</th></tr></thead><tbody>{(data.snapshot?.payload.batches??[]).map(b=><tr key={b.batchId}><td>{b.batchCode}</td><td>{b.readings?.at(-1)?.absorbance?.toLocaleString("pt-BR",{maximumFractionDigits:10})??"—"}</td><td>{stateLabel(b.forecast?.status??b.status)}</td><td>{fmt(b.forecast?.nextAnalysisAt)}</td><td>{fmt(b.forecast?.alarmAt)}</td></tr>)}</tbody></table></section>
  <section className="card" style={{overflowX:"auto",padding:16}}><h2>Alarmes e atendimento</h2><small>Últimos 7 dias e pendências anteriores</small><table className="data-table"><thead><tr><th>Lote</th><th>Programado</th><th>Emitido</th><th>Análise válida</th><th>Atraso (s)</th></tr></thead><tbody>{data.alarms.map(a=><tr key={a.id}><td>{a.batch_id}</td><td>{fmt(a.scheduled_at)}</td><td>{fmt(a.issued_at)}</td><td>{fmt(a.captured_at)}</td><td>{a.delay_seconds??"—"}</td></tr>)}</tbody></table></section>
  <section className="card" style={{overflowX:"auto",padding:16}}><h2>Últimas 100 previsões</h2><table className="data-table"><thead><tr><th>Lote</th><th>Revisão</th><th>Modelo</th><th>Próxima análise</th></tr></thead><tbody>{data.history.map((h,i)=><tr key={i}><td>{h.batch_id}</td><td>{h.revision}</td><td>{h.payload.model}</td><td>{fmt(h.payload.nextAnalysisAt)}</td></tr>)}</tbody></table></section>
 </div>
}
