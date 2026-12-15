# Project Flow

Gestão de obras e projetos de engenharia em equipe. Inclui Kanban, Gantt, catálogo de disciplinas, pendências, vínculos TI, II, TT e IT e reprogramação do orçamento.

## Executar a versão independente

Use Node.js 24 ou superior em um servidor com armazenamento persistente. O aplicativo usa os módulos nativos do Node. Para validar as regras localmente, execute `npm test`. Os testes usam um banco temporário em memória.

1. Crie um [aplicativo OAuth no GitHub](https://github.com/settings/applications/new). Use a origem de sua instalação como página inicial e acrescente `/callback` como URL de retorno. Para testar localmente, use `http://127.0.0.1:3000` e `http://127.0.0.1:3000/callback`.
2. Consulte o campo `id` em `https://api.github.com/users/SEU_USUARIO`. Use o ID numérico da conta administradora. Confira a conta antes de conceder acesso.
3. Configure as variáveis abaixo no ambiente do servidor ou em um arquivo local `.env` fora do controle de versão.

```dotenv
BASE_URL=http://127.0.0.1:3000
FLOW_ADMIN=ID_NUMERICO_DO_ADMINISTRADOR
GITHUB_CLIENT_ID=IDENTIFICADOR_DO_APLICATIVO
GITHUB_CLIENT_SECRET=SEGREDO_DO_APLICATIVO
DB_PATH=flow.sqlite
HOST=127.0.0.1
PORT=3000
```

4. Execute `node --env-file=.env server.mjs` ou `npm start` com as variáveis já definidas. Entre pelo GitHub. O servidor cria as tabelas e o primeiro acesso autorizado carrega uma obra fictícia.
5. Abra **Administração**, escolha **Usuários** e clique em **Novo usuário**. Informe o ID numérico da conta GitHub e o perfil. O cadastro não envia convites. A pessoa acessa a mesma URL e entra com a conta cadastrada.

## Administração

A conta indicada em `FLOW_ADMIN` é a proprietária. Só ela pode cadastrar, alterar ou remover outros administradores. O painel protege a conta proprietária e impede que o administrador suspenda a própria conta.

| Perfil | Permissões |
| --- | --- |
| Administrador | Gerencia colaboradores e leitores, visualiza os indicadores e o histórico, além de editar as obras. |
| Colaborador | Consulta, cria, altera, importa e exporta obras. Pode excluir projetos. |
| Consulta | Visualiza todas as obras e pendências. O servidor bloqueia gravações. |

**Suspender** interrompe o acesso à API até a reativação. **Remover** exclui apenas o cadastro de acesso. As obras permanecem na base. Ao atualizar uma instalação existente, os membros atuais mantêm o perfil de colaborador.

A aba **Obras** consolida atrasos e pendências, excluindo demonstrações dos totais. A aba **Histórico** exibe os últimos 100 eventos de gestão da equipe e salvamento de obras registrados desde a instalação deste módulo. O histórico não armazena versões integrais de documentos nem registra cada consulta.

## Operação da equipe

O navegador consulta o servidor a cada quatro segundos enquanto a aba está visível e não há uma edição aberta. Ao salvar, o servidor confere a revisão da obra. Inclusões simultâneas recebem identificadores distintos. Alterações incompatíveis geram um aviso e a opção de baixar a edição local para revisão. Em caso de falha de rede, verifique o estado no servidor antes de repetir uma inclusão.

O menu **Backup** exporta obras em JSON. A importação cria cópias compartilhadas. As contas de acesso ficam fora do JSON. Para migrar de outra instalação, exporte na origem e importe uma vez no destino. Cada instalação usa seu próprio banco. Os backups contêm dados da equipe e precisam ficar fora do repositório público.

## Hospedagem

O GitHub armazena o código. A aplicação exige um processo Node com banco SQLite e não funciona sozinha no GitHub Pages. Use uma única instância com volume persistente para o banco e seus arquivos auxiliares. Em produção, configure HTTPS com proxy reverso, defina BASE_URL com a origem HTTPS sem caminho, ajuste o retorno OAuth e preserve o cabeçalho Origin. Mantenha o segredo OAuth no servidor. As sessões ficam em memória por até oito horas e expiram ao reiniciar o processo.

Esta versão usa autenticação GitHub. Instalações privadas com autenticação de outra plataforma e bancos distintos não compartilham dados automaticamente.
