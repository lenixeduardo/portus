# RF-12 · Caramelização

Após cada nova captura válida, reavaliar a cor e calcular a próxima solicitação, inclusive a 4ª, a 5ª e as seguintes, enquanto a etapa estiver ativa, a leitura estiver abaixo da mínima e houver referência para o intervalo.

## Implementação

Repetir cálculo por posição sem impor teto e sem extrapolar intervalos ausentes.

## Verificação antes da liberação

- CA-11 — A 3ª e a 4ª capturas continuam abaixo da mínima e há intervalos históricos para as próximas posições. Cada leitura encerra sua solicitação e inicia o cálculo da seguinte. O sistema solicita a 4ª e depois a 5ª, se ainda necessárias.
