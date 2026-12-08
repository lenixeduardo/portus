# PORTUS — fluxo de desenvolvimento no Codex

Leia `CLAUDE.md` para o contexto do produto e consulte `TODO.md` antes de assumir o estado de uma tarefa. Preserve os contratos do Electron, as migrations PostgreSQL e as permissões existentes.

## Investigar e implementar

- Identifique a entrada do fluxo, seus consumidores e o comportamento esperado antes de editar. Para bugs, reproduza o cenário com dados representativos.
- Use a skill ECC `$tdd-workflow` quando houver uma regressão reproduzível. Escreva ou ajuste um teste que falhe com o defeito, corrija a causa e repita o teste.
- Mantenha mudanças relacionadas à tarefa. Verifique compatibilidade com lotes e leituras já persistidos quando o esquema ou a interpretação dos dados mudar.

## Verificar a entrega

- Use a skill ECC `$verification-loop` para revisar o diff e executar as verificações pertinentes. Os comandos disponíveis são `npm run typecheck`, `npm test`, `npm run build`, `npm run test:browser` e `npm run check:postgres-only`. Selecione conforme a alteração e os workflows em `.github/workflows/`.
- Para monitoramento de cor, exercite o caminho de uma leitura real de lote e os perfis afetados pela alteração. Registre quando a validação depender do Windows, de equipamento ou do PostgreSQL de homologação.
- Na PR, informe o cenário exercitado, os comandos e resultados, o status do GitHub Actions para o commit revisado e as pendências concretas. Não declare testes ou deploys concluídos sem evidências.
