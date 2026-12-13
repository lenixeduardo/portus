# RF-04 · Caramelização

Medir o intervalo entre cada par de capturas válidas consecutivas do mesmo ciclo. Se superar 60 minutos, registrar no histórico as posições das duas capturas e a duração real. O limite serve exclusivamente para registro.

## Implementação

Persistir diferença entre horários e destacar pares acima de 3600 segundos no histórico.

## Verificação antes da liberação

- CA-03 — Há leituras às 08h00, 09h00 e 10h01. O ciclo termina com quatro leituras válidas após a ativação. Apenas o intervalo de 61 minutos entre a 2ª e a 3ª recebe a ocorrência histórica. O limite não dispara aviso nem exclui o lote.
