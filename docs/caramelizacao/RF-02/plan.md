# RF-02 · Caramelização

Ao entrar na Caramelização, iniciar a contagem do lote em zero. Numerar cada captura válida e única do espectrofotômetro. Registrar produto, lote, etapa, posição na sequência, horário e valor de cor. Preservar a trajetória e o total de capturas ao concluir.

## Implementação

Abrir ciclo na transição 1 → 2. Serializar leituras por lote e deduplicar por ID e evento da sessão.

## Verificação antes da liberação

- CA-02 — Durante o ciclo, chegam duas leituras válidas sem peso, com comprimentos de onda diferentes, uma repetição e uma leitura inválida. O contador marca duas capturas. As duas válidas integram a mesma trajetória.
- CA-10 — O PORTUS reinicia com uma programação futura. Uma leitura de outro lote e uma leitura da Liberação Final chegam antes do vencimento. A programação original permanece, sem duplicação. As leituras externas não atendem a solicitação nem alteram a curva da Caramelização.
