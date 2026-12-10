import { useEffect, useRef, useState } from "react";
import type { BatchHistory, BatchWithProduct, CarameloStageState } from "../../shared/ipc";
import { BarcodeDisplay } from "./BarcodeDisplay";

const NAMES = ["Inversão", "Caramelização", "Evaporação", "Ajuste final"];
const time = (value: string) => new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit"
}).format(new Date(value));

export function CarameloStages({ batch, canAdvance, onCapture, onAdvanced, expandInitially,
  onPrint, onClose, canFinalize, canMarkCompleted, onCompletedChange }: {
  batch: BatchWithProduct;
  canAdvance: boolean;
  onCapture: () => void;
  onAdvanced: () => void;
  expandInitially: boolean;
  onPrint: () => void;
  onClose: () => void;
  canFinalize: boolean;
  canMarkCompleted: boolean;
  onCompletedChange: (completed: boolean) => void;
}) {
  const [open, setOpen] = useState(expandInitially);
  const detailsRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (expandInitially) setOpen(true); }, [expandInitially]);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => detailsRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const [state, setState] = useState<CarameloStageState | null>(null);
  const [history, setHistory] = useState<BatchHistory | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void Promise.all([
      window.api.central.batches.getCarameloStages(batch.id),
      window.api.central.history.getBatch(batch.id)
    ]).then(([stages, detail]) => {
      if (!alive) return;
      if (!stages.ok) { setError(stages.error); return; }
      setState(stages.data);
      if (detail.ok) setHistory(detail.data);
      else setError(detail.error);
    }).catch((cause: unknown) => {
      if (alive) setError(cause instanceof Error ? cause.message : "Não foi possível carregar as etapas.");
    });
    return () => { alive = false; };
  }, [batch.id, batch.readingsCount, open]);

  async function advance() {
    if (!confirmed || pending) return;
    setPending(true);
    setError("");
    try {
      const result = await window.api.central.batches.advanceCarameloStage(batch.id);
      if (!result.ok) { setError(result.error); return; }
      setState(result.data);
      setConfirmed(false);
      onAdvanced();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível concluir a etapa.");
    } finally { setPending(false); }
  }

  return <section className="caramelo-stages" aria-label="Etapas de produção do caramelo">
    <header className="caramelo-stages__header">
      <button type="button" className="secondary caramelo-stages__toggle" aria-expanded={open}
        onClick={() => setOpen(value => !value)}>
        <span aria-hidden="true">{open ? "⌄" : "›"}</span> #{batch.code} · {batch.productName}
      </button>
      <span className="caramelo-stages__operator">Operador: {batch.operatorName}</span>
      <span className="caramelo-stages__status">{batch.completed ? "CONCLUÍDO" : "ABERTO"}</span>
    </header>
    {open && <div ref={detailsRef} className="caramelo-stages__grid">
      <div className="caramelo-stages__panel">
        <div className="caramelo-stages__barcode"><BarcodeDisplay value={batch.code} height={54} displayValue /></div>
        <div className="caramelo-stages__meta">
          <span>ABERTO EM<strong>{new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(batch.openedAt))}</strong></span>
          <span>LEITURAS<strong>{batch.readingsCount}</strong></span>
          <span>PRODUTO<strong>{batch.productName}</strong></span>
        </div>
        <h3>Etapas do lote</h3>
        {NAMES.map((name, index) => {
          const completion = state?.completions.find(item => item.stage === index + 1);
          return <div className={`caramelo-stages__step ${completion ? "is-done" : state?.current === index + 1 && !state.finishedAt ? "is-current" : ""}`} key={name}>
            <strong>{String(index + 1).padStart(2, "0")} {name}</strong>
            <small>{completion ? `Concluída · ${completion.operator} · ${time(completion.at)}` : state?.current === index + 1 && !state.finishedAt ? "Em andamento" : "Aguardando início"}</small>
          </div>;
        })}
      </div>
      <div className="caramelo-stages__panel">
        <h3>Análises · {NAMES[(state?.current ?? 1) - 1]}</h3>
        <div className="caramelo-stages__analysis-actions">
          <button type="button" className="secondary" onClick={onCapture} disabled={!canAdvance || !!state?.finishedAt}>Selecionar análise ⌄</button>
          <button type="button" className="secondary" onClick={onCapture} disabled={!canAdvance || !!state?.finishedAt}>+ Registrar resultado</button>
        </div>
        <div className="caramelo-stages__reading-heading" aria-hidden="true"><span>Análise</span><span>Hora</span><span>Resultado</span></div>
        <div className="caramelo-stages__readings">
          {history?.sessions.flatMap(session => session.readings
            .filter(reading => reading.carameloStageNumber === state?.current)
            .map(reading => <div key={`${session.id}-${reading.id}`}>
              <span>{reading.equipmentName}</span><time>{time(reading.capturedAt)}</time>
              <strong>{reading.valueParsed ?? reading.valueRaw}</strong>
            </div>))}
        </div>
        {!state?.finishedAt && <>
          <label className="checkbox caramelo-stages__confirmation">
            <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
            Confirmo que as análises desta etapa são suficientes
          </label>
          <button type="button" disabled={!confirmed || pending || !canAdvance || !state || batch.completed}
            onClick={() => void advance()}>
            {pending ? "Concluindo…" : state?.current === 4 ? "Concluir processo do lote" : "Concluir etapa e avançar"}
          </button>
        </>}
        {error && <p role="alert" className="error">{error}</p>}
      </div>
      <div className="caramelo-stages__panel">
        <h3>Relatório do lote</h3>
        {NAMES.map((name, index) => {
          const readings = history?.sessions.flatMap(session => session.readings
            .filter(reading => reading.carameloStageNumber === index + 1)
            .map(reading => ({ reading, session }))) ?? [];
          const completion = state?.completions.find(item => item.stage === index + 1);
          return <div className="caramelo-stages__report-section" key={name}>
            <strong>{String(index + 1).padStart(2, "0")} {name}</strong>
            {readings.map(({ reading, session }) => <div key={reading.id}>
              <span>{reading.equipmentName}</span><time>{time(reading.capturedAt)}</time>
              <span>{reading.valueParsed ?? reading.valueRaw}</span>
              <small>{session.operatorName ?? session.operatorLogin ?? "—"}</small>
            </div>)}
            {!readings.length && <small>{index + 1 > (state?.current ?? 1) ? "Aguardando início" : "Sem análises vinculadas à etapa"}</small>}
            {completion && <small>Concluída por {completion.operator} às {time(completion.at)}</small>}
          </div>;
        })}
        {history?.sessions.some(session => session.readings.some(reading => !reading.carameloStageNumber)) &&
          <small>Leituras anteriores à implantação permanecem no histórico, sem etapa atribuída.</small>}
      </div>
    </div>}
    {open && <details className="caramelo-stages__operations">
      <summary>Operações adicionais do lote</summary>
      <button type="button" className="secondary" onClick={onPrint}>Imprimir código de barras</button>
      {state?.finishedAt && <label className="checkbox">
        <input type="checkbox" checked={Boolean(batch.completed)} disabled={!canMarkCompleted}
          onChange={event => onCompletedChange(event.target.checked)} /> Lote concluído
      </label>}
      {canFinalize && <button type="button" className="secondary" onClick={onClose}>Finalizar lote</button>}
    </details>}
  </section>;
}
