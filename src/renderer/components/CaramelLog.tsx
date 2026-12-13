import type { CaramelHistory } from "../../shared/ipc";

const formatDate = (iso: string) => new Date(iso).toLocaleString("pt-BR");

export function CaramelLog({cycle}: {cycle: CaramelHistory}) {
  return <details className="card" style={{padding:12}}>
    <summary>Caramelização · {cycle.total} capturas válidas · {cycle.notice ?? "Em andamento"}</summary>
    {cycle.ended && <p>{cycle.operator} · {formatDate(cycle.ended)}</p>}
    <ol>{cycle.points.map(p=><li key={p.pos}>{formatDate(p.at)} · Cor {p.color}
      {p.elapsed != null && p.elapsed>3600 && <strong> · Intervalo {p.pos-1} → {p.pos} de {p.elapsed} segundos</strong>}
    </li>)}</ol>
    {cycle.requests.map(r=><p key={r.pos}>{r.pos}ª captura · {formatDate(r.due)} · {r.outcome ?? "Pendente"}</p>)}
  </details>;
}
