# RF-07 · Caramelização

Incluir um lote na curva do produto somente após a conclusão da Caramelização com pelo menos **quatro capturas válidas** nessa etapa. A conclusão do lote inteiro não é necessária. Manter no histórico os ciclos que não atingirem o mínimo.

## Implementação

Selecionar ciclos encerrados por operador com quatro pontos sem consultar fechamento do lote.

## Verificação antes da liberação

- CA-03 — Há leituras às 08h00, 09h00 e 10h01. O ciclo termina com quatro leituras válidas após a ativação. Apenas o intervalo de 61 minutos entre a 2ª e a 3ª recebe a ocorrência histórica. O limite não dispara aviso nem exclui o lote.
- CA-05 — Um ciclo começa antes da ativação e termina depois. Outro começa depois e termina com três leituras válidas. Ambos permanecem consultáveis. Nenhum alimenta a nova curva.
- CA-06 — O primeiro ciclo novo do produto ainda não tem referência e chega à quarta leitura válida. Nenhum aviso é programado nesse ciclo. Ao concluir a etapa, o produto passa a ter uma referência para o próximo ciclo.
