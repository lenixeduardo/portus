# RF-05 · Caramelização

Adicionar ao cadastro do produto os campos **Cor mínima** e **Cor máxima**, na unidade da leitura do espectrofotômetro. Ao informar os dois valores, exigir que a mínima seja menor ou igual à máxima. Usar a faixa do próprio produto na avaliação das leituras.

## Implementação

Propagar limites opcionais de Products pelo IPC e Zod ao catálogo na transação de gravação.

## Verificação antes da liberação

- CA-04 — O operador cadastra os limites 12 e 10 e depois tenta 10 e 10. O sistema rejeita o primeiro par e aceita o segundo.
