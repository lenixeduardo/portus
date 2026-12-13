# RF-08 · Caramelização

Atualizar a referência por produto a cada conclusão elegível, considerando cada lote uma única vez. Ordenar pela conclusão da Caramelização e usar até os três lotes elegíveis mais recentes. Calcular as médias dos intervalos entre posições equivalentes da sequência.

## Implementação

Calcular view por produto e posição com três conclusões distintas mais recentes.

## Verificação antes da liberação

- CA-06 — O primeiro ciclo novo do produto ainda não tem referência e chega à quarta leitura válida. Nenhum aviso é programado nesse ciclo. Ao concluir a etapa, o produto passa a ter uma referência para o próximo ciclo.
- CA-08 — Os lotes A, B, C e D terminam nessa ordem, com intervalos de 12, 18, 24 e 30 minutos entre a 2ª e a 3ª captura. Os intervalos-base após cada conclusão são 12, 15, 18 e 24 minutos. A última média considera B, C e D. Reprocessar D não altera a média.
- CA-12 — Há três lotes elegíveis e horário-base calculável, mas os dados atuais não permitem estimar a tendência. O sistema mantém o horário-base. Com dois lotes, usa apenas a média, mesmo que exista variação de cor.
