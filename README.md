# Project Flow

Gestão de demandas, projetos e atividades em equipe. O catálogo reúne opções de engenharia, administração, planejamento, vistorias, manutenção, custos, contratações e TI. Inclui Kanban, Gantt, catálogo de disciplinas, etapas, vínculos TI, II, TT e IT e reprogramação do orçamento.

## Publicar na Cloudflare com banco D1

1. Em **Workers & Pages**, crie um Worker importando o repositório do GitHub. Autorize apenas o repositório escolhido. Use a branch `main`, nome `sinfra`, raiz do repositório, sem comando de build e comando de implantação `npx wrangler@4.92.0 deploy`. Desative builds de outras branches.
2. O Wrangler provisiona o banco `project-flow-db` com vínculo `DB`. Confira o vínculo em **Bindings**. O Worker cria as tabelas na primeira chamada à API com a configuração completa.
3. Em **Settings > Variables and Secrets**, adicione três valores do tipo **Secret** no ambiente de execução. Use `FLOW_ADMIN` para o e-mail do proprietário, `MAIL_FROM` para o remetente verificado na Brevo e `BREVO_API_KEY` para uma chave válida da Brevo. Salve e implante. Nunca inclua esses valores no código, nos logs ou em mensagens.
4. Abra o endereço HTTPS exibido no painel. Solicite o código do proprietário, verifique o login e cadastre a equipe. Teste os perfis antes de inserir dados reais. A tela inicial é pública e as APIs de dados exigem sessão. Não há login intermediário do ChatGPT.
5. O banco começa vazio. Para transferir demandas, combine uma pausa nas edições, exporte o backup de origem e importe uma única vez no destino. Confira contagens, etapas e cronogramas. Contas, histórico de auditoria e sessões não são transferidos pelo JSON. Mantenha a origem até concluir a conferência.

Use conta protegida com autenticação em dois fatores. Monitore as cotas de requisições e D1, especialmente com várias abas abertas. Mantenha backups separados e protegidos. Antes do uso institucional, valide o ambiente com a equipe de TI responsável.

## Executar em servidor Node.js

Use Node.js 24 ou superior em um servidor com armazenamento persistente. O aplicativo usa os módulos nativos do Node. Para validar as regras localmente, execute `npm test`. Os testes usam um banco temporário em memória.

1. No [Brevo](https://app.brevo.com/), [verifique o remetente](https://help.brevo.com/hc/pt/articles/208836149) e [gere uma chave de API](https://help.brevo.com/hc/pt/articles/40159485019794). O Brevo recebe o endereço de destino e o código para entregar cada mensagem.
2. Gere uma chave independente para o aplicativo com `openssl rand -hex 32`. Configure o endereço de e-mail do proprietário em `FLOW_ADMIN`. Mantenha todas as credenciais no servidor.
3. Configure as variáveis abaixo no ambiente do servidor ou em um arquivo local `.env` fora do controle de versão.

```dotenv
BASE_URL=http://127.0.0.1:3000
FLOW_ADMIN=proprietario@example.org
FLOW_CIPHER=CHAVE_ALEATORIA_DE_64_CARACTERES_HEXADECIMAIS
MAIL_FROM=remetente@example.org
BREVO_API_KEY=CHAVE_DA_API_BREVO
DB_PATH=flow.sqlite
HOST=127.0.0.1
PORT=3000
```

4. Execute `node --env-file=.env server.mjs` ou `npm start` com as variáveis já definidas. Informe o e-mail do proprietário e valide o código recebido. O servidor cria as tabelas e o primeiro acesso autorizado carrega uma demanda fictícia.
5. Abra **Administração**, escolha **Usuários** e clique em **Novo usuário**. Informe o e-mail de acesso e o perfil. O cadastro não envia convites. A pessoa acessa a mesma URL e entra com a conta cadastrada.

## Acesso por e-mail

O código de seis dígitos vale por cinco minutos. O servidor aceita até cinco tentativas. Cada reenvio aceito invalida o código anterior. O intervalo mínimo é de 60 segundos, com até oito solicitações por conta por hora. A sessão dura oito horas. A opção Sair revoga o acesso no navegador atual.

Na migração de uma instalação independente antiga, cadastre cada integrante pelo e-mail. Os IDs numéricos do GitHub não autorizam o login por e-mail. A instalação independente usa as variáveis do servidor. A tela de configuração do Brevo no painel é exclusiva da versão hospedada com identificação da plataforma.

## Administração

A conta indicada em `FLOW_ADMIN` é a proprietária. Só ela pode cadastrar, alterar ou remover outros administradores. O painel protege a conta proprietária e impede que o administrador suspenda a própria conta.

| Perfil | Permissões |
| --- | --- |
| Administrador | Gerencia colaboradores e leitores, visualiza os indicadores e o histórico, edita e exclui demandas e projetos. |
| Colaborador | Consulta, cria, altera, importa e exporta demandas e pode excluir projetos, inclusive o orçamento. |
| Consulta | Visualiza todas as demandas e etapas. O servidor bloqueia gravações. |

**Suspender** interrompe o acesso à API até a reativação. **Remover** exclui apenas o cadastro de acesso. As demandas permanecem na base. O campo Setor sugere GOO, GPE, GFO, GE, GME e GMA e também aceita texto livre. É opcional, pesquisável e pode ser preenchido nos cadastros existentes. O proprietário pode usar Editar perfil.

A aba **Demandas** consolida atrasos e etapas, excluindo demonstrações dos totais. A aba **Histórico** mostra gravações de demandas e mudanças de cadastro de todos os usuários em lotes de 100. Abra um registro novo para ver as diferenças. Eventos anteriores à atualização mantêm o resumo original. Alterações descartadas, tentativas recusadas e consultas não são gravações. O histórico pode conter dados excluídos da tela, inclusive nomes e etapas, e fica restrito à administração. Monitore o espaço do D1.

Para excluir, abra o projeto e confirme em **Excluir projeto/atividade**. As etapas do projeto e os vínculos correspondentes saem do cronograma. Os demais projetos são preservados e suas datas recalculadas. Uma demanda pode ficar vazia. Para incluir o orçamento, use **Novo item → Orçamento da obra**. Cada demanda admite um único orçamento, vinculado aos demais projetos. Em demandas em andamento, use **Novo item → Projeto/atividade já concluído(a)** para salvar as etapas informadas como concluídas. Cada data realizada em branco assume a data de hoje.

## Operação da equipe

O navegador consulta o servidor a cada quatro segundos enquanto a aba está visível e não há uma edição aberta. Ao salvar, o servidor confere a revisão da demanda. Inclusões simultâneas recebem identificadores distintos. Alterações incompatíveis geram um aviso e a opção de baixar a edição local para revisão. Em caso de falha de rede, verifique o estado no servidor antes de repetir uma inclusão.

O menu **Backup** exporta demandas em JSON. A importação cria cópias compartilhadas. As contas de acesso ficam fora do JSON. Para migrar de outra instalação, exporte na origem e importe uma vez no destino. Cada instalação usa seu próprio banco. Os backups contêm dados da equipe e precisam ficar fora do repositório público.

## Hospedagem

O GitHub armazena o código. O GitHub Pages sozinho não executa as APIs. As orientações seguintes são específicas da opção Node.js. Use uma única instância com volume persistente para o banco e seus arquivos auxiliares. Em produção, configure HTTPS com proxy reverso, defina BASE_URL com a origem HTTPS sem caminho, preserve o cabeçalho Origin e mantenha o banco e as variáveis de ambiente fora da pasta pública. Instalações em servidores diferentes têm bases independentes.
