# RF-09 · Caramelização

Deixar a 1ª e a 2ª capturas a cargo do operador, sem avisos de coleta. Ao registrar a 2ª captura válida, iniciar a contagem para a 3ª se houver referência do produto e a cor estiver abaixo da mínima cadastrada. Sem referência, continuar coletando dados.

## Implementação

Na segunda inserção consultar média da posição seguinte e faixa cadastrada.

## Verificação antes da liberação

- CA-06 — O primeiro ciclo novo do produto ainda não tem referência e chega à quarta leitura válida. Nenhum aviso é programado nesse ciclo. Ao concluir a etapa, o produto passa a ter uma referência para o próximo ciclo.
- CA-07 — O único lote elegível levou 15 minutos entre a 2ª e a 3ª leitura. No lote atual, a 2ª ocorre às 14h05 abaixo da mínima. As duas primeiras leituras ocorrem sem aviso de coleta. Às 14h20, se a solicitação ainda estiver pendente, a tela identifica o lote e pede a 3ª captura uma única vez.
