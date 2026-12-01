# PORTUS Nexus — Plano de implementação do PCP on-premises

**Data:** 2026-12-01 | **Status:** proposta técnica, não implementada | **Projeto:** EPA Química

## 1. Objetivo e decisões
PORTUS Nexus é o módulo de Planejamento e Controle da Produção (PCP), não o PCM. Operará na rede interna sem dependência obrigatória de internet, com acesso via navegador, banco central e integração controlada com PORTUS (captura industrial) e futuro PORTUS PCM (manutenção). Não modificar rotinas de captura, fechamento ou laboratório sem justificativa e revisão específica. Não presumir que o PCM ou ERP já possuem APIs.

Baseline consultada: [README](../README.md), [package.json](../package.json), [baseline de banco](PORTUS-DATABASE-BASELINE.md) e [ADR de autoridade de lotes](ADR-001-lot-service-authority.md) (os dois últimos são referências para inspeção na fase 0). README e package.json confirmam Electron/React/TypeScript/Vite, Node, IPC, pg, Zod, PostgreSQL central, Windows/NSIS, Vitest e Playwright. Não houve execução nem auditoria integral do código nesta etapa.

## 2. Arquitetura alvo
```mermaid
flowchart LR
  subgraph LAN["Rede interna EPA"]
    U["Produção / PCP / Gestão"] -->|HTTPS| N["Nexus: interface web + API local"]
    N --> D[("PostgreSQL: domínio PCP isolado")]
    N --> W["Worker de planejamento e integração"]
    W --> D
    W <-->|Contratos versionados| A["Adaptador PORTUS"]
    A --> P[("PORTUS: dados operacionais")]
    E["Estações Electron e equipamentos"] --> P
    W <-->|Contrato futuro| M["PORTUS PCM"]
    D --> B["Backup criptografado independente"]
    P --> B
  end
```
Proposta: aplicação web React/TS/Vite servida por backend Node/TS (framework HTTP escolhido após ADR; Fastify como candidato), PostgreSQL na máquina servidora Windows existente ou servidor dedicado conforme capacidade; serviço Windows com reinício automático e conta restrita; proxy HTTPS interno e DNS corporativo. Usar monólito modular inicialmente, worker separado apenas quando necessário. Proposta de diretórios, a validar contra monorepo e empacotamento: apps/nexus-pcp/, packages/contracts/, docs/nexus/, deploy/nexus/. Não incluir o Nexus no instalador Electron atual sem ADR. Banco próprio na mesma instância preferencialmente, ou schema dedicado com roles distintas; nenhuma escrita direta nas tabelas PORTUS. Adaptador de leitura por views autorizadas ou API local após auditoria; nunca expor PostgreSQL ao navegador. Sem CDN, fontes remotas, telemetria externa, SaaS de auth, filas cloud ou APIs obrigatórias. Dependências e releases podem ser obtidas em estação autorizada e transferidas por pacote versionado com checksum/assinatura.

## 3. Escopo funcional e regras
MVP:
- Cadastros de produtos, unidades, recursos/linhas, turnos, calendários, tempos de setup e execução, receitas/BOM versionadas e capacidade. Definir proprietário de cada cadastro; importar dados de ERP apenas se fonte aprovada.
- Demanda manual/importada (CSV validado), prioridades, datas prometidas, quantidades e unidades; impedir duplicação por identificador externo.
- Plano mestre (MPS), cálculo de necessidades de materiais (MRP básico), verificação de capacidade finita por linha/turno, sequenciamento manual assistido e Gantt. Bloquear sobreposição indevida; considerar manutenção, limpeza, setup, rendimento e restrições de processo aprovadas.
- Ordens de produção (OP): rascunho, planejada, liberada, em execução, pausada, concluída ou cancelada. Transições autorizadas e auditadas; OP concluída não editável sem fluxo de retificação. Liberação verifica receita, materiais e capacidade; exceção exige permissão e justificativa.
- Apontamentos reais via PORTUS quando vinculáveis: lote, leituras, equipamento, usuário, horários e status; registro manual autorizado para lacunas. Não inferir quantidade produzida de uma leitura isolada. Uma OP pode possuir vários lotes; cardinalidade e rastreabilidade reversa a validar.
- Controle de desvios, atrasos, perdas, retrabalho e bloqueios de qualidade. Segregar lotes em quarentena/reprovados; não liberar material sem decisão do responsável de qualidade. PCP não comanda equipamentos nem substitui controles de segurança industrial.
- Dashboard: planejado x realizado, aderência ao plano, utilização, lead time, atrasos, gargalos, perdas, disponibilidade de materiais. Exportação CSV/XLSX local; impressão/PDF local se necessário.
Pós-MVP: ERP bidirecional, manutenção integrada, otimização avançada, simulação de cenários, previsão, rastreabilidade expandida. Nenhuma IA externa necessária; simulação/otimização opcional e local, sem decisão autônoma de liberação.

## 4. Agentes de implementação
Agentes são papéis de execução para Codex/ambiente multiagente; não foram disparados nesta conversa. Cada agente recebe contexto mínimo, tarefa, arquivos permitidos, dependências, testes e critério de saída. Orquestrador controla DAG e integração; worktrees/branches isoladas; contratos e migrations têm proprietário único.
| ID | Agente | Responsabilidade / entregáveis | Critério de saída |
|---|---|---|---|
| A00 | Orquestrador | Inventário, DAG, backlog, ADRs, registro de decisões, integração e gates | Todos os gates com evidências; nenhum merge automático |
| A01 | Analista PCP | Mapear fluxo real, entrevistas, restrições químicas, critérios de aceitação e dados de exemplo | Aprovação PCP/produção/qualidade |
| A02 | Arquiteto | Auditar repo/IPC/DB, mapear acoplamentos, definir limites e contratos | ADR e prova de conceito offline |
| A03 | DBA | Modelo relacional, índices, migrations, seeds sintéticos, roles, restore | Testes SQL, concorrência e restore |
| A04 | Backend | API, auth/RBAC, serviços, validação, idempotência, auditoria | Testes unitários e integração |
| A05 | Planejamento | MPS/MRP, capacidade, sequenciamento, cálculo determinístico e explicável | Casos de referência aprovados |
| A06 | Integração PORTUS/PCM | Adaptadores, mapeamento de lotes, eventos, replay, reconciliação, mocks PCM | Testes de contrato e falhas |
| A07 | Produto/UI | Fluxos, protótipo, design system existente, Gantt, acessibilidade | Aprovação visual e testes browser |
| A08 | Frontend | Interfaces e estados de erro, filtros, operação por perfis | E2E dos fluxos e responsividade |
| A09 | Segurança | Threat model, RBAC, secrets, TLS, dependências, logs e isolamento OT | Sem risco crítico/alto não tratado |
| A10 | Infra/DevOps | Serviço Windows, pacote offline, backup, monitoramento, CI, rollback | Instalação limpa e upgrade homologados |
| A11 | QA independente | Matriz de testes, regressão PORTUS, carga, rede, recuperação e UAT | Evidência reproduzível e aceite |
| A12 | Dados/BI | Métricas, relatórios, reconciliadores, dicionário | Indicadores conferidos com amostras |
| A13 | Documentação/Treinamento | Manual do operador, admin, runbook e treinamento | Entrega e aceite de usuários |

## 5. Fases e dependências (DAG)
| Fase | Agentes | Entrega / gate |
|---|---|---|
| F0 — descoberta | A00 A01 A02 A09 | Inventário repo, schema, serviços, infraestrutura Windows, volumes, ERP/PCM, regras e autorização. G0: escopo/ADRs aprovados |
| F1 — fundação | A03 A04 A07 A10 | DB isolado, skeleton web, sessão/RBAC, design, instalador protótipo. G1: instalação e login offline |
| F2 — cadastro e demanda | A03 A04 A08 A11 | Recursos, receitas, calendários, materiais, demanda, importação. G2: consistência e permissões |
| F3 — planejamento | A05 A04 A08 A11 | MPS/MRP, capacidade, OP, Gantt, plano publicado. G3: casos de referência aprovados |
| F4 — integração | A06 A03 A04 A08 | Leitura de PORTUS, vínculo lote/OP, reconciliação, PCM mock. G4: integração resiliente, sem regressão |
| F5 — indicadores | A12 A08 A07 | Dashboard e exportações locais. G5: números reconciliados |
| F6 — hardening | A09 A10 A11 | Testes offline, carga, falhas, backup/restore, segurança, instalação/upgrade. G6: homologação técnica |
| F7 — piloto | A00 A01 A11 A13 | Operação paralela, treinamento, aceite, rollback ensaiado. G7: autorização formal para produção |
| F8 — expansão | A00 A06 A05 | ERP/PCM reais, otimização e melhorias após aprovação específica |
DAG: F0 -> F1 -> F2 -> F3; F1 -> contratos F4 em paralelo com F2/F3, integração final depende F3; F3+F4 -> F5; F5 -> F6 -> F7 -> F8. QA e segurança acompanham todas as fases. Não estimar prazo definitivo sem capacidade do time, escopo e homologação; estimar por histórias após F0.

## 6. Modelo de dados e regras de cálculo
Entidades propostas: product, material, unit, recipe_version, recipe_component, resource, shift_calendar, downtime_window, demand, inventory_snapshot, production_plan, plan_revision, operation, production_order, order_lot_link, production_actual, quality_hold, integration_event, audit_event, user_role. PKs estáveis, FKs, uniques, timestamps UTC e exibição America/Sao_Paulo, numeric para quantidades, unidades explícitas, controle de versão otimista, índices por estado/data/recurso, soft-delete só onde aplicável; histórico imutável para decisões e apontamentos corrigidos. Proibir migrations destrutivas sem aprovação; usar expand/contract e backup testado.
MRP: necessidade líquida por período = max(0, necessidade bruta + estoque de segurança - saldo disponível projetado - recebimentos firmes), sem dupla contagem de reservas; explosão por BOM vigente, conversões e rendimento definidos. Validar lotes mínimos, lead time, validade e arredondamento. Capacidade disponível = tempo de turno menos paradas e indisponibilidades; carga = setup + tempo de processamento conforme recurso/receita. Não publicar plano inviável sem exceção auditada. KPIs com denominador zero exibem N/A; aderência e utilização terão definição assinada pelo negócio. OEE somente se disponibilidade, desempenho e qualidade tiverem fontes suficientes.

## 7. Contratos e integração
Proposta de API local /api/v1: products, resources, calendars, demand, plans, plans/:id/simulate, plans/:id/publish, orders, orders/:id/transitions, orders/:id/actuals, integrations/status, reports. Validar schemas Zod no servidor, paginação, códigos de erro estáveis, controle de concorrência, idempotency-key para comandos repetíveis e autorização por objeto.
Eventos propostos (não existentes confirmados): portus.lot.opened.v1, portus.lot.closed.v1, portus.reading.recorded.v1, pcp.order.released.v1, pcp.plan.published.v1, pcm.resource.unavailable.v1. Envelope: event_id, event_type, schema_version, occurred_at, source, correlation_id, aggregate_id, payload. Usar cursor durável ou outbox transacional quando fonte permitir; inbox com unique event_id, retries com backoff e fila de falhas local, reprocessamento autorizado e reconciliação. Quando PORTUS não oferecer eventos, polling de view somente leitura com watermark e tie-breaker; testar atrasos, duplicação e ordem invertida. PCM indisponível: apresentar informação desatualizada, não assumir recurso livre; permitir cadastro manual de indisponibilidade. Sem escrita em tabelas de origem pelo Nexus. Evitar conexão direta à rede OT; integração mediada pela infraestrutura aprovada.
Autoridade: PORTUS possui dados reais de captura/lotes; Nexus possui demanda/plano/OP; PCM possui manutenção quando disponível; estoque/ERP e qualidade terão autoridade formal definida em F0.

## 8. Segurança e operação local
Perfis: administrador, planejador, operador, gestor leitura, qualidade e integração técnica. Autorização no backend e menor privilégio; separação entre publicar plano e administrar usuários; sessão com cookies HttpOnly/SameSite/Secure, CSRF, expiração, rate limit, política de senha ou AD local aprovado; auditoria de ator, ação, antes/depois, data e correlação sem segredos. TLS interno, firewall restrito, banco sem exposição pública, conta de serviço dedicada, segredos fora do Git, logs rotacionados, dependências inventariadas/SBOM. Segmentação IT/OT e revisão de LGPD conforme dados tratados. Acesso externo somente VPN aprovada, fora do MVP.
Infra: baseline Windows e PostgreSQL existentes, CPU/RAM/disco dimensionados por medição; evitar competição com captura industrial. Health/readiness, monitor local de latência, filas, erros, espaço e backups. Backup diário inicial e cópia independente criptografada; metas propostas RPO <= 24h e RTO <= 4h a aprovar, PITR se exigido. Teste de restauração em ambiente separado antes do piloto e periodicamente. Falha de internet não impede operação; falha de LAN/servidor impede acesso central, mostrar erro sem confirmar gravação falsa. UPS e redundância conforme criticidade. Atualizações por pacote offline assinado, backup prévio, janela aprovada, rollback app/DB compatível e teste pós-upgrade. Sem auto-update obrigatório externo.

## 9. Homologação e definição de pronto
- Unitários: cálculos BOM, estoque, capacidade, estados, arredondamento e casos-limite.
- Integração PostgreSQL real isolado: migrations desde zero e upgrade, FKs/roles, concorrência, rollback, idempotência, locks e transações.
- Contratos PORTUS/PCM: duplicações, replay, indisponibilidade, payload inválido, atraso e reconciliação.
- Playwright: login, demanda, plano, liberação, apontamento, relatórios; desktop/compacto, teclado, contraste, mensagens de erro.
- Segurança: tentar acesso a OP de outro setor sem permissão, elevar perfil, injetar dados, acessar arquivos indevidos; verificar auditoria e ausência de segredos.
- Offline: bloquear egress WAN em ambiente autorizado mantendo LAN; testar login novo, fontes/JS, cálculos, integração local, exportação, reinício e backup sem internet. Verificar ausência de chamadas externas obrigatórias.
- Desempenho: baseline provisória 20 usuários simultâneos, p95 <= 2s em consultas comuns e simulação de 1000 operações <= 30s; validar ou ajustar com dados reais. Medir sem degradar captura PORTUS.
- Recuperação: restaurar backup em servidor de teste, comparar contagens/checksums funcionais, ensaiar rollback; testar perda de LAN e reinício durante comando.
- Regressão PORTUS: npm ci, npm run typecheck, npm test, npm run build, npm run validate:release, npm run test:browser (Chromium instalado), testes SQL e dispositivos conforme ambiente; lint do Nexus quando configurado, sem afirmar que script lint existente no PORTUS.
- UAT: PCP, produção, qualidade e TI aprovam fluxo real com dados não produtivos antes do piloto; validar paralelo com processo vigente. Gates exigem logs/artefatos, revisão por outro agente, riscos tratados e aceite humano. Não confundir mocks com homologação física.

## 10. Backlog inicial para Codex
- [ ] PCP-001 A00/A02: ler AGENTS.md se existir, README, database/README, migrations, src/main, src/shared, CI e scripts; documentar baseline/HEAD.
- [ ] PCP-002 A01: mapear fluxo demanda -> plano -> OP -> lote -> fechamento, restrições e fontes.
- [ ] PCP-003 A02/A09: ADRs de implantação, identidade, banco e contratos, isolamento e offline.
- [ ] PCP-004 A03: modelo e migrations de domínio PCP isolado.
- [ ] PCP-005 A04/A10: serviço web local, health, sessão e RBAC.
- [ ] PCP-006 A07/A08: design e interfaces de cadastro/demanda.
- [ ] PCP-007 A05: motor determinístico MPS/MRP/capacidade com fixtures.
- [ ] PCP-008 A04/A08: versionamento/publicação do plano, OP e Gantt.
- [ ] PCP-009 A06: adaptador PORTUS de leitura e vínculo lote/OP, contrato PCM mock.
- [ ] PCP-010 A12: indicadores e exportações.
- [ ] PCP-011 A09/A10: segurança, pacote offline, backup e restore.
- [ ] PCP-012 A11: regressão, testes de carga, offline e UAT.
- [ ] PCP-013 A13/A00: manuais, piloto, aceite e decisão go/no-go.

## 11. Riscos e pendências
| Risco | Mitigação |
|---|---|
| Impacto no PORTUS existente | Domínio isolado, adaptador somente leitura, teste de carga e regressão |
| Fonte de estoque/receita não definida | F0 determina autoridade; não liberar MRP com dados fictícios |
| Integração PCM ainda não comprovada | Contrato mock, feature flag e cadastro manual; integrar após disponibilidade |
| Servidor único indisponível | Backup independente, UPS, restore e plano de contingência |
| Plano ignora restrições químicas | Validar receitas, limpeza, incompatibilidades, qualidade e capacidade com especialistas |
| Dependências cloud indiretas | Inventário e teste WAN bloqueada |
| Dados de planejamento conflitantes | Revisões imutáveis, concorrência otimista e auditoria |
Pendências: capacidade e SO servidor, versão PostgreSQL instalada, topologia e política TI, origem de demanda/estoque, regras de receitas, cardinalidade OP/lote, integração PCM, SLOs e aceites. Sem credenciais ou dados reais no plano.

## 12. Protocolo de execução multiagente
Orquestrador abre tarefas em DAG, reserva arquivos, cria worktrees isoladas e exige relato estruturado: ID, hipótese, arquivos alterados, comandos executados, resultados, evidências, riscos, pendências. Agentes nunca alteram produção, publicam releases, fazem merge ou migram banco real sem autorização. Ao concluir, QA independente reproduz testes; arquiteto revisa contratos; DBA revisa migrations; segurança revisa acesso; orquestrador integra somente após gates. Se falhar, retornar tarefa ao responsável e registrar causa. Utilizar fixtures sintéticas, não enviar dados industriais a serviços externos. Registrar decisões em docs/nexus/adr/ e status em docs/nexus/STATUS.md. Cada PR deve ser pequeno, rastreável ao backlog, com checklist e rollback. A primeira execução deve começar apenas por F0, sem implementação antes do diagnóstico.

## 13. Estado da entrega
Plano documentado; arquitetura e tecnologias adicionais são propostas; agentes, código PCP, deploy, integrações e homologação não executados. A implantação definitiva depende de aprovação do negócio e TI.
