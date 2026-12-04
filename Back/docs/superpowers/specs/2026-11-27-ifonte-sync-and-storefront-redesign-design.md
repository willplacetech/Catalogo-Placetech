# Sincronização iFonte e redesign do catálogo

**Status:** aprovada e em implementação
**Data:** 2026-11-27
**Escopo:** backend, rotina agendada e vitrine pública do CatalogoLoja

## Contexto e objetivo

Atualizar os custos do catálogo a partir da iFonte diariamente às 11h de São Paulo, exceto aos domingos. A coleta deve procurar primeiro por marca, conferir a cobertura do catálogo público carregado e, depois, pesquisar cada produto individualmente. Incluir novos itens encontrados como rascunhos para revisão administrativa.

Depois da sincronização, adaptar à identidade Placetech a estrutura comercial da iFonte — busca, categorias, carrossel de destaques e listagem completa — sem copiar pixel a pixel nem reutilizar elementos proprietários da fonte. Mostrar claramente se o preço de referência foi atualizado tanto para clientes quanto para administradores.

## Requisitos aprovados

- Consultar Apple, Xiaomi e Garmin. Não consultar Google Fitbit.
- Executar às 11h, horário de São Paulo, de segunda a sábado.
- Pesquisar cada marca, validar quantos resultados públicos foram carregados e comparar todos esses resultados com o catálogo.
- Pesquisar os produtos individualmente antes de alterar custos ou cadastrar um produto novo.
- Atualizar apenas custos confirmados; manter inalterados preços de venda, estoque, disponibilidade e pedidos.
- Cadastrar novidades como rascunhos indisponíveis, sujeitos à revisão administrativa antes de aparecerem para clientes; um administrador também pode optar explicitamente por publicar todos os rascunhos sem revisão.
- Usar a URL direta da foto pública da iFonte em novos rascunhos, com carregamento direto e fallback se a URL falhar.
- Sinalizar a atualização no catálogo do cliente e fornecer estado detalhado no painel administrativo.
- Refazer a organização visual da vitrine depois de concluir a sincronização.
- Incluir carrossel acessível de destaques e manter todos os produtos publicados na grade principal; novidades continuam ocultas como rascunhos até revisão.
- Preservar tema claro, legível e confortável, assim como carrinho, comparação e troca.

## Limite da fonte pública

A coleta não fará login nem tentará contornar controles de acesso. “Cobertura completa” significa todos os resultados públicos disponíveis para as três marcas na execução atual, não o catálogo autenticado da iFonte. A listagem anônima observada anteriormente carregou 641 títulos após rolagem incremental, enquanto uma sessão autenticada anterior mostrou 789 produtos. A rotina não pode declarar cobertura integral quando a interface não expõe um total verificável ou quando a paginação não chega à contagem esperada. A união de IDs das buscas por nome comercial deve ser exatamente igual aos IDs do catálogo público completo filtrados pela marca: itens ausentes, extras ou divergência de quantidade tornam a marca parcial e bloqueiam gravações.

Os preços exibidos como “a partir de” são ofertas mínimas do modelo, não necessariamente o custo de todas as combinações. Uma consulta individual só autoriza atualização quando produto, geração, capacidade, cor e demais atributos expostos identificarem inequivocamente a variante. Preço agregado, variante ambígua, busca incompleta e falha de origem não alteram custo.

## Arquitetura

### Coletor agendado

- Executar como tarefa Cron independente no Render, separada do processo HTTP para não depender de a API permanecer acordada.
- Agendar `0 14 * * 1-6` em UTC, equivalente a 11h em `America/Sao_Paulo` na configuração atual. Registrar o fuso de negócio e revisar a conversão caso as regras de fuso mudem.
- Reutilizar o repositório, conexão MongoDB e modelos do backend; não expor uma rota pública de escrita nem exigir credenciais de administrador no navegador.
- Automatizar a interface pública da iFonte. Para cada marca, selecionar as buscas por nome comercial, percorrer o catálogo público completo e exigir igualdade exata dos conjuntos de IDs e das contagens; comparar também o total anunciado, quando disponível.
- Persistir um registro de execução com início/fim, marca, contagem anunciada/carregada, cobertura, resultado, erros e totais de atualizados, pendentes e novidades.
- Ser idempotente: repetir uma execução não cria duplicatas nem atualiza a mesma variante duas vezes.

### Correspondência e escrita

1. Obter uma fotografia do conjunto público para Apple, Xiaomi e Garmin.
2. Comparar itens da iFonte com modelos/variantes da loja, preservando diferenças de geração, chip, RAM, armazenamento, tamanho, conectividade, condição e cor.
3. Pesquisar individualmente cada correspondência e validar os atributos e o preço ofertado.
4. Atualizar somente `variants.precoCusto` da variante confirmada. Produtos legados sem variantes atualizam o campo de custo legado correspondente, sem mudar o preço de venda efetivo. Como o preço legado pode ser calculado a partir do custo quando `precoPersonalizado` é nulo, preservar esse mesmo valor público em `precoPersonalizado` ao trocar o custo.
5. Se o produto não estiver cadastrado, criar modelo e variante indisponíveis, com o custo confirmado, URL direta da imagem pública e estado “rascunho para revisão”.
6. Sugerir, sem publicar automaticamente, o preço de venda de novos cadastros usando a fórmula de importação existente (`custo × 1,07 + R$ 500`). O administrador poderá revisar os campos antes de disponibilizar o item.
7. Não apagar, desativar nem zerar itens que não apareçam numa busca. Uma ausência ou falha só altera o estado da sincronização e exige revisão.

### Estado de atualização

Guardar por variante:

- resultado mais recente: atualizado, não encontrado, ambíguo, pendente de revisão ou erro;
- data/hora da última confirmação de preço;
- data/hora da última tentativa de sincronização;
- título consultado e URL pública da oferta, quando disponíveis;
- mensagem resumida para revisão administrativa.

“Atualizado” significa que a variante foi confirmada na execução mais recente que completou sua busca individual. “Não encontrado” só pode ser registrado se a busca individual terminou com sucesso; uma coleta incompleta ou falha da iFonte preserva o último custo e a última confirmação e registra a tentativa sem converter todos os itens ausentes em “não encontrado”. O histórico permite distinguir custo antigo de ausência confirmada.

Os produtos legados devem apresentar um estado compatível sem exigir migração destrutiva. O estado agregado do modelo é calculado a partir das variantes disponíveis para compra: atualizado se todas as variantes que compõem a oferta pública foram confirmadas na execução mais recente; parcial se só parte delas foi confirmada; não atualizado se nenhuma tiver confirmação válida. O painel administrativo sempre pode consultar o detalhe individual.

## Experiência do cliente

- Manter tema claro, cores e marca Placetech existentes.
- Reproduzir a hierarquia funcional de uma vitrine de comércio — busca em destaque, filtros, carrossel manual de destaques e grade com todos os produtos publicados — usando layout e componentes próprios da Placetech, sem clone pixel a pixel.
- Manter o menu fixo/recolhível à direita e adaptar o painel para telas pequenas.
- Exibir nos cards imagem, nome, preço de venda, variantes relevantes e indicação de atualização, sem mostrar o custo.
- Indicar “Atualizado em [data/hora]” quando as variantes que compõem a oferta pública foram confirmadas; caso contrário, mostrar que o preço não foi atualizado ou está parcialmente atualizado.
- Não exibir rascunhos, variantes indisponíveis ou custo ao cliente.
- A resposta pública da API deve excluir custos e metadados administrativos de sincronização, inclusive o campo de custo já presente nas variantes; expor somente o estado agregado e a data pública de atualização.
- Criar navegação fixa na lateral direita em telas grandes, recolhível para ícones; em telas pequenas, abrir como painel lateral a partir da direita. Controles devem ser acessíveis por teclado e manter alvos de toque adequados.
- Preservar carrinho, comparação, troca, links de detalhes e comportamento dos filtros existentes.
- Carregar imagens diretamente das URLs públicas da iFonte com `alt` descritivo, carregamento tardio e fallback local para imagens indisponíveis.

## Painel administrativo

- Mostrar estado por variante, horário da última confirmação, origem consultada e motivo de pendência/falha.
- Mostrar novidades em rascunho com ação individual de revisar/editar/publicar e opção administrativa de publicar todos sem revisão. A ação em lote exige perfil de administrador, marca o produto como publicado e disponível, mas não altera preços, estoque ou disponibilidade das variantes; itens sem variante comprável continuam indisponíveis para venda.
- Disponibilizar histórico resumido das execuções, incluindo cobertura por marca e erros. Uma execução parcial ou falha nunca deve aparentar sucesso completo.
- Não alterar a navegação existente do painel administrativo; a barra fixa à direita é da vitrine pública.

## Falhas, segurança e recuperação

- Se a iFonte estiver indisponível, a busca mudar de interface, o navegador não carregar, a contagem divergir ou uma marca não puder ser completamente percorrida, marcar a execução como parcial/falha e não afirmar cobertura completa.
- Continuar com as demais marcas somente se isso não fizer uma execução parcial parecer bem-sucedida; registrar o resultado individual e geral.
- Não transformar valores inválidos, preços ausentes ou resultados ambíguos em zero nem em atualização válida.
- Preservar custos anteriores em caso de falha; nunca alterar preço de venda de item existente.
- Restringir URLs de imagem a HTTPS e hosts públicos da iFonte observados/permitidos. A URL da imagem é pública por necessidade de renderização; a URL da oferta consultada e os detalhes da execução permanecem administrativos. Tratar erro ou expiração com imagem fallback; não baixar nem hospedar cópias das imagens.
- Não guardar tokens de sessão, cookies ou credenciais da iFonte. A operação é sem login.
- Limitar novas gravações a dados identificados na página pública e enviar novos itens para revisão, não publicação automática.

## Sequência de implementação

1. Implementar coleta pública por marca, verificação de cobertura, busca individual, correspondência, execução idempotente e atualização exclusiva de custo.
2. Implementar rascunhos de novidades, status por variante e histórico administrativo.
3. Expor status agregado de atualização na API pública sem expor custo, URL interna ou detalhes administrativos.
4. Ajustar o painel para revisão de rascunhos e consulta dos estados/histórico.
5. Redesenhar a vitrine, validar comportamento responsivo e preservar fluxos comerciais.
6. Ativar o Cron do Render somente após uma execução de simulação conferida; observar resultados antes de permitir escrita automática.

## Critérios de aceite

### Sincronização

- O agendamento roda de segunda a sábado às 11h de São Paulo e não roda aos domingos.
- O processamento verifica separadamente Apple, Xiaomi e Garmin e relata a contagem pública carregada e eventual divergência.
- A cobertura só é declarada completa quando todos os resultados públicos puderem ser contados e percorridos.
- Uma variante só tem custo alterado após busca individual e correspondência inequívoca.
- Preços de venda, estoque e disponibilidade de produtos existentes permanecem inalterados.
- Google Fitbit é ignorado.
- Novidades geram rascunhos sem publicação e sem duplicação em reexecuções.
- Erros, ausência, divergência de contagem e ambiguidades permanecem visíveis e não sobrescrevem custos.
- Há simulação sem escrita e histórico auditável de cada execução.

### Interface

- Clientes distinguem produtos atualizados de não atualizados sem ver custos internos.
- Administração identifica status por variante, novidades e motivo de falhas.
- Navegação fixa/recolhível à direita funciona no desktop e como painel lateral em telas pequenas.
- O carrossel pode ser operado por toque, teclado, setas e marcadores; a grade mantém um card para cada produto publicado, mesmo quando ele também aparece nos destaques.
- Busca, filtros, cards, imagens, links de detalhe, carrinho, comparação e troca continuam utilizáveis.
- Não há rascunhos expostos na API ou vitrine pública.

### Validação

- Testes unitários da normalização e correspondência verificam gerações, cores, armazenamento, RAM, tamanho, conectividade e casos ambíguos.
- Testes do coletor validam cobertura/paginação, falha da origem, idempotência e ausência de escrita em casos ambíguos.
- Testes da API verificam separação de custo e venda e ausência de dados administrativos na resposta pública.
- Testes de interface cobrem os estados atualizado/não atualizado, rascunhos no admin, menu colapsado, responsividade e imagens sem carregamento.
- Executar testes do backend e frontend, lint frontend e build de produção; realizar smoke test de uma execução em modo simulado antes de habilitar o Cron.

## Fora de escopo

- Consultar Google Fitbit.
- Acessar o catálogo autenticado, automatizar login ou contornar limites da iFonte.
- Alterar preços de venda ou regras de margem de produtos existentes.
- Remover produtos por não aparecerem numa busca pública.
- Publicar novidades automaticamente sem revisão administrativa.
- Modificar checkout, pedidos, regras de estoque, comparação de aparelhos ou fluxo de troca além de preservar sua integração com o catálogo.

## Referências do projeto

- [Modelo de variantes](../../../models/ProductVariant.js)
- [Agrupamento e filtros do catálogo](../../../utils/variantes.js)
- [Atualização de preços em lote](../../../controllers/atualizarPrecosLote.js)
- [Painel de produtos](../../../../Front/src/pages/ProdutosCrud.jsx)
- [Vitrine pública](../../../../Front/src/pages/catalogo.jsx)
- [Estilos da vitrine](../../../../Front/src/pages/Catalogo.css)
- [Tema e navegação compartilhados](../../../../Front/src/index.css)
