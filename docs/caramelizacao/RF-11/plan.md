# RF-11 · Caramelização

Ao receber a captura válida solicitada no mesmo lote e etapa, encerrar o aviso ou cancelar a programação se a leitura vier antes do horário. Preservar agendamentos e atendimentos ao reiniciar o PORTUS.

## Implementação

Resolver pedido na mesma transação da leitura e reconstruir tela a partir do banco.

## Verificação antes da liberação

- CA-09 — O aviso da 3ª está previsto para 14h20 e a leitura válida chega às 14h18. O PORTUS reinicia às 14h19. A solicitação da 3ª é cancelada e não reaparece às 14h20.
- CA-10 — O PORTUS reinicia com uma programação futura. Uma leitura de outro lote e uma leitura da Liberação Final chegam antes do vencimento. A programação original permanece, sem duplicação. As leituras externas não atendem a solicitação nem alteram a curva da Caramelização.
- CA-11 — A 3ª e a 4ª capturas continuam abaixo da mínima e há intervalos históricos para as próximas posições. Cada leitura encerra sua solicitação e inicia o cálculo da seguinte. O sistema solicita a 4ª e depois a 5ª, se ainda necessárias.
