# RF-01 · Caramelização

Permitir que o operador conclua a etapa a qualquer momento, inclusive sem capturas, com aviso pendente ou com a cor fora da faixa. Registrar no histórico o operador, o horário de conclusão, as capturas realizadas e a situação do aviso no momento da decisão. Cancelar a programação e retirar avisos ativos do ciclo.

## Implementação

Alterar portus_advance_caramelo_stage apenas em 2. Encerrar pendência na transação de avanço e distinguir dispensa de conclusão.

## Verificação antes da liberação

- CA-01 — O operador conclui um ciclo sem leituras e outro com a cor abaixo da mínima e um aviso ativo. As duas conclusões são permitidas e registradas. Nenhuma pendência permanece ativa.
