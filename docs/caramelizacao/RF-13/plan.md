# RF-13 · Caramelização

A partir de três lotes elegíveis do produto, comparar a evolução da cor do lote atual com a curva média para antecipar ou postergar o aviso da 3ª captura em diante. Recalcular após cada leitura válida. Se a estimativa for insuficiente, manter o horário-base disponível.

## Implementação

Comparar velocidade recente à média por posição com três amostras positivas e limitar correção a ±25%.

## Verificação antes da liberação

- CA-12 — Há três lotes elegíveis e horário-base calculável, mas os dados atuais não permitem estimar a tendência. O sistema mantém o horário-base. Com dois lotes, usa apenas a média, mesmo que exista variação de cor.
