import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../", import.meta.url));
const version = JSON.parse(await readFile(join(root, "package.json"), "utf8")).version;
const baseURL = "http://127.0.0.1:5173";
const screenshotDir = join(root, "test-results", "browser");
let vite;
let browser;
let viteLog = "";

async function waitForVite() {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (vite.exitCode !== null) throw new Error(`Vite encerrou antes de iniciar:\n${viteLog}`);
    try {
      const response = await fetch(baseURL);
      if (response.ok) return;
    } catch {
      // Servidor ainda iniciando.
    }
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`Vite não respondeu em 45s:\n${viteLog}`);
}

before(async () => {
  await mkdir(screenshotDir, { recursive: true });
  vite = spawn(process.execPath, [
    join(root, "node_modules", "vite", "bin", "vite.js"),
    "--configLoader", "runner",
    "--host", "127.0.0.1", "--port", "5173", "--strictPort"
  ], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [vite.stdout, vite.stderr]) {
    stream.on("data", data => { viteLog += String(data).slice(-4000); });
  }
  await waitForVite();
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined
  });
});

after(async () => {
  await browser?.close();
  if (vite && vite.exitCode === null) vite.kill();
});

const fixtures = [
  {
    id: 1, code: "1210.0410.00142", productId: 1,
    productName: "CORPAL DPC PR. ATIVO", status: "open", completed: false,
    openedAt: "2026-10-12T15:58:00", operatorName: "ISABELA.OLIVEIRA",
    readingsCount: 0, productionClosed: false, laboratoryClosed: false,
    readingPreviews: []
  },
  {
    id: 2, code: "SIM-2026-3222", productId: 2,
    productName: "PRODUTO INDUSTRIAL COM NOME EXTENSO PARA VALIDAR A QUEBRA DE LINHA SEM CARACTERES OCULTOS",
    status: "open", completed: false, openedAt: "2026-10-09T15:37:00",
    operatorName: "admin", readingsCount: 5, productionClosed: false,
    laboratoryClosed: false, readingPreviews: []
  }
];

async function openDashboard(width, height, role = "admin", sectorCode = "ADMIN", shownBatches = fixtures) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(({ appVersion, batches, role, sectorCode }) => {
    localStorage.setItem("portus:last-seen-version", appVersion);
    // These scenarios exercise navigation after the Master backup tutorial has been acknowledged.
    localStorage.setItem("portus:admin-backup-guide:v1:1", "seen");
    localStorage.setItem("portus:theme", "dark");
    const user = {
      id: 1, username: "admin", displayName: "admin",
      role, sectorCode, active: true,
      createdAt: "2026-10-01T12:00:00"
    };
    const status = { configured: true, available: true, required: true, mode: "central" };
    window.api = {
      auth: { currentUser: async () => user, logout: async () => {} },
      setup: { status: async () => ({
        ...status, supported: true, setupCompleted: true, postgresBin: null,
        stationCode: "TESTE", postgresServiceStatus: "running"
      }) },
      updates: { check: async () => null, verify: async () => ({ status: "current" }) },
      history: { printBatch: async () => { window.__reportPrints = (window.__reportPrints || 0) + 1; return { ok: true, data: true }; } },
      colorMonitor: { caramelLive: async () => window.__caramel ?? [] },
      capture: { onEnded: () => () => {}, isActive: async () => false },
      central: {
        status: async () => status,
        batches: {
          listOpen: async () => batches,
          getCarameloStages: async () => ({ ok: true, data: {
            current: 2, completions: [{ stage: 1, operator: "Ana Souza", at: "2026-12-09T09:35:00Z" }]
          } })
        },
        history: { getBatch: async () => ({ ok: true, data: {
          batch: batches[0], sessions: [{ id: 1, startedAt: "2026-12-09T09:00:00Z", status: "completed",
            readings: [
              { id: 1, carameloStageNumber: 1, equipmentName: "pH", valueRaw: "2,30", capturedAt: "2026-12-09T09:10:00Z" },
              { id: 2, carameloStageNumber: 1, equipmentName: "pH", valueRaw: "2,80", capturedAt: "2026-12-09T09:25:00Z" },
              { id: 3, carameloStageNumber: 1, equipmentName: "Temperatura", valueRaw: "95 °C", capturedAt: "2026-12-09T09:30:00Z" },
              { id: 4, carameloStageNumber: 2, equipmentName: "Cor", valueRaw: "0,210", capturedAt: "2026-12-09T10:00:00Z" },
              { id: 5, carameloStageNumber: 2, equipmentName: "Cor", valueRaw: "0,320", capturedAt: "2026-12-09T10:50:00Z" },
              { id: 6, carameloStageNumber: 2, equipmentName: "Cor", valueRaw: "0,440", capturedAt: "2026-12-09T11:30:00Z" }
            ] }]
        } }) }
      },
      users: { findByBarcode: async () => null },
      settings: {
        getAll: async () => ({ station_code: "TESTE", installation_mode: "client" })
      },
      shell: {
        openDbUtility: async () => {
          window.__dbUtilityOpens = (window.__dbUtilityOpens || 0) + 1;
          return { ok: true, data: true };
        }
      },
      log: { error: async () => {} }
    };
  }, { appVersion: version, batches: shownBatches, role, sectorCode });
  await page.goto(baseURL, { waitUntil: "networkidle" });
  if (role !== "operator") await page.locator(".batch-row, .batch-row--caramelo").first().waitFor({ timeout: 15000 });
  return { page, errors };
}

test("Controle do caramelo no renderer real", async () => {
  const batch = { ...fixtures[0], code: "000123", productName: "Caramelo", operatorName: "Ana Souza", readingsCount: 6 };
  const { page, errors } = await openDashboard(1672, 940, "supervisor", "PRODUCTION", [batch]);
  try {
    await page.locator(".caramelo-stages__step").first().waitFor();
    assert.equal(await page.locator(".caramelo-stages__toggle").getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator(".caramelo-stages__panel").count(), 3);
    assert.match(await page.locator(".caramelo-stages__header").textContent(), /#000123 · Caramelo.*Operador: Ana Souza.*ABERTO/s);
    assert.equal(await page.locator(".caramelo-stages__barcode svg").count(), 1);
    assert.equal(await page.locator(".caramelo-stages__step").count(), 4);
    assert.match(await page.locator(".caramelo-stages__panel").nth(1).textContent(), /0,210.*0,320.*0,440/s);
    const captureButton = page.getByRole("button", { name: "+ Registrar resultado" });
    const actionsBounds = await page.locator(".caramelo-stages__analysis-actions").boundingBox();
    const captureBounds = await captureButton.boundingBox();
    assert.ok(actionsBounds && captureBounds && captureBounds.x >= actionsBounds.x
      && captureBounds.x + captureBounds.width <= actionsBounds.x + actionsBounds.width,
    "O botão de captura deve caber integralmente no painel de análises");
    await page.getByRole("combobox", { name: "Selecionar análise por equipamento" }).selectOption("Cor");
    assert.equal(await page.locator(".caramelo-stages__readings > div").count(), 3);
    await page.getByRole("button", { name: "Imprimir relatório" }).click();
    assert.equal(await page.evaluate(() => window.__reportPrints), 1);
    const advance = page.getByRole("button", { name: "Concluir etapa e avançar" });
    assert.equal(await advance.isDisabled(), true);
    await page.waitForTimeout(650);
    const bounds = await advance.boundingBox();
    assert.ok(bounds && bounds.y >= 0 && bounds.y + bounds.height <= 940,
      "Ação principal precisa ficar visível ao expandir as etapas");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      "Painéis não podem gerar rolagem horizontal");
    await page.screenshot({ path: join(screenshotDir, "caramelo-actual.png"), fullPage: true, animations: "disabled" });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});

for (const [label, width, height] of [
  ["desktop", 1600, 900],
  ["compacto", 1024, 768]
]) {
  test(`Dashboard real no Chromium — ${label}`, async () => {
    const { page, errors } = await openDashboard(width, height);
    try {
      assert.equal(await page.locator(".batch-row").count(), 1);
      assert.equal(await page.locator(".batch-row--caramelo").count(), 1);
      assert.match(await page.locator(".caramelo-stages__header").textContent(), /CORPAL DPC PR. ATIVO/);
      assert.equal(await page.getByText("Kairos Connect").count(), 0);
      for (const [index, fixture] of fixtures.slice(1).entries()) {
        const card = page.locator(".batch-row").nth(index);
        const metrics = await card.evaluate(element => {
          const badge = element.querySelector(".chip");
          const code = element.querySelector(".batch-code");
          const product = element.querySelector(".batch-recipe");
          const barcode = element.querySelector(".batch-barcode svg");
          const bar = barcode?.querySelector("g rect");
          return {
            badgeAboveCode: badge.getBoundingClientRect().bottom <= code.getBoundingClientRect().top,
            code: code.textContent,
            product: product.textContent,
            codeOverflow: getComputedStyle(code).textOverflow,
            productOverflow: getComputedStyle(product).overflowX,
            barcodeWidth: barcode.getBoundingClientRect().width,
            barcodeHeight: barcode.getBoundingClientRect().height,
            barColor: bar ? getComputedStyle(bar).fill : null
          };
        });
        assert.equal(metrics.badgeAboveCode, true, "Badge precisa ficar acima do lote");
        assert.equal(metrics.code, `#${fixture.code}`);
        assert.equal(metrics.product, fixture.productName);
        assert.notEqual(metrics.codeOverflow, "ellipsis", "Código não pode ser truncado");
        assert.notEqual(metrics.productOverflow, "hidden", "Produto não pode ficar oculto");
        assert.ok(metrics.barcodeWidth >= 160, `Barcode pequeno: ${metrics.barcodeWidth}px`);
        assert.ok(metrics.barcodeHeight >= 30, "Barcode sem altura suficiente");
        assert.ok(metrics.barColor, "SVG do código de barras não foi renderizado");
        const channels = metrics.barColor.match(/\d+/g)?.slice(0, 3).map(Number);
        assert.ok(channels && channels.length === 3 && channels.some(value => value >= 130),
          `Barras escuras no tema dark: ${metrics.barColor}`);
      }
      assert.deepEqual(errors, [], "Erros não tratados no renderer");
      await page.screenshot({
        path: join(screenshotDir, `dashboard-${label}.png`),
        fullPage: true,
        animations: "disabled"
      });
    } finally {
      await page.close();
    }
  });
}

for (const [sectorCode, sectorLabel] of [
  ["PRODUCTION", "Produção"],
  ["LABORATORY", "Laboratório"]
]) {
  test(`View do Supervisor não deve aparecer como ${sectorLabel}`, async () => {
    const { page, errors } = await openDashboard(1440, 900, "supervisor", sectorCode);
    try {
      const view = page.locator(".view-status");
      assert.equal(await view.getAttribute("title"), "View ativa: Supervisor");
      assert.match(await view.textContent(), /View\s*Supervisor/);
      assert.equal(await page.locator(".view-status").getAttribute("title"), "View ativa: Supervisor");
      assert.deepEqual(errors, [], "Sem erros JavaScript na view do Supervisor");
      await page.screenshot({
        path: join(screenshotDir, `supervisor-view-${sectorCode.toLowerCase()}.png`),
        fullPage: true,
        animations: "disabled"
      });
    } finally {
      await page.close();
    }
  });
}

test("Master abre DB Utility a partir de Configurações sem executar migrations", async () => {
  const { page, errors } = await openDashboard(1440, 900, "master", "ADMIN");
  try {
    await page.getByRole("button", { name: "Configurações" }).click();
    await page.getByRole("button", { name: "Banco de dados" }).click();
    await page.getByRole("button", { name: "Abrir DB Utility" }).click();
    const confirmation = page.getByRole("status").filter({ hasText: /^Janela do DB Utility aberta\.$/ });
    await confirmation.waitFor({ timeout: 10_000 });
    assert.equal(await confirmation.textContent(), "Janela do DB Utility aberta.");
    assert.equal(await page.evaluate(() => window.__dbUtilityOpens), 1);
    assert.equal(await page.getByText(/não executa migrations automaticamente/).count(), 1);
    assert.deepEqual(errors, [], "Sem erros JavaScript ao abrir utilitário");
    await page.screenshot({
      path: join(screenshotDir, "db-utility-settings.png"),
      fullPage: true,
      animations: "disabled"
    });
  } finally {
    await page.close();
  }
});

for (const productName of ["CORPAL DPC PR. ATIVO", "NATURCOR TESTE"]) {
 test(`Quatro etapas para ${productName}`, async () => {
  const {page,errors}=await openDashboard(1600,900,"supervisor","PRODUCTION",[{...fixtures[0],productName}]);
  try { await page.locator(".caramelo-stages__step").first().waitFor(); assert.equal(await page.locator(".caramelo-stages__step").count(),4); assert.equal(await page.locator(".batch-row").count(),0); assert.deepEqual(errors,[]); } finally { await page.close(); }
 });
}

test("Caramelização solicita uma vez e remove o aviso atendido", async () => {
  const {page, errors} = await openDashboard(1366, 768, "operator", "PRODUCTION");
  try {
    await page.evaluate(() => {
      window.__caramel = [{id:"1", product:"CORPAL", code:"QA-03", total:2, active:true,
        status:"Cor abaixo da mínima", points:[], reference:[]}];
    });
    const alert = page.getByRole("alert").filter({hasText:"Realizar a 3ª captura de cor"});
    await alert.waitFor({timeout:8000});
    assert.equal(await alert.count(),1);
    assert.match(await page.getByRole("region",{name:"Caramelização",exact:true}).textContent(),/QA-03/);
    await page.evaluate(()=>{window.__caramel=[];});
    await alert.waitFor({state:"detached",timeout:8000});
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test("RF-01 · somente a confirmação do operador avança a Caramelização sem leituras", async()=>{
  const {page,errors}=await openDashboard(1366,768,"supervisor","PRODUCTION",[{...fixtures[0],productName:"Caramelo"}]);
  try {
    await page.evaluate(()=>{
      window.advances=[];
      window.api.central.batches.advanceCarameloStage=async(id,stage)=>{
        window.advances.push([id,stage]);
        window.api.central.batches.getCarameloStages=async()=>({ok:true,data:{current:3,completions:[]}});
        return {ok:true,data:{current:3,completions:[]}};
      };
      window.api.central.history.getBatch=async()=>({ok:true,data:{sessions:[]}});
    });
    const toggle=page.locator(".caramelo-stages__toggle");
    if(await toggle.getAttribute("aria-expanded")==="true") await toggle.click();
    await toggle.click();
    const confirm=page.getByLabel("Confirmo a conclusão da Caramelização");
    await confirm.waitFor({timeout:4000});
    assert.equal(await page.locator(".caramelo-stages__readings > div").count(),0);
    const advance=page.getByRole("button",{name:"Concluir etapa e avançar"});
    assert.ok(await advance.isDisabled());
    await confirm.check();
    assert.deepEqual(await page.evaluate(()=>window.advances),[]);
    await advance.click();
    await page.getByLabel("Confirmo a conclusão da etapa de Evaporação").waitFor({timeout:4000});
    assert.deepEqual(await page.evaluate(()=>window.advances),[[1,2]]);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});

test("RF-10 · operador de laboratório não consulta avisos de produção",async()=>{
  const {page}=await openDashboard(1366,768,"operator","LABORATORY");
  try {
    await page.evaluate(()=>{window.api.colorMonitor.caramelLive=async()=>{window.queried=true;return [];};});
    await page.waitForTimeout(3200);
    assert.equal(await page.evaluate(()=>window.queried),undefined);
    assert.equal(await page.getByRole("button",{name:"Monitoramento de Cor"}).count(),0);
  } finally {await page.close();}
});

test("RF-08/12 · curva por posição, estado da cor e pedido da quinta captura",async()=>{
  const {page,errors}=await openDashboard(1366,768,"supervisor","PRODUCTION");
  try {
    await page.evaluate(()=>{
      const points=[1,2,3,4].map(pos=>({pos,color:pos}));
      window.__caramel=[{id:"7",product:"CORPAL",code:"C-07",total:4,active:true,
        status:"Cor abaixo da mínima",points,reference:points.map(p=>({...p,samples:3,seconds:900}))}];
      window.api.colorMonitor.status=async()=>({ok:true,data:{snapshot:null,alarms:[],history:[],
        indicators:{issued:0,attended:0,pending:0,overdue:0,late:0,meanDelaySeconds:null}}});
    });
    await page.getByRole("button",{name:"Monitoramento de Cor",exact:true}).click({timeout:4000});
    await page.getByText(/Realizar a 5ª captura de cor/).waitFor({timeout:6000});
    await page.getByText(/Curva de Caramelização/).click();
    const region=page.getByRole("region",{name:"Caramelização",exact:true});
    assert.equal(await region.locator("svg polyline").count(),2);
    assert.equal(await region.locator("tbody tr").count(),4);
    assert.match(await region.textContent(),/15.00 min/);
    assert.deepEqual(errors,[]);
  } finally {await page.close();}
});
