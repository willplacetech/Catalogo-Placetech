# Placetech Backend

API da Placetech Lindoia — Sistema de Catálogo e Pedidos

## Tecnologias
- Node.js + Express
- MongoDB
- Mercado Livre / Extração de links

## Variáveis de Ambiente
Crie um arquivo `.env`:

```env
MONGODB_URI=mongodb+srv://...
PORT=5000
ADMIN_USER=admin
ADMIN_PASSWORD=uma-senha-forte
JWT_SECRET=uma-chave-longa-e-aleatoria
GROQ_API_KEY=chave-da-groq
```

`ADMIN_PASSWORD` e `JWT_SECRET` não devem ser commitados nem compartilhados. O frontend pode apontar para outra API usando `VITE_API_URL` no ambiente de build.

No painel administrativo de produtos, **Buscar imagem com IA** pesquisa imagens públicas pelo nome do produto, usa a `GROQ_API_KEY` para ordenar as sugestões e só grava a URL depois que o administrador escolhe uma candidata. Os endpoints de busca e gravação exigem perfil administrador; confirme os direitos de uso da imagem no site de origem antes de publicá-la.

## Sincronização pública da iFonte

A coleta usa Playwright para navegar pela interface pública da iFonte, sem login, interceptação de respostas ou chamadas a endpoints da iFonte. A cobertura combina categorias, condições e buscas por aliases, incluindo acessórios Apple como Magic Keyboard, Magic Mouse e Magic Trackpad e produtos nomeados como Smart Band Xiaomi e Sonar Striker Cast Garmin; qualquer lista que não estabilize ou cuja cobertura não possa ser comprovada interrompe a execução.

Regra obrigatória para todos os fluxos, inclusive fallback e novas tentativas: acessar a iFonte somente por scraping da interface web pública no navegador. Nunca chamar APIs/endpoints da iFonte. A API própria do catálogo PlaceTech, quando usada para persistir snapshots, é um destino separado e não é uma API da iFonte; o fallback local grava diretamente no MongoDB do catálogo.

O monitor e a API do catálogo validam os mesmos nomes de marca; publique a atualização do backend antes de sincronizar quando novos padrões de nome forem adicionados, ou o endpoint pode rejeitar o snapshot.

```powershell
npm run ifonte:sync
npm run ifonte:sync -- --max-products=1
npm run ifonte:sync -- --allow-partial
npm run ifonte:sync -- --allow-partial --comparison=ifonte-comparativo.json
npm run ifonte:sync:apply -- --allow-partial
```

`--comparison=CAMINHO` gera um JSON somente de prévia com alterações candidatas por produto/variante, incluindo custo atual versus custo da oferta pública, novos rascunhos e seus dados de imagem. O resumo da coleta acompanha o arquivo; falhas, avisos de imagem e correspondências ambíguas devem ser revisados antes de decidir o que aplicar.

Produtos existentes com correspondência exata de modelo/variante recebem somente a atualização de custo/preço em rascunho; a imagem do catálogo não é alterada. Imagem ausente, inválida ou divergente entre filtros não bloqueia essa atualização nem a criação de um novo rascunho. Nesses casos a imagem de origem é omitida e o aviso aparece no comparativo; novos rascunhos sem imagem usam o fallback visual da aplicação.

`--allow-partial` é opt-in e a primeira execução permanece em prévia. Ele pode aplicar apenas produtos revalidados individualmente após divergência de cobertura ou falhas de coleta (`COLLECTION_FAILED`, `RESULT_LIMIT` ou `COVERAGE_INCOMPLETE`), e continua tentando as marcas seguintes. A gravação exige ao menos um produto validado e falhas explícitas; produtos ambíguos ou inválidos não são aplicados. A execução fica marcada como parcial e não implica que a lista esteja completa. HTTP 429 e bloqueios da origem continuam impedindo todas as gravações. A aplicação usa o MongoDB do catálogo, mantendo alterações em rascunhos para revisão; não chama API da iFonte nem altera `produtos.json`. Confira a prévia antes de usar `ifonte:sync:apply`.

Quando a coleta agendada do GitHub valida o snapshot mas a API Render falha, o workflow guarda o payload por sete dias. A recuperação reenvia o mesmo snapshot, sem nova coleta; o fallback local continua sendo prévia primeiro e aplicação explícita. Consulte [o plano de contingência iFonte](./docs/desbloqueio-pipeline-ifonte.md) para os três níveis e critérios de parada.

#### Obscura como mecanismo opcional do navegador

O coletor também pode usar o [Obscura oficial](https://github.com/h4ckf0r0day/obscura/releases) por CDP, sem alterar os passos de navegação do crawler. Playwright continua sendo o padrão; instale o binário Obscura padrão (não `-stealth`) e selecione-o com `IFONTE_BROWSER_ENGINE=obscura`. `OBSCURA_BIN` pode apontar para o executável quando não estiver no `PATH`. O adaptador inicia `obscura serve` em uma porta local aleatória e usa `--obey-robots`; não ativa `--stealth`, proxy ou fingerprint spoofing.

```powershell
$env:IFONTE_BROWSER_ENGINE = 'obscura'
$env:OBSCURA_BIN = 'C:\caminho\para\obscura.exe'
npm run ifonte:sync
```

O primeiro teste deve ser uma prévia, nunca `--apply`. O mecanismo ainda não foi validado contra a interface atual da iFonte; diferenças na implementação de navegador podem impedir a navegação. Respeite HTTP 429 e interrupções por cobertura: não habilite stealth nem tente contornar bloqueios.

Para os workflows agendado e manual do GitHub Actions, a variável do repositório `IFONTE_BROWSER_ENGINE=obscura` ativa a instalação do binário Linux v0.2.8, validado por SHA-256. Sem essa variável, os workflows seguem usando Playwright.

O monitoramento agendado roda diariamente pelo GitHub Actions às 11h de São Paulo (14h UTC), e também pode ser iniciado manualmente; com o checkpoint da hospedagem bloqueando runners de datacenter, o Agendador de Tarefas local (acima) é a via ativa de coleta diária. Configure na API `IFONTE_SYNC_TOKEN`, no GitHub Secret o mesmo nome `IFONTE_SYNC_TOKEN` e no GitHub Variable `IFONTE_API_URL` com a URL HTTPS completa de `POST /api/ifonte/snapshot`.

O workflow envia snapshots completos à API do projeto. Alterações de preço/imagem e novos produtos permanecem indisponíveis como rascunhos até revisão administrativa. `produtos.json` e o resumo do job só refletem diferenças reais; o snapshot só é salvo após confirmação da API. O workflow não recebe `MONGODB_URI` nem credenciais da iFonte.

#### Pausa polida de navegação

`IFONTE_POLITE_DELAY_MS` (opcional, padrão `0`) define uma pausa com pequena variação aleatória entre buscas da vitrine e entre aberturas de detalhe na coleta real. Os testes não aplicam espera; o workflow usa `1800` ms no monitor agendado e `1200` ms na recuperação manual. A pausa apenas reduz a frequência de navegação: ela nunca força retry em HTTP 429. Ao detectar limite, a coleta interrompe, registra o diagnóstico e não grava; não use stealth, proxy ou contorno de bloqueio.

#### Coleta diária local (Agendador de Tarefas do Windows)

O Agendador do Windows executa `Back/scripts/executar-verificacao-diaria-ifonte.ps1` diariamente às 11:30 (horário local), trinta minutos após o cron diário do GitHub Actions às 11:00. Ele consulta o histórico do dia no MongoDB do catálogo; se ainda não houver execução `scheduled` concluída do Actions/Render, inicia o fallback local imediatamente no MongoDB, sem espera adicional. Configure `MONGODB_URI` em `Back/.env`; não é necessário configurar token da API para esse fallback.

O fallback aplica apenas produtos validados no modo parcial, preservando rascunhos para revisão administrativa. Considera sucesso completo todas as marcas completas; considera parcial aceitável uma maioria estrita das marcas completa e ao menos um produto processado. Em falha transitória `COLLECTION_FAILED` sem escritas, faz três tentativas iniciais, separadas por dez minutos; se todas falharem, continua de hora em hora até conseguir. HTTP 429 (`RATE_LIMITED`) e checkpoint/bloqueio (`TARGET_BLOCKED`) encerram a execução sem novo retry ou gravação. Outras falhas sem maioria e com gravações encerram com erro e aparecem no log diário em `Back/logs/ifonte-diario-AAAA-MM-DD.log`.

Para agendar ou atualizar a tarefa:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File Back/scripts/agendar-monitor-ifonte.ps1
# horário personalizado: -Horario '12:00'
# remover: -Remover
```

O Agendador requer a sessão interativa do usuário para usar a instalação local do navegador e o `.env`. A tarefa não tem limite de duração e ignora uma nova instância enquanto a anterior ainda estiver tentando; o script legado `executar-monitor-local.ps1` continua disponível para executar manualmente o monitor completo que envia snapshot ao Render.

### Recuperação manual de produtos ausentes

Na tela administrativa **Produtos**, use o botão **Recuperar produtos ausentes** e informe:

- `query`: termo obrigatório para a busca pública;
- `category` e `condition`: valores exatamente como aparecem na interface da iFonte;
- `action`: `preview` (padrão, sem gravações) ou `sync`.

O botão chama a API do catálogo, que executa a coleta e acompanha o resultado sem abrir o GitHub Actions. A execução roda em segundo plano no servidor para não manter a requisição HTTP aberta durante a navegação. O escopo precisa ser completo e retornar menos de 20 resultados; atingir o limite visível bloqueia a operação por segurança. `preview` classifica os itens sem alterar o catálogo. `sync` cria somente rascunhos indisponíveis para produtos realmente ausentes; não atualiza produtos existentes. Nenhuma execução manual altera `produtos.json`, que continua reservado ao monitoramento agendado com cobertura completa.

Falhas de coleta ficam no histórico iFonte do painel administrativo com o escopo, motivo e quantidade observada/limite. O servidor da API precisa ter o navegador e as dependências do Playwright instalados (`npx playwright install --with-deps chromium`) para executar a recuperação direta. Essa ação usa a autenticação de administrador do catálogo; `IFONTE_SYNC_TOKEN` continua restrito às rotas usadas pelos workflows, nunca ao frontend. O monitoramento agendado completo permanece no GitHub Actions.

Para executar localmente, prefira a simulação e não configure credenciais de produção em testes. O modo padrão continua bloqueando qualquer coleta incompleta; `--allow-partial` é uma exceção explícita, exige produtos validados e nunca contorna HTTP 429 ou bloqueios da origem.

Configure os segredos e variáveis necessários antes de habilitar o workflow. A URI do MongoDB compartilhada anteriormente deve ser rotacionada; ela não faz parte deste workflow e não deve ser colocada no repositório.