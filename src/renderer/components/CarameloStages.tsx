import { useEffect, useRef, useState } from "react";
import type { BatchHistory, BatchWithProduct, CarameloStageState } from "../../shared/ipc";
import { BarcodeDisplay } from "./BarcodeDisplay";
import { ArrowRight, Check, ChevronDown, ChevronRight, Circle, Minus, Clock3, FileText, FlaskConical, Printer, UserRound } from "lucide-react";

const NAMES = ["Inversão", "Caramelização", "Evaporação", "Ajuste final"];
const time = (value: string) => new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit"
}).format(new Date(value));

export function CarameloStages({ batch, canAdvance, onCapture, onAdvanced, expandInitially,
  onPrintReport, onClose, canFinalize, canMarkCompleted, onCompletedChange }: {
  batch: BatchWithProduct;
  canAdvance: boolean;
  onCapture: () => void;
  onAdvanced: () => void;
  expandInitially: boolean;
  onPrintReport: () => void;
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
  const [confirmedStage, setConfirmedStage] = useState<number | null>(null);
  const [releaseChecked, setReleaseChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [selectedEquipment, setSelectedEquipment] = useState("");
  useEffect(() => setSelectedEquipment(""), [batch.id, state?.current, state?.finalAnalysisRelease]);
  const isReleaseReading = (reading: { carameloStageNumber?: number; capturedAt: string }) =>
    !!state?.finalAnalysisRelease && !!state.releasedAt && !reading.carameloStageNumber
      && new Date(reading.capturedAt).getTime() >= new Date(state.releasedAt).getTime();
  const stageReadings = history?.sessions.flatMap(session => session.readings
    .filter(reading => state?.finalAnalysisRelease ? isReleaseReading(reading) : reading.carameloStageNumber === state?.current)) ?? [];
  const equipmentNames = [...new Set(stageReadings.map(reading => reading.equipmentName))].sort((a, b) => a.localeCompare(b, "pt-BR"));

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

  const confirmed = !!state && confirmedStage === state.current;

  async function advance() {
    if (!state || !confirmed || pending || !canAdvance || state.finishedAt || state.finalAnalysisRelease || batch.completed) return;
    setPending(true);
    setError("");
    try {
      const result = await window.api.central.batches.advanceCarameloStage(batch.id, state.current);
      if (!result.ok) { setError(result.error); return; }
      setState(result.data);
      setConfirmedStage(null);
      onAdvanced();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível concluir a etapa.");
    } finally { setPending(false); }
  }

  async function release() {
    if (!state || !releaseChecked || pending || !canAdvance || state.finalAnalysisRelease || batch.completed) return;
    setPending(true);
    setError("");
    try {
      const result = await window.api.central.batches.releaseForFinalAnalysis(batch.id);
      if (!result.ok) { setError(result.error); return; }
      setState(result.data);
      setReleaseChecked(false);
      onAdvanced();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível liberar a análise final.");
    } finally { setPending(false); }
  }

  return <section className="caramelo-stages" aria-label="Etapas de produção do caramelo">
    <header className="caramelo-stages__header">
      <button type="button" className="secondary caramelo-stages__toggle" aria-expanded={open}
        onClick={() => setOpen(value => !value)}>
        {open ? <ChevronDown size={20} aria-hidden="true" /> : <ChevronRight size={20} aria-hidden="true" />} #{batch.code} · {batch.productName}
      </button>
      <span className="caramelo-stages__operator"><UserRound size={16} aria-hidden="true" /> Operador: {batch.operatorName}</span>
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
        <h3>Etapas de produção</h3>
        {state?.finalAnalysisRelease && <p>{state.finishedAt
          ? "Liberação para análise final registrada após a conclusão das quatro etapas."
          : "Liberação para análise final registrada. As etapas restantes foram dispensadas."}</p>}
        {state?.caramel && <p>Caramelização · {state.caramel.total} capturas válidas</p>}
        <div className="caramelo-stages__timeline">{NAMES.map((name, index) => {
          const completion = state?.completions.find(item => item.stage === index + 1);
          const current = !state?.finalAnalysisRelease && state?.current === index + 1 && !state.finishedAt;
          const dispensed = !completion && !!state?.finalAnalysisRelease;
          return <div className={`caramelo-stages__step ${completion ? "is-done" : current ? "is-current" : dispensed ? "is-dispensed" : ""}`} key={name}>
            <span className="caramelo-stages__step-icon" aria-hidden="true" style={dispensed ? { color: "#d4a72c", borderColor: "#d4a72c", backgroundColor: "rgba(212, 167, 44, 0.12)" } : undefined}>{completion ? <Check size={14} /> : current ? <Clock3 size={14} /> : dispensed ? <Minus size={14} strokeWidth={2.5} /> : <Circle size={16} />}</span>
            <span className="caramelo-stages__step-body"><strong>{String(index + 1).padStart(2, "0")} {name}</strong><small> · {completion ? "Concluída" : state?.finalAnalysisRelease ? "Dispensada" : state?.current === index + 1 && !state.finishedAt ? "Em andamento" : "Pendente"}</small></span>
          </div>;
        })}</div>
      </div>
      <div className="caramelo-stages__panel">
        <h3><FlaskConical size={22} aria-hidden="true" /> Análises · {state?.finalAnalysisRelease ? "Liberação" : NAMES[(state?.current ?? 1) - 1]}</h3>
        <div className="caramelo-stages__analysis-actions">
          <label className="caramelo-stages__analysis-filter">
            <span className="sr-only">Selecionar análise por equipamento</span>
            <select aria-label="Selecionar análise por equipamento" value={selectedEquipment}
              onChange={event => setSelectedEquipment(event.target.value)}>
              <option value="">Selecionar análise</option>
              {equipmentNames.map(name => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <button type="button" className="secondary" onClick={onCapture} disabled={!canAdvance || (!!state?.finishedAt && !state.finalAnalysisRelease) || batch.completed}>+ Registrar resultado</button>
        </div>
        <div className="caramelo-stages__reading-heading" aria-hidden="true"><span>Análise</span><span>Hora</span><span>Resultado</span></div>
        <div className="caramelo-stages__readings">
          {history?.sessions.flatMap(session => session.readings
            .filter(reading => (state?.finalAnalysisRelease ? isReleaseReading(reading) : reading.carameloStageNumber === state?.current) && (!selectedEquipment || reading.equipmentName === selectedEquipment))
            .map(reading => <div key={`${session.id}-${reading.id}`}>
              <span>{reading.equipmentName}</span><time>{time(reading.capturedAt)}</time>
              <strong>{reading.valueParsed ?? reading.valueRaw}</strong>
            </div>))}
        </div>
        {!state?.finishedAt && !state?.finalAnalysisRelease && <>
          <p className="muted">{state?.current === 2 ? "Você pode concluir a Caramelização a qualquer momento, mesmo sem capturas. A sessão em andamento será encerrada." : state?.current === 3
            ? "A análise de Evaporação é opcional. Confirme para seguir ao Ajuste final."
            : "Para avançar, conclua uma captura de Produção com uma análise válida desta etapa."}</p>
          <label className="checkbox caramelo-stages__confirmation">
            <input type="checkbox" checked={confirmed} disabled={!state || pending} onChange={event => setConfirmedStage(event.target.checked ? state?.current ?? null : null)} />
            {state?.current === 2 ? "Confirmo a conclusão da Caramelização" : state?.current === 3 ? "Confirmo a conclusão da etapa de Evaporação" : "Confirmo que as análises desta etapa são suficientes"}
          </label>
          <button type="button" disabled={!confirmed || pending || !canAdvance || !state || batch.completed}
            onClick={() => void advance()}>
            {pending ? "Concluindo…" : state?.current === 4 ? "Concluir processo do lote" : <><ArrowRight size={18} aria-hidden="true" /> Concluir etapa e avançar</>}
          </button>
        </>}
        {state && !state.finalAnalysisRelease && <>
          <label className="checkbox caramelo-stages__confirmation">
            <input type="checkbox" checked={releaseChecked} disabled={!canAdvance || pending || batch.completed}
              onChange={event => setReleaseChecked(event.target.checked)} /> Liberação para análise final
          </label>
          {releaseChecked && <button type="button" disabled={pending || !canAdvance || batch.completed} onClick={() => void release()}>
            {pending ? "Liberando…" : "Confirmar liberação para análise final"}
          </button>}
        </>}
        {error && <p role="alert" className="error">{error}</p>}
      </div>
      <div className="caramelo-stages__panel">
        <h3><FileText size={21} aria-hidden="true" /> Relatório do lote</h3>
        <button type="button" className="secondary caramelo-stages__print-report" onClick={onPrintReport}>
          <Printer size={14} aria-hidden="true" /> Imprimir relatório
        </button>
        {NAMES.map((name, index) => {
          const readings = history?.sessions.flatMap(session => session.readings
            .filter(reading => reading.carameloStageNumber === index + 1)
            .map(reading => reading)) ?? [];
          const completion = state?.completions.find(item => item.stage === index + 1);
          const current = !state?.finalAnalysisRelease && state?.current === index + 1 && !state.finishedAt;
          return <div className={`caramelo-stages__report-section ${completion ? "is-done" : current ? "is-current" : ""}`} key={name}>
            <strong><span className="caramelo-stages__report-icon" aria-hidden="true">{completion ? <Check size={14} /> : current ? <Clock3 size={14} /> : <Circle size={16} />}</span>{String(index + 1).padStart(2, "0")} {name}{current && <em>Em andamento</em>}{!completion && state?.finalAnalysisRelease && <em>Dispensada</em>}</strong>
            {readings.map(reading => <div key={reading.id}>
              <span>{reading.equipmentName}</span><time>{time(reading.capturedAt)}</time>
              <span>{reading.valueParsed ?? reading.valueRaw}</span>
            </div>)}
            {!readings.length && <small>{state?.finalAnalysisRelease && !completion ? "Etapa dispensada" : index + 1 > (state?.current ?? 1) ? "Aguardando início" : "Sem análises vinculadas à etapa"}</small>}
            {completion && <small>Concluída por {completion.operator} às {time(completion.at)}</small>}
          </div>;
        })}
        {state?.finalAnalysisRelease && <div className="caramelo-stages__report-section">
          <strong>Análise de liberação</strong>
          {history?.sessions.flatMap(session => session.readings.filter(isReleaseReading).map(reading =>
            <div key={reading.id}><span>{reading.equipmentName}</span><time>{time(reading.capturedAt)}</time>
              <span>{reading.valueParsed ?? reading.valueRaw}</span></div>))}
          {!history?.sessions.some(session => session.readings.some(isReleaseReading)) && <small>Aguardando análises de liberação</small>}
        </div>}
        {history?.sessions.some(session => session.readings.some(reading => !reading.carameloStageNumber && !isReleaseReading(reading))) &&
          <small>Leituras anteriores à implantação permanecem no histórico, sem etapa atribuída.</small>}
      </div>
    </div>}
    {open && <details className="caramelo-stages__operations">
      <summary>Operações adicionais do lote</summary>
      {(state?.finishedAt || state?.finalAnalysisRelease) && <label className="checkbox">
        <input type="checkbox" checked={Boolean(batch.completed)} disabled={!canMarkCompleted}
          onChange={event => onCompletedChange(event.target.checked)} /> Lote concluído
      </label>}
      {canFinalize && <button type="button" className="secondary" onClick={onClose}>Finalizar lote</button>}
    </details>}
  </section>;
}
