# RF-10 · Caramelização

No horário calculado, identificar o lote na tela e exibir **“Realizar a 3ª captura de cor”**. Para as próximas solicitações, atualizar o número da captura. Manter no máximo uma pendência para cada posição do mesmo ciclo.

## Implementação

Consultar pendências vencidas pelo relógio central e exibir por lote no App.

## Verificação antes da liberação

- CA-07 — O único lote elegível levou 15 minutos entre a 2ª e a 3ª leitura. No lote atual, a 2ª ocorre às 14h05 abaixo da mínima. As duas primeiras leituras ocorrem sem aviso de coleta. Às 14h20, se a solicitação ainda estiver pendente, a tela identifica o lote e pede a 3ª captura uma única vez.
- CA-10 — O PORTUS reinicia com uma programação futura. Uma leitura de outro lote e uma leitura da Liberação Final chegam antes do vencimento. A programação original permanece, sem duplicação. As leituras externas não atendem a solicitação nem alteram a curva da Caramelização.
