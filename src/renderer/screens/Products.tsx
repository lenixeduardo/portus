import React, { useEffect, useState } from "react";
import type { Product } from "../../shared/types";
import { Modal } from "../components/Modal";

type EditState =
  | { mode: "create" }
  | { mode: "edit"; product: Product }
  | null;

export function Products() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [edit, setEdit] = useState<EditState>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const list = await window.api.products.list();
      setProducts(list);
      setError(null);
    } catch (error) {
      setProducts([]);
      setError(error instanceof Error ? error.message : "Falha ao consultar PostgreSQL central.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
  }, []);

  async function handleDelete(p: Product) {
    if (!confirm(`Desativar o produto "${p.name}"? O histórico de lotes será preservado.`)) return;
    const res = await window.api.products.remove(p.id);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError(null);
    reload();
  }

  const query = normalizeSearch(search.trim());
  const codeQuery = query.replace(/[.\s-]/g, "");
  const visibleProducts = query ? products.filter(product => {
    const value = normalizeSearch(product.description ?? "");
    return normalizeSearch(product.name).includes(query) || value.includes(query)
      || (/^\d+$/.test(codeQuery) && value.replace(/[.\s-]/g, "").includes(codeQuery));
  }) : products;

  return (
    <>
      <div className="page-actions">
        {error && <div className="alert">{error}</div>}
        <input
          className="product-search"
          type="search"
          aria-label="Buscar produtos"
          placeholder="Buscar por nome ou valor"
          value={search}
          onChange={event => setSearch(event.target.value)}
        />
        <button onClick={() => setEdit({ mode: "create" })}>+ Novo Produto</button>
      </div>

      <div className="card">
        <table className="data-table">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Valor</th>
              <th>Criado em</th>
              <th style={{ width: 140 }}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={4} className="muted">Carregando...</td></tr>
            )}
            {!loading && visibleProducts.length === 0 && (
              <tr><td colSpan={4} className="muted">
                {products.length === 0 ? "Nenhum produto cadastrado." : "Nenhum produto encontrado para a busca."}
              </td></tr>
            )}
            {visibleProducts.map((p) => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong></td>
                <td className="muted mono">{p.description ?? "—"}</td>
                <td className="muted mono" style={{ fontSize: 12 }}>{formatDate(p.createdAt)}</td>
                <td>
                  <button className="link" onClick={() => setEdit({ mode: "edit", product: p })}>Editar</button>
                  <button className="link danger" onClick={() => handleDelete(p)}>Excluir</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {edit && (
        <ProductFormModal
          initial={edit.mode === "edit" ? edit.product : null}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            setError(null);
            reload();
          }}
        />
      )}
    </>
  );
}

interface FormProps {
  initial: Product | null;
  onClose: () => void;
  onSaved: () => void;
}

function ProductFormModal({ initial, onClose, onSaved }: FormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [minimum, setMinimum] = useState(initial?.colorMin?.toString() ?? "");
  const [maximum, setMaximum] = useState(initial?.colorMax?.toString() ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const colorMin = minimum.trim() ? Number(minimum.replace(",", ".")) : undefined;
    const colorMax = maximum.trim() ? Number(maximum.replace(",", ".")) : undefined;
    if ([colorMin, colorMax].some(v => v != null && !Number.isFinite(v))) {
      setError("Informe valores numéricos para a cor."); return;
    }
    if (colorMin != null && colorMax != null && colorMin > colorMax) {
      setError("Cor mínima deve ser menor ou igual à máxima."); return;
    }
    setSaving(true);
    setError(null);
    const input = { name, description, colorMin, colorMax };
    const res = initial
      ? await window.api.products.update(initial.id, input)
      : await window.api.products.create(input);
    setSaving(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSaved();
  }

  return (
    <Modal
      title={initial ? "Editar Produto" : "Novo Produto"}
      onClose={onClose}
      footer={
        <>
          <button className="secondary" onClick={onClose}>Cancelar</button>
          <button onClick={submit} disabled={saving}>
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </>
      }
    >
      <form onSubmit={submit}>
        <div className="field">
          <label>Nome</label>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="field">
          <label>Valor</label>
          <input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mono"
            placeholder="ex.: 1110.6502.0008"
          />
          <small className="muted">Código identificador usado na leitura do código de barras.</small>
        </div>
        {error && <div className="error">{error}</div>}
        <fieldset>
          <legend>Caramelização · leitura do espectrofotômetro</legend>
          <label className="field">Cor mínima<input inputMode="decimal" value={minimum} onChange={e=>setMinimum(e.target.value)} /></label>
          <label className="field">Cor máxima<input inputMode="decimal" value={maximum} onChange={e=>setMaximum(e.target.value)} /></label>
          <small>Preencha os dois limites para habilitar os avisos de coleta.</small>
        </fieldset>
        <button type="submit" style={{ display: "none" }} />
      </form>
    </Modal>
  );
}

function normalizeSearch(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
}

function formatDate(iso: string): string {
  const normalized = /(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? iso : iso.replace(" ", "T") + "Z";
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("pt-BR");
}
