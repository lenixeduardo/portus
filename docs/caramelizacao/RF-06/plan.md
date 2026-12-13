# RF-06 · Caramelização

Iniciar a nova referência do zero. Registrar o momento de ativação da regra e admitir somente ciclos iniciados depois dele. Preservar os dados antigos para consulta.

## Implementação

Gravar ativação única na migration. Marcar ciclos já ativos como anteriores.

## Verificação antes da liberação

- CA-05 — Um ciclo começa antes da ativação e termina depois. Outro começa depois e termina com três leituras válidas. Ambos permanecem consultáveis. Nenhum alimenta a nova curva.
