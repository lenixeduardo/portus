import {useState} from "react";
import type {SimulationInput, SimulationResult, ColorDiagnostic} from "../../../shared/color-simulation";
const fmt=(s?:string|null)=>s?new Date(s).toLocaleString("pt-BR"):"—";
export function ColorSimulationTab(){
 const [input,setInput]=useState<SimulationInput>({scenario:"normal",weight:1.25,wavelengthNm:610,samples:[{minute:0,absorbance:.16},{minute:10,absorbance:.24},{minute:20,absorbance:.32}]});
 const [result,setResult]=useState<SimulationResult|null>(null),[diagnostic,setDiagnostic]=useState<ColorDiagnostic|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(""),[confirmClear,setConfirmClear]=useState(false);
 async function action(kind:"run"|"clear"|"diagnostic"){
  const api=window.api.colorMonitor;if(!api){setMessage("Atualize o PORTUS.");return;}
  setBusy(true);setMessage("");
  try{
   if(kind==="run"){const r=await api.simulate(input);if(!r.ok)throw Error(r.error);setResult(r.data);setDiagnostic(null);}
   if(kind==="clear"){const r=await api.clearSimulation();if(!r.ok)throw Error(r.error);setResult(null);setDiagnostic(null);setConfirmClear(false);setMessage("Simulações desta conta removidas.");}
   if(kind==="diagnostic"){const r=await api.diagnostic();if(!r.ok)throw Error(r.error);setDiagnostic(r.data);}
  }catch(e){setMessage(e instanceof Error?e.message:"Falha na operação.");}finally{setBusy(false);}
 }
 const report=result?.report;
 return <div style={{display:"grid",gap:16}}>
 <section className="card" style={{padding:16}}>
 <h2>Simulação de Cor — ambiente de teste</h2>
 <p role="status">Dados sintéticos. Não gera lotes industriais, não aciona equipamentos e não altera indicadores reais.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:12}}>
 <label>Cenário<select value={input.scenario} disabled={busy} onChange={e=>setInput({...input,scenario:e.target.value as SimulationInput["scenario"]})}><option value="normal">Crescimento e atendimento</option><option value="late">Atendimento com atraso</option><option value="pending">Alarme vencido</option><option value="invalid">Comprimento de onda inválido</option></select></label>
 <label>Pesagem de referência (não determina a cor)<input type="number" min=".01" step=".01" value={input.weight} disabled={busy} onChange={e=>setInput({...input,weight:Number(e.target.value)})}/></label>
 <label>Comprimento de onda (nm)<input type="number" min="1" max="1500" value={input.wavelengthNm} disabled={busy} onChange={e=>setInput({...input,wavelengthNm:Number(e.target.value)})}/></label>

 </div>
 <h3>Amostras de absorbância</h3>
 <p>Tempo zero = primeira leitura válida. Informe o tempo acumulado real de cada amostra.</p>
 {input.samples.map((s,i)=><div key={i} style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}><span>{i+1}ª</span><label>Minutos<input type="number" min="0" step=".01" disabled={busy||i===0} value={s.minute} onChange={e=>setInput({...input,samples:input.samples.map((x,j)=>j===i?{...x,minute:Number(e.target.value)}:x)})}/></label><label>Absorbância<input type="number" min="0" step=".001" disabled={busy} value={s.absorbance} onChange={e=>setInput({...input,samples:input.samples.map((x,j)=>j===i?{...x,absorbance:Number(e.target.value)}:x)})}/></label></div>)}
 <div><button disabled={busy||input.samples.length>=50} onClick={()=>setInput({...input,samples:[...input.samples,{minute:input.samples.at(-1)!.minute+10,absorbance:input.samples.at(-1)!.absorbance}]})}>Adicionar amostra</button> <button disabled={busy||input.samples.length<=1} onClick={()=>setInput({...input,samples:input.samples.slice(0,-1)})}>Remover última</button></div>
 <p className="muted">Produto, estação, balança e espectrofotômetro fictícios. Perfil de referência sintético, sem aprovação industrial.</p>
 <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
 <button disabled={busy} onClick={()=>void action("run")}>Executar simulação acelerada</button>
 <button disabled={busy} onClick={()=>void action("diagnostic")}>Diagnóstico do servidor</button>
 <button disabled={busy} onClick={()=>setConfirmClear(true)}>Limpar minhas simulações</button>
 </div>
 {confirmClear&&<p>Excluir somente registros de simulação desta conta? <button disabled={busy} onClick={()=>void action("clear")}>Confirmar limpeza</button> <button disabled={busy} onClick={()=>setConfirmClear(false)}>Cancelar</button></p>}
 {message&&<p role="status">{message}</p>}
 </section>
 {diagnostic&&<section className="card" style={{padding:16}}><h2>Diagnóstico real (somente leitura)</h2><p>Perfis aprovados: {diagnostic.approvedProfiles} · Leituras elegíveis (até 100001): {diagnostic.sourceRows} · Simulações da conta: {diagnostic.simulationRuns}</p><p>Última coleta: {fmt(diagnostic.lastSnapshot)}. {diagnostic.lastSnapshot?"Verifique a atualidade da coleta.":"Sem coleta registrada; verifique o serviço e os perfis."}</p></section>}
 {report&&<><section className="card" style={{padding:16}}><h2>Resultado SIMULADO — {result.scenario}</h2><p>Relógio virtual: {fmt(result.clock)}</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(125px,1fr))",gap:12}}>{[["Alarmes",report.indicators.issued],["Atendidos",report.indicators.attended],["Pendentes",report.indicators.pending],["Vencidos",report.indicators.overdue],["Com atraso",report.indicators.late],["Atraso médio (s)",report.indicators.meanDelaySeconds]].map(([k,v])=><div className="card" style={{padding:12}} key={k}><small>{k}</small><h2>{typeof v==="number"?Math.round(v):"—"}</h2></div>)}</div></section>
 <section className="card" style={{padding:16,overflowX:"auto"}}><h2>Lotes acompanhados — simulação</h2><table className="data-table"><thead><tr><th>Lote</th><th>Absorbância</th><th>Estado</th><th>Próxima análise</th><th>Alarme</th></tr></thead><tbody>{report.snapshot?.payload.batches.map(b=><tr key={b.batchId}><td>{b.batchCode}</td><td>{b.pairs?.at(-1)?.absorbance??"—"}</td><td>{b.forecast?.status}</td><td>{fmt(b.forecast?.nextAnalysisAt)}</td><td>{fmt(b.forecast?.alarmAt)}</td></tr>)}</tbody></table></section>
 <section className="card" style={{padding:16,overflowX:"auto"}}><h2>Alarmes e atendimento — simulação</h2><table className="data-table"><thead><tr><th>Lote</th><th>Programado</th><th>Emitido</th><th>Atendido</th><th>Atraso (s)</th></tr></thead><tbody>{report.alarms.map(a=><tr key={a.id}><td>{a.batch_id}</td><td>{fmt(a.scheduled_at)}</td><td>{fmt(a.issued_at)}</td><td>{fmt(a.captured_at)}</td><td>{a.delay_seconds??"—"}</td></tr>)}</tbody></table></section>
 <section className="card" style={{padding:16,overflowX:"auto"}}><h2>Previsões — simulação</h2><table className="data-table"><thead><tr><th>Lote</th><th>Revisão</th><th>Modelo</th><th>Próxima análise</th></tr></thead><tbody>{report.history.map((h,i)=><tr key={i}><td>{h.batch_id}</td><td>{h.revision}</td><td>{h.payload.model}</td><td>{fmt(h.payload.nextAnalysisAt)}</td></tr>)}</tbody></table><h3>Etapas do relógio virtual</h3>{result.steps.map((s,i)=><p key={i}>Min {s.minute.toFixed(1)} · Abs {s.absorbance??"—"} · {s.status}</p>)}{result.issues.map((s,i)=><p key={i}>Leitura {s.readingId}: {s.code}</p>)}</section></>}
 </div>;
}
