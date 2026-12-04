# Isolamento do módulo laboratorial EPA
O PORTUS padrão mantém Dashboard e History do ancestral comum do PR. O módulo laboratorial existente é acessível por inicialização alternativa, sem botões, menus ou estilos nas telas operacionais.
- Feche o PORTUS antes de iniciar o modo alternativo. Não execute duas instâncias simultaneamente.
- Windows: execute o binário instalado com o argumento --laboratory (por exemplo, por um atalho separado).
- Desenvolvimento: com Vite ativo, execute Electron com --laboratory.
- O modo exige validação de versão, base central configurada e sessão autorizada; mantém as permissões IPC existentes.
- O módulo preditivo de cor Rev. 02 continua uma entrega separada e não está implementado aqui.
- O workflow de proteção compara arquivos existentes com o ancestral comum; alterações futuras legítimas exigem revisão explícita do escopo do PR.
- Não aplicar migrations em produção nem liberar o merge sem build, testes de regressão e homologação operacional.
