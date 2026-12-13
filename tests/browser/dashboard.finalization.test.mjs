import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { after, before, test } from "node:test";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../", import.meta.url));
const baseURL = "http://127.0.0.1:5181";
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
let vite;
let browser;
let log = "";

before(async () => {
  vite = spawn(process.execPath, [join(root, "node_modules/vite/bin/vite.js"),
    "--configLoader", "runner", "--host", "127.0.0.1", "--port", "5181", "--strictPort"],
  { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [vite.stdout, vite.stderr]) stream.on("data", data => { log += data; });
  const deadline = Date.now() + 45000;
  while (true) {
    if (vite.exitCode !== null || Date.now() > deadline) throw new Error(log);
    try { if ((await fetch(baseURL)).ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({ headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined });
});

after(async () => { await browser?.close(); if (vite?.exitCode === null) vite.kill(); });

async function openDashboard({ completed = true, historicalBarcode = false, role = "operator", sectorCode = "LABORATORY" } = {}) {
  const page = await browser.newPage();
  await page.addInitScript(({ appVersion, completed, historicalBarcode, role, sectorCode }) => {
    localStorage.setItem("portus:last-seen-version", appVersion);
    const user = { id: 1, username: "lab", role, sectorCode, laboratoryProfile: "capture" };
    const batch = { id: 1, code: "93525", productId: 1, productName: "Produto", status: "open", completed,
      openedAt: "2026-10-14T12:00:00Z", operatorName: "Operador", readingsCount: 1 };
    window.requests = [];
    window.barcodeRequests = [];
    window.createdBatches = [];
    window.batchFinalized = false;
    window.api = {
      auth: { currentUser: async () => user, logout: async () => {} },
      setup: { status: async () => ({ configured: true, available: true, required: true, mode: "central", supported: true, setupCompleted: true }) },
      updates: { check: async () => null, verify: async () => ({ status: "current" }) },
      capture: { onEnded: () => () => {}, isActive: async () => false },
      equipments: { list: async () => [
        { id: 1, name: "Balança de precisão", slotIndex: 1, enabled: true },
        { id: 2, name: "Viscosímetro", slotIndex: 2, enabled: true }
      ] },
      products: { list: async () => [
        { id: 1, name: "Açúcar refinado", description: "1220.0330.0001", createdAt: "2026-10-14T12:00:00Z" },
        { id: 2, name: "Produto distinto", description: "1220.0330.0002", createdAt: "2026-10-14T12:00:00Z" }
      ] },
      users: { findByBarcode: async () => null }, log: { error: async () => {} },
      central: { status: async () => ({ configured: true, available: true, required: true }),
        batches: { listOpen: async () => window.batchFinalized ? [] : [batch, ...window.createdBatches],
          findByCode: async (code) => code === batch.code ? batch : null,
          create: async ({ code, productId }) => {
            const created = { ...batch, id: 2, code, productId, completed: false };
            window.createdBatches.push(created);
            return { ok: true, data: created };
          },
          findByBarcode: async (barcode) => {
            window.barcodeRequests.push(barcode);
            if (historicalBarcode && barcode === "1220.0330.0001-93525") {
              return { ok: true, data: { ...batch, code: "93525", productId: 9, productName: "Cadastro histórico" } };
            }
            return barcode.endsWith("93526")
              ? { ok: false, error: "A etiqueta corresponde a mais de um lote." }
              : { ok: true, data: null };
          },
          finalize: (id, justification) => new Promise((resolve, reject) => window.requests.push({ id, justification, resolve, reject })) } }
    };
  }, { appVersion: version, completed, historicalBarcode, role, sectorCode });
  await page.goto(baseURL);
  return page;
}

test("laboratory finalization stays pending, preserves errors and allows retry", async () => {
  const page = await openDashboard();
  try {
    await scanExistingBatch(page);
    await page.getByRole("button", { name: "Finalizar lote", exact: true }).click();
    await page.locator("#batch-close-justification").fill("Análises do laboratório aprovadas");
    const dialog = page.locator(".modal-card");
    await dialog.getByRole("button", { name: "Finalizar lote", exact: true }).click();
    await page.waitForFunction(() => window.requests.length === 1);
    assert.equal(await dialog.count(), 1, "confirmation must stay visible until the server responds");
    assert.equal(await dialog.getByRole("button", { name: "Finalizando…" }).isDisabled(), true);
    await page.evaluate(() => window.requests[0].reject(new Error("Conexão interrompida")));
    await dialog.getByRole("alert").filter({ hasText: "Conexão interrompida" }).waitFor();
    assert.equal(await page.locator("#batch-close-justification").inputValue(), "Análises do laboratório aprovadas");
    await dialog.getByRole("button", { name: "Finalizar lote", exact: true }).click();
    await page.waitForFunction(() => window.requests.length === 2);
    await page.evaluate(() => window.requests[1].resolve({ ok: false, error: "Marque Lote concluído antes de finalizar" }));
    await dialog.getByRole("alert").filter({ hasText: "Marque Lote concluído" }).waitFor();
    await dialog.getByRole("button", { name: "Finalizar lote", exact: true }).click();
    await page.waitForFunction(() => window.requests.length === 3);
    await page.evaluate(() => { window.batchFinalized = true; window.requests[2].resolve({ ok: true, data: { id: 1, status: "closed" } }); });
    await dialog.waitFor({ state: "detached" });
    await page.waitForFunction(() => !document.querySelector(".batch-row"));
  } finally { await page.close(); }
});


test("equipment selection starts empty each time the capture dialog opens", async () => {
  const page = await openDashboard({ completed: false });
  try {
    await page.getByRole("button", { name: "Leitura por Código de Barras" }).click();
    await scanExistingBatch(page);
    const reading = page.getByRole("button", { name: "Iniciar leitura", exact: true });
    const dialog = page.locator(".modal-card").filter({ hasText: "Selecionar Equipamentos" });
    const confirm = dialog.getByRole("button", { name: "Iniciar Captura", exact: true });
    const balance = dialog.locator("li").filter({ hasText: "Balança de precisão" }).getByRole("checkbox");

    await reading.click();
    await dialog.getByText("Viscosímetro", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("checkbox", { checked: true }).count(), 0);
    assert.equal(await confirm.isDisabled(), true);

    await balance.check();
    assert.equal(await dialog.getByRole("checkbox", { checked: true }).count(), 1);
    assert.equal(await confirm.isEnabled(), true);

    await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
    await reading.click();
    await dialog.getByText("Viscosímetro", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("checkbox", { checked: true }).count(), 0);
    assert.equal(await confirm.isDisabled(), true);
  } finally { await page.close(); }
});


test("scanner reuses an existing batch associated with an archived product", async () => {
  const page = await openDashboard({ completed: false, historicalBarcode: true, role: "admin", sectorCode: "ADMIN" });
  try {
    await page.getByRole("button", { name: "Novo Lote por Código de Barras" }).click();
    const dialog = page.locator(".modal-card").filter({ hasText: "Scanner de Código de Barras" });
    const input = dialog.getByRole("textbox");
    await input.fill("1220.0330.0001-93526");
    await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
    await dialog.getByText("A etiqueta corresponde a mais de um lote.").waitFor();

    await input.fill("1220.0330.0001-93525");
    await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
    await dialog.getByText("Cadastro histórico", { exact: true }).waitFor();
    assert.equal(await dialog.getByRole("button", { name: "Confirmar novo lote" }).count(), 0);
  } finally { await page.close(); }
});

async function scanLabel(page, code) {
  await page.evaluate(label => {
    const target = document.activeElement ?? document.body;
    for (const key of [...label, "Enter"]) {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    }
  }, code);
}

async function scanExistingBatch(page) {
  await page.getByText("Pronto para leitura", { exact: true }).waitFor();
  const input = page.locator(".modal-card #barcode-input");
  if (await input.count()) {
    await input.fill("93525");
    await input.press("Enter");
  } else {
    await scanLabel(page, "93525");
  }
  await page.locator(".batch-row").waitFor();
}

test("production sees only the header until a scan and must confirm a new lot", async () => {
  const page = await openDashboard({ completed: false, sectorCode: "PRODUCTION" });
  try {
    await page.getByText("Pronto para leitura", { exact: true }).waitFor();
    assert.equal(await page.locator(".batch-row, .batch-list-controls").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Simular Scan" }).count(), 0);
    await page.getByRole("button", { name: "Leitura por Código de Barras" }).click();
    const dialog = page.locator(".modal-card");
    const input = dialog.getByRole("textbox", { name: "Código de barras" });
    await input.waitFor();
    assert.equal(await input.evaluate(el => document.activeElement === el), true);

    const label = "1220.0330.0001-93527";
    await page.keyboard.type(label, { delay: 110 });
    assert.equal(await input.inputValue(), label);
    assert.deepEqual(await page.evaluate(() => window.barcodeRequests), []);
    await input.press("Enter");
    const confirm = dialog.getByRole("button", { name: "Confirmar novo lote" });
    await confirm.waitFor();
    assert.equal(await dialog.getByRole("textbox").count(), 0);
    assert.deepEqual(await page.evaluate(() => window.createdBatches), []);
    await confirm.click();
    await page.locator(".batch-row").getByText("#93527", { exact: true }).waitFor();
    assert.equal(await page.locator(".batch-row").count(), 1);
  } finally { await page.close(); }
});

test("products can be found by name without accents or by identifier", async () => {
  const page = await openDashboard({ role: "supervisor", sectorCode: "ADMIN" });
  try {
    await page.getByRole("button", { name: "Produtos", exact: true }).click();
    await page.getByText("Açúcar refinado", { exact: true }).waitFor();
    const search = page.getByRole("searchbox", { name: "Buscar produtos" });
    await search.fill("ACUCAR");
    assert.equal(await page.getByText("Produto distinto", { exact: true }).count(), 0);
    assert.equal(await page.getByText("Açúcar refinado", { exact: true }).count(), 1);
    await search.fill("122003300002");
    assert.equal(await page.getByText("Açúcar refinado", { exact: true }).count(), 0);
    await page.getByRole("row").filter({ hasText: "Produto distinto" }).getByRole("button", { name: "Editar" }).click();
    await page.getByRole("heading", { name: "Editar Produto" }).waitFor();
  } finally { await page.close(); }
});


for (const sectorCode of ["LABORATORY", "PRODUCTION"]) {
  test(`${sectorCode}: operational reader accepts native input, Tab and manual confirmation`, async () => {
    const page = await openDashboard({ completed: false, sectorCode });
    try {
      await page.getByText("Pronto para leitura", { exact: true }).waitFor();
      assert.equal(await page.locator(".batch-row").count(), 0);
      await page.getByRole("button", { name: "Leitura por Código de Barras" }).click();
      const dialog = page.locator(".modal-card");
      const input = dialog.getByRole("textbox", { name: "Código de barras" });
      await input.waitFor();
      assert.equal(await input.evaluate(el => document.activeElement === el), true);
      await page.keyboard.type("1220.0330.0001-93525", { delay: 110 });
      assert.equal(await input.inputValue(), "1220.0330.0001-93525");
      await input.press("Tab");
      await page.locator(".batch-row").getByText("#93525", { exact: true }).waitFor();
      assert.equal(await page.locator(".batch-row").count(), 1);
      await page.getByRole("button", { name: "Limpar lote" }).click();
      assert.equal(await page.locator(".batch-row").count(), 0);
      await page.getByRole("button", { name: "Leitura por Código de Barras" }).click();
      await input.fill("93525");
      await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
      await page.locator(".batch-row").getByText("#93525", { exact: true }).waitFor();
      assert.equal(await page.locator(".batch-row").count(), 1);
    } finally { await page.close(); }
  });
}

test("RF-05 · rejeita faixa invertida e aceita limites iguais com vírgula", async () => {
  const page = await openDashboard({role:"supervisor",sectorCode:"ADMIN"});
  try {
    await page.evaluate(()=>{
      window.api.products.update=async(id,input)=>{
        window.requests.push({id,...input});
        return {ok:true,data:input};
      };
    });
    await page.getByRole("button",{name:"Produtos",exact:true}).click();
    await page.getByRole("row").filter({hasText:"Produto distinto"}).getByRole("button",{name:"Editar"}).click();
    await page.getByLabel("Cor mínima").fill("12");
    await page.getByLabel("Cor máxima").fill("10");
    const save=page.getByRole("button",{name:"Salvar",exact:true});
    await save.click();
    await page.getByText("Cor mínima deve ser menor ou igual à máxima.").waitFor({timeout:3000});
    assert.equal(await page.evaluate(()=>window.requests.length),0);
    await page.getByLabel("Cor mínima").fill("10,0");
    await save.click();
    assert.deepEqual(await page.evaluate(()=>window.requests.map(r=>[r.id,r.colorMin,r.colorMax])),[[2,10,10]]);
  } finally {await page.close();}
});
