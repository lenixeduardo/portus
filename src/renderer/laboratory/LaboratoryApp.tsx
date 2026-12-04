import { useEffect, useState } from "react";
import type { User } from "../../shared/types";
import type { BatchWithProduct } from "../../shared/ipc";
import { Login } from "../screens/Login";
import { LaboratoryBatchPanel, canOpenLaboratory } from "../components/LaboratoryBatchPanel";
import "../styles.css";

export function LaboratoryApp() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [blocked, setBlocked] = useState("");
  const [error, setError] = useState("");
  const [batches, setBatches] = useState<BatchWithProduct[]>([]);
  const [selected, setSelected] = useState<BatchWithProduct | null>(null);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const gate = await window.api.updates.verify();
        if (gate.status !== "current") throw new Error("Atualize o PORTUS antes de acessar o módulo.");
        const setup = await window.api.setup.status();
        if (!setup.configured || !setup.available || (setup.supported && !setup.setupCompleted))
          throw new Error("Configure a base central no PORTUS antes de acessar o módulo.");
        const current = await window.api.auth.currentUser();
        if (active) setUser(current);
      } catch (err) {
        if (active) setBlocked(err instanceof Error ? err.message : "Módulo indisponível.");
      } finally { if (active) setReady(true); }
    }
    void initialize();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setSelected(null);
    setBatches([]);
    setError("");
    if (!user || !canOpenLaboratory(user)) return;
    let active = true;
    async function load() {
      try {
        const [open, all] = await Promise.all([window.api.central.batches.listOpen(), window.api.central.batches.listAll()]);
        if (active) setBatches([...new Map([...open, ...all].map(batch => [batch.id, batch])).values()]);
      } catch { if (active) setError("Não foi possível consultar os lotes."); }
    }
    void load();
    return () => { active = false; };
  }, [user]);

  async function logout() {
    try { await window.api.auth.logout(); setUser(null); }
    catch { setError("Não foi possível encerrar a sessão."); }
  }

  if (!ready) return <main role="status">Carregando módulo laboratorial…</main>;
  if (blocked) return <main role="alert">{blocked} Feche esta janela e abra o PORTUS normalmente.</main>;
  if (!user) return <Login onAuthenticated={setUser} onUpdateFound={() => setBlocked("Atualização obrigatória.")} />;
  return <main style={{ maxWidth: 1200, margin: "0 auto", padding: 24 }}>
    <header style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
      <h1>PORTUS — Módulo laboratorial</h1>
      <button type="button" onClick={() => void logout()}>Sair</button>
    </header>
    {error && <p role="alert">{error}</p>}
    {!canOpenLaboratory(user) ? <p role="alert">Acesso não autorizado ao módulo laboratorial.</p> : <>
      <label>Lote <select value={selected?.id ?? ""} onChange={event => setSelected(batches.find(batch => String(batch.id) === event.target.value) ?? null)}>
        <option value="">Selecione o lote</option>
        {batches.map(batch => <option key={batch.id} value={batch.id}>{batch.code} — {batch.productName} — {batch.status}</option>)}
      </select></label>
      {selected && <LaboratoryBatchPanel key={selected.id} batchId={selected.id} batchCode={selected.code} onClose={() => setSelected(null)} />}
    </>}
  </main>;
}
