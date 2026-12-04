# PORTUS — Motor preditivo de cor Rev. 02 (núcleo piloto)
Aplicativo complementar: nenhum arquivo existente do PORTUS é alterado. Sem escrita nos equipamentos ou registros de origem. Não instalar em produção.
## Execução
1. DBA aplica source-view.sql em banco isolado, cria login dedicado e concede apenas CONNECT, USAGE do schema portus_color e SELECT da view. Não reutilizar credenciais do PORTUS.
2. Copiar profile.example.json para arquivo externo, cadastrar IDs reais, revisão, responsável, parâmetros e comprimento de onda; validar com EPA antes de marcar approved=true. Dados de exemplo não são aprovados.
3. Com dependências do PORTUS instaladas: definir PORTUS_COLOR_DATABASE_URL via mecanismo seguro e executar node modules/color-monitor/run.mjs /caminho/perfis.json. Não registrar credenciais. A saída JSON contém dados operacionais; proteger o acesso.
4. Testes: node --test modules/color-monitor/engine.test.mjs.
## Decisões e limitações
- Pareamento por lote interno, produto e estação, ordem temporal, janela configurável, somente captura de produção concluída. Exige uma única pesagem candidata; não reutiliza pesagem; operador divergente e comprimento de onda ausente/divergente são exceções. Validar empiricamente a sequência e a unidade de pesagem. Não há vínculo a reatores.
- Primeira análise válida ancora a curva; abertura do lote é referência provisória para ausência de análise. Previsão linear local usando duas últimas leituras válidas, limitada por janela, etapas, finalização e limite de cor. Na ausência de velocidade plausível usa a maior entre velocidade de referência e máximo histórico configurado. Não é garantia de segurança nem comando de processo.
- Horários são candidatos de análise e alarme (antecedência = preparo + segurança). Estado de atraso usa tolerância sobre o alarme; nenhuma entrega de notificação, confirmação de atendimento ou medição de latência foi implementada.
- Perfil JSON externo é versionado por revisão declarada, sem cadastro persistente, controle de aprovação autenticado ou trilha de mudanças. Curvas históricas são parâmetros fornecidos, não treinamento automático.
- O runner é execução pontual, somente leitura, múltiplos lotes. Não há serviço contínuo, interface gráfica, persistência de previsões/alarmes, relatórios históricos, nem integração com o PR 169. Próxima etapa: armazenamento append-only separado, gestão de parâmetros, agendamento, notificação e homologação com dados reais.
- SQL pressupõe migration 035 na main; validar em PostgreSQL real antes de qualquer uso. Nenhum dado demonstrativo deve ser usado para decisões operacionais.

## Motor v2
Regressão local por mínimos quadrados sobre até cinco amostras recentes; prazo conservador calculado com o maior valor entre velocidade observada, referência e máximo histórico. Horizonte opcional maxForecastMin, limitado também pelo intervalo máximo. Tendência descendente ou timestamps repetidos exigem revisão imediata; extrapolações fora do horizonte não retornam horário estimado. NIST: https://www.itl.nist.gov/div898/handbook/pmd/section1/pmd141.htm. Não há intervalo de confiança calibrado. Runner usa snapshot consistente e falha se exceder 100.000 linhas. Testar com dados reais antes de uso operacional.
