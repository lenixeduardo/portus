# Plano — ajuste solicitado pelo cliente em 04/12/2026
Fonte: transcrição WhatsApp fornecida pelo usuário. Tela adicional dentro do PORTUS exclusivamente Master; operadores de laboratório e caramelo mantêm telas atuais. Cliente solicita retorno da leitura por código de barras e senha alfanumérica de quatro caracteres.
1. Integrar rota Master, IPC com sessão central revalidada e SELECT-only para banco de monitoramento; descontinuar servidor HTTP externo.
2. Manter motor, polling, histórico e backtest. Serviço segue separado em segundo plano no servidor, não depende do login Master.
3. Reaproveitar scanner existente; evitar interceptação do PIN digitado no campo senha; manter etiquetas operacionais e negar login administrativo por etiqueta. Confirmar leitor físico, sufixo e etiquetas existentes em homologação.
4. Permitir quatro caracteres ASCII alfanuméricos exclusivamente em operadores de produção/laboratório, preservar senhas existentes e mínimo anterior para privilegiados. Não alterar credenciais reais automaticamente. Hash bcrypt e bloqueio atual de cinco tentativas por 15 minutos em memória permanecem; bloqueio persistente central e revisão de risco antes da liberação industrial são pendências. Não tratar PIN como segundo fator.
5. Testar tipo/build, IPC direto não Master, logout/revogação, scanner físico, cadastro e troca de credencial por perfil, regressão visual e captura. Não alterar Dashboard/History nem migrations existentes. Sem merge/deploy.
6. Configurar PORTUS_COLOR_DASHBOARD_URL com role SELECT-only na estação Master. Serviço e banco dedicado conforme README. Sem exposição HTTP. Homologar PostgreSQL real e previsão antes de produção.

## Diretriz corrigida — 06/12/2026
Substitui os itens 1 e 6 quanto ao banco e acesso: PostgreSQL central existente, migration 036, acesso exclusivo PRODUCTION (inclusive operadores), sem variável adicional. O serviço usa a instalação servidor existente. Nenhuma alteração em telas operacionais.

## Revisão de permissões — 06/12/2026
Substitui a restrição exclusiva por setor: Master e Supervisor podem consultar o monitoramento em qualquer setor, inclusive Laboratório. Operador somente PRODUCTION. Perfil admin legado mantém a regra anterior (PRODUCTION). Banco central único e migration 036 permanecem inalterados.
