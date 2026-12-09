# Revisão funcional — curva de absorbância (06/12/2026)
Atualização: a referência automática para lotes fechados elegíveis está descrita em `docs/color-monitor-automatic-reference.md`; o gerador offline abaixo permanece apenas para ensaios e análises. A operação não depende de aprovação manual por script.
Base: retorno técnico EPA, documento Leitura da absorbância e curva de tendência, páginas 1–2.
- Captura válida = pesagem de preparação + leitura espectral, rastreabilidade individual sem exigir mesmo operador. Peso não é variável de crescimento.
- Numerar por lote/produto e ordem cronológica; primeira leitura válida é tempo zero; intervalo real entre leituras; velocidade = diferença de absorbância / horas. Não inventar amostras.
- Antes de três amostras válidas: nenhum agendamento preditivo. Limite observado pode ser exibido como aviso consultivo.
- Após terceira: recalcular usando referência aprovada, tendência e limites; preservar margem de segurança. O algoritmo de planejamento conservador existente permanece até calibração.
- Três pesagens consecutivas do laboratório seguidas de espectro compartilhado: sinalizar possível liberação final e excluir leituras posteriores suspeitas até revisão. IDs de balanças do laboratório devem ser explicitamente configurados no perfil (laboratoryScaleIds). Nunca fechar lote automaticamente. Validar esta regra em homologação.
- Referência histórica: gerar candidato por produto a partir de lotes explicitamente validados, com cobertura mínima configurável e interpolação em tempos reais; saída não aprovada, sem escrita no banco. Calibrar limites/tolerâncias, testar em lotes independentes e registrar nova revisão via registrador autorizado. Não incorporar lote reprovado ou sintético. Automatização de extração e aprovação ainda pendentes.
- Acima da referência: possível análise pulada, não afirmar omissão. Temperatura/densidade: integrar somente quando origem e unidade forem verificadas; pendente.
- Simulador Master: editar sequência de tempos e absorbâncias; peso e comprimento de onda são metadados de teste. Cenários isolados em simulation_runs, sem escrita operacional.
- Banco único; migration 038 inclui capturas de laboratório na visão de leitura, preserva migration 036. Nenhuma mudança em permissões de acesso ao módulo.
- Critérios: regressão com cinco pontos irregulares anonimizados do estudo, ausência de alarmes nas duas primeiras amostras, operadores distintos, exclusão laboratório, referência não aprovada, CI Windows/PostgreSQL, homologação física. Não publicar antes de validação.
