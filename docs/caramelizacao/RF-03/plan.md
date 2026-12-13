# RF-03 · Caramelização

Aceitar a leitura válida de cor sem exigir peso associado. Na Caramelização, retirar o comprimento de onda das chaves de agrupamento da curva e de identificação do aviso. Manter o isolamento entre produtos, lotes e etapas.

## Implementação

Filtrar espectrofotômetro na inserção. Desativar caminho legado de previsão para etapa 2 no serviço.

## Verificação antes da liberação

- CA-02 — Durante o ciclo, chegam duas leituras válidas sem peso, com comprimentos de onda diferentes, uma repetição e uma leitura inválida. O contador marca duas capturas. As duas válidas integram a mesma trajetória.
- CA-10 — O PORTUS reinicia com uma programação futura. Uma leitura de outro lote e uma leitura da Liberação Final chegam antes do vencimento. A programação original permanece, sem duplicação. As leituras externas não atendem a solicitação nem alteram a curva da Caramelização.
