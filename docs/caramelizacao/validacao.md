# Validação da Caramelização em 13/12/2026

Implementação avaliada em d58874b. A rodada acrescentou testes, relatório e chamada no workflow de PostgreSQL. Os dados foram simulados em ambiente isolado no Linux.

## Resultado por requisito

Os 13 testes de database/tests/016_caramel_acceptance.mjs passaram com usuário PORTUS operador e permissões de Produção no PostgreSQL 16.16. Cada cenário usa uma transação com rollback. O processo de teste conecta como administrador do banco para montar os dados.

| Requisito | Aceite | Observação validada |
|---|---|---|
| RF-01 | CA-01 | Conclusão sem leituras e com aviso vencido. Registro de operador, horário, total, estado e baixa da pendência. |
| RF-02 | CA-02 | Contador inicial zero. Repetição, reprocessamento e erro de leitura preservam dois pontos válidos na ordem correta. |
| RF-03 | CA-02, CA-10 | 610 e 620 nm sem peso na mesma trajetória. Outro produto e análise final isolados. |
| RF-04 | CA-03 | Apenas 61 minutos geraram ocorrência. Os 3.660 segundos permaneceram na média. |
| RF-05 | CA-04 | 12/10 rejeitado e 10/10 aceito no banco e formulário. |
| RF-06 | CA-05 | Início anterior preservado e excluído da referência. |
| RF-07 | CA-05, CA-06 | Três capturas insuficientes. Quatro entram após concluir a etapa, com lote aberto. |
| RF-08 | CA-08 | Médias de 12, 15, 18 e 24 minutos, inclusive após reprocessamento. |
| RF-09 | CA-06, CA-07 | Primeira livre, segunda agenda a terceira em 15 minutos. Faixa incompleta suspende pedidos. |
| RF-10 | CA-07, CA-10 | Uma pendência por lote, vencimento inclusivo e atendimento independente. |
| RF-11 | CA-09, CA-10 | Antecipação de dois minutos, leitura inválida e análise final de outro lote. |
| RF-12 | CA-11 | Pedidos da terceira à quinta. Sem extrapolação. Suspensão nos limites e acima, retomada abaixo da mínima. |
| RF-13 | CA-12 | Base de 15 min com dois lotes e tendência inconclusiva. Com três lotes, extremos de 11,25 e 18,75 min. |

## Verificações complementares

- Apliquei as migrations em banco vazio e executei 013, 014 e 015. Também executei 010 para permissões entre setores.
- Em outra base, apliquei até 049, abri a etapa com quatro leituras e instalei 050. Os quatro pontos foram mantidos e a conclusão não os incluiu na referência.
- Em uma terceira base, reiniciei o servidor PostgreSQL duas vezes. Consultei as consultas SQL da interface, confirmei a programação futura, inseri uma leitura final de outro lote e uma antecipada via register_reading. Após o segundo reinício a solicitação permaneceu atendida. A montagem dessas bases e os reinícios foram verificações locais adicionais, fora do workflow.
- Passaram 31 testes de Chromium com IPC simulado, incluindo confirmação, cadastro, avisos, acesso de laboratório e gráfico. Os 45 testes do módulo de cor passaram.
- Typecheck, build e check:postgres-only passaram. Vitest teve 348 aprovações, 16 ignorados e uma falha reproduzida também na base anterior em setup-server-routines.test.ts. O assistente recusa a instalação fora do Windows.

## Reprodução e limites

Em PostgreSQL de teste, aplicar migrations por nome e database/seed/reference.sql. Configurar PGHOST, PGPORT, PGDATABASE, PGUSER e PGPASSWORD. Executar node --test database/tests/016_caramel_acceptance.mjs, npm run test:browser e node --test modules/color-monitor/*.test.mjs.

Ainda requer homologação no Electron para Windows com equipamento serial físico, credenciais reais da estação e reinício do aplicativo. A interface consulta o banco a cada três segundos. As hipóteses D-01 a D-04 permanecem sujeitas à validação operacional. Nenhuma PR foi aberta nesta rodada.
