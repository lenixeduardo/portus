# Capturas reais no Monitoramento de Cor

## Causa e fluxo

O relatório do lote (`src/main/db/central-history-repo.ts`) consulta todas as leituras das sessões e mostra `value_raw` e `value_parsed`. O serviço (`modules/color-monitor/service.mjs`) consulta a view de lotes abertos (`database/migrations/038_color_release_source.sql`) através de `run.mjs`. Até esta correção, `run.mjs` retornava `NO_APPROVED_PROFILE` antes de examinar as leituras e a interface só mostrava absorbância de `pairs`, que dependem de perfil aprovado, estação mapeada e pesagem válida. Assim, a ausência de perfil aprovado apagava a medição real da apresentação, sem apagar os dados do banco.

A view seleciona sessões concluídas de produção e laboratório, sem restringir operador. O módulo apresenta absorbâncias das capturas concluídas de produção identificadas por equipamento de comprimento de onda ou nome do espectrofotômetro, independentemente de perfil ou pesagem. O motor preditivo mantém seus requisitos mais rigorosos. Leituras originais não são alteradas. O lote 93994 da fixture tem 0,397, 0,461 e 0,510 a 610 nm; a última é 0,510 mesmo sem perfil aprovado e não há previsão ou alarme.

## Aplicação e diagnóstico

Aplicar a migration incremental `039_color_monitor_observations.sql` pelo DB Utility antes de atualizar o serviço e o aplicativo. Ela acrescenta à view as colunas `valueRaw`, `equipmentName` e `wavelengthEquipmentId`, preservando as colunas existentes. O serviço e o aplicativo continuam usando o mesmo PostgreSQL. A view prévia da migration 038 é necessária.

Verificar no banco da EPA se a migration 039 foi aplicada, se as sessões do lote 93994 estão concluídas, se o setor é PRODUÇÃO, e se as leituras têm equipamento e horário esperados. Consultar a revisão mais recente de `color_monitor.profiles` para o `product_id` real; diferenciar perfil inexistente, não aprovado, desativado e inválido. Sem credenciais para o banco operacional, estas verificações não podem ser afirmadas. Os logs do serviço indicam lote, produto, quantidade de leituras aceitas/rejeitadas, última absorbância e estado do perfil, sem credenciais.

O worker consulta a view em ciclos e usa lock transacional antes de gravar snapshots, previsões e alarmes; a tela atualiza a cada dez segundos. Verificar após instalação o funcionamento no desktop aberto, minimizado, no serviço Windows instalado e após reinício ou indisponibilidade temporária do banco. Suspensão do sistema operacional interrompe o serviço. Validar permissões com usuários reais da EPA. Não instalar ou aprovar perfis sem homologação dos parâmetros industriais.
