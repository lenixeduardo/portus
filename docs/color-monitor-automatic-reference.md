# Referência automática para a previsão de cor

O monitor de cor gera uma referência por produto a partir das capturas já registradas no PORTUS. O responsável operacional não precisa executar scripts, editar JSON ou aprovar uma revisão técnica para iniciar esse fluxo. A previsão permanece consultiva e não controla equipamentos nem fecha lotes.

## Regras de elegibilidade

- Pelo menos três lotes distintos do mesmo produto com capturas válidas da Produção; os lotes podem permanecer abertos. A conclusão da produção, do laboratório e do lote não é requisito. Lotes com fechamento administrativo forçado ou reabertura registrada permanecem excluídos.
- Cada lote deve ter ao menos três pares válidos de pesagem seguida de absorbância em sessão concluída de produção, com estação, equipamento e comprimento de onda identificados. Pesagem e espectro podem ser de operadores diferentes.
- A sequência deve crescer cronologicamente, sem leituras ambíguas, parse inválido ou troca de equipamentos/comprimento de onda entre os lotes usados. O cálculo não mistura produtos, estações ou aparelhos incompatíveis.
- Os tempos e faixas de absorbância são extraídos das leituras reais; o sistema registra os IDs dos lotes de origem, método e revisão na tabela de perfis existente. A revisão muda quando novas capturas válidas alteram a base de referência.
- O perfil cadastrado manualmente e aprovado continua tendo prioridade; um perfil explicitamente desativado não é reativado automaticamente.

Sem histórico elegível, o sistema exibe as leituras reais e explica que aguarda histórico suficiente, sem gerar previsão ou alarme. Depois de formar a referência, o lote aberto ainda precisa de três pares válidos para agendamento preditivo. A referência automática não substitui a homologação do comportamento com PostgreSQL e equipamento da EPA.

## Instalação e validação

Aplicar as migrations 040 e 041 antes de iniciar o serviço atualizado. O instalador deve conceder SELECT na view `portus_color.completed_batch_readings` e INSERT em `color_monitor.profiles` à credencial operacional. Verificar uma revisão com `source=automatic-captures-v2` e `sourceBatchIds`, os snapshots dos lotes abertos e a ausência de previsões para produtos sem histórico. Ensaiar lotes finalizados, forçados, reabertos e com equipamentos inconsistentes na homologação antes da publicação.
