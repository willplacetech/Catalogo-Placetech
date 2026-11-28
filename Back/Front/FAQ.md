# ❓ FAQ - Perguntas Frequentes

## 🔍 Geral

### P: Onde fica o botão "Importar Preços"?
**R:** Na página **Produtos** (no Dashboard), no canto superior direito, ao lado da busca. É um botão verde com o ícone 📊.

### P: Posso importar sem uma lista?
**R:** Não. Você precisa colar a lista de preços do fornecedor. Para entender o formato, veja `TESTE_IMPORTADOR.md`.

### P: Quantos produtos posso importar de uma vez?
**R:** Até 100+ produtos. O sistema processa em paralelo (5 por vez) para melhor performance.

### P: Quanto tempo leva para importar 50 produtos?
**R:** Aproximadamente 5-10 segundos (incluindo busca de imagens).

---

## 💰 Preço

### P: Como funciona o cálculo do preço final?
**R:** Fórmula: `(Preço Custo × 1,07) + 500`

Exemplo:
- Fornecedor: R$ 6.990,00
- Sistema: (6.990 × 1,07) + 500 = **R$ 7.958,30** ✅

### P: Posso mudar a fórmula de preço?
**R:** Não diretamente no sistema. Você pode editar o preço individual depois de importar, ou modificar a fórmula no código (arquivo `parseListaPrecos.js` linha 66).

### P: E se quiser usar outro percentual?
**R:** Edite o arquivo `Front/src/utils/parseListaPrecos.js`:
```javascript
// Atual:
const precoFinal = parseFloat(((precoCusto * 1.07) + 500).toFixed(2));

// Novo (ex: 1.10 = 10% + R$400):
const precoFinal = parseFloat(((precoCusto * 1.10) + 400).toFixed(2));
```

### P: Pode haver erros de arredondamento?
**R:** Não. Todos os preços são arredondados para 2 casas decimais (centavos).

---

## 📋 Lista de Preços

### P: Qual formato a lista deve ter?
**R:** Deve seguir este padrão:
```
———⬇️ CATEGORIA ⬇️———

📲 NOME DO PRODUTO
⬜️ COR *R$ PREÇO*
🟦 OUTRA COR *R$ PREÇO*
```

Veja `TESTE_IMPORTADOR.md` para um exemplo completo.

### P: Posso usar a lista como um Word/PDF?
**R:** Copie o texto do Word/PDF e cole no campo. Se tiver imagens ou formatação especial, pode não funcionar bem.

### P: O que é "CPO"?
**R:** Certified Pre-Owned (iPhone recondicionado pela Apple). O sistema detecta e categoriza automaticamente.

### P: Posso importar listas de outros fornecedores?
**R:** Teoricamente sim, mas o parser foi otimizado para o formato de lista do fornecedor Apple. Outros formatos podem não funcionar bem.

### P: A lista pode ter espaços em branco extras?
**R:** Sim. O parser remove espaços automaticamente.

---

## 🖼️ Imagens

### P: Como as imagens são buscadas?
**R:** Automaticamente pelo backend usando uma das seguintes estratégias:
1. Unsplash (se configurado)
2. Pixabay (se configurado)
3. Bing Image Search (padrão, sem configuração)

### P: Preciso configurar API de imagens?
**R:** Não é obrigatório. O sistema funciona com Bing (padrão). Para melhor qualidade, configure Unsplash ou Pixabay.

### P: Como configurar Unsplash?
**R:** Veja `OTIMIZACAO_GUIA.md` > "Melhorando a Busca de Imagens".

### P: As imagens podem estar em branco quando importo?
**R:** É normal. O backend busca as imagens durante o processamento. Elas aparecerão na tabela após o save.

### P: Posso adicionar imagens manualmente?
**R:** Sim. No formulário de revisão, edite o campo "URL da imagem" com a URL completa (ex: `https://...`).

### P: Que formatos de imagem são suportados?
**R:** JPG, PNG, WebP. O sistema aceita qualquer URL válida de imagem.

---

## ✏️ Edição

### P: Posso editar produtos depois de importar?
**R:** Sim! Use o botão de lápis (🖊️) na tabela de produtos.

### P: Posso editar antes de confirmar?
**R:** Sim! No modal de revisão, todos os campos são editáveis.

### P: Posso remover um produto da importação?
**R:** Sim. No modal de revisão, clique no botão 🗑️ ao lado do produto.

### P: Se editar o nome, preciso editar o preço também?
**R:** Não. O preço já está calculado. Você pode editar um independentemente do outro.

---

## ❌ Erros

### P: "Nenhum produto encontrado"
**R:** A lista não segue o formato esperado. Verifique se tem:
- Emojis de produto (📱 💻 ⌚️)
- Preços no formato `*R$ 1000.00*`
- Categorias com `⬇️`

Copie de `TESTE_IMPORTADOR.md` para testar.

### P: "Preço inválido"
**R:** O preço precisa ser um número válido (ex: 1000.00, não "mil reais").

### P: "Preencha todos os campos"
**R:** Nome e preço são obrigatórios. Categoria é opcional (padrão: "Importado").

### P: Produtos foram salvos mas com erros
**R:** O sistema mostra quantos foram salvos vs. falharam. Revise a lista de erros e tente novamente.

### P: Modal não abre
**R:** Tente:
1. Atualizar página (F5)
2. Limpar cache do navegador (Ctrl+Shift+Del)
3. Verificar console (F12) para erros

---

## 🔄 Importações Múltiplas

### P: Posso fazer múltiplas importações no mesmo dia?
**R:** Sim, sem limite. Cada importação é independente.

### P: Posso sobrescrever produtos antigos?
**R:** Não automaticamente. O sistema cria novos produtos. Para remover os antigos, delete-os manualmente na tabela.

### P: Como saber qual importação é mais recente?
**R:** A tabela ordena por data de criação (mais recentes primeiro). Você também pode filtrar por categoria.

---

## 🛡️ Segurança

### P: Os dados são salvos com segurança?
**R:** Sim. Sistema valida todos os dados antes de salvar, sem armazenar informações sensíveis.

### P: Pode haver vazamento de dados ao importar?
**R:** Não. O sistema não compartilha seus dados com terceiros. As imagens são buscadas apenas para armazenar a URL (não o arquivo).

### P: Posso confiar nas imagens do Unsplash/Pixabay?
**R:** Sim. Ambas são bibliotecas confiáveis de imagens livres.

---

## ⚡ Performance

### P: Por que demora tanto para importar 100 produtos?
**R:** Porque:
1. Parsea a lista (50ms)
2. Envia ao backend (100ms)
3. Valida cada produto (~10ms cada)
4. Busca imagem para cada (~500ms cada)
5. Salva no BD (~50ms cada)

Total: ~50 + 1000 + 100 + 5000 + 5000 = ~11 segundos (normal)

### P: Pode haver timeout?
**R:** Sim, se a rede estiver muito lenta. O limite é de 30 segundos. Se exceder, tente importar menos produtos por vez.

### P: Processa de forma paralela?
**R:** Sim, até 5 produtos simultâneos no backend.

---

## 🔧 Técnico

### P: Qual tecnologia usa?
**R:** 
- Frontend: React + Vite + Tailwind CSS
- Backend: Node.js + Express + MongoDB
- API: REST

### P: Posso modificar o código?
**R:** Sim, é código aberto. Faça as modificações necessárias.

### P: Como ativar modo debug?
**R:** No navegador, pressione F12 (Developer Tools) e vá para Console. Erros aparecerão em vermelho.

### P: Existe API pública?
**R:** Sim, em `/api/produtos/importar-lote`. Veja `IMPORTADOR_PRECOS.md` > Endpoints.

---

## 📊 Dados

### P: Onde os produtos são salvos?
**R:** No MongoDB (Atlas cloud ou local, conforme sua configuração).

### P: Posso exportar os produtos importados?
**R:** Não há função direta, mas você pode usar ferramentas do MongoDB para export.

### P: Posso fazer backup?
**R:** Sim. MongoDB oferece backup automático (se usar Atlas). Veja `OTIMIZACAO_GUIA.md` para mais detalhes.

### P: Posso deletar produtos em massa?
**R:** Não há função direta. Você precisa deletar um por um na tabela.

---

## 🆘 Não Encontrou Sua Pergunta?

Consulte:
- **Dúvidas de uso?** → `IMPORTADOR_PRECOS.md`
- **Quer testar?** → `TESTE_IMPORTADOR.md`
- **Como usar passo-a-passo?** → `GUIA_VISUAL.md`
- **Detalhes técnicos?** → `CHECKLIST_IMPLEMENTACAO.md`
- **Otimização?** → `OTIMIZACAO_GUIA.md`

---

**Última atualização**: 2026-09-01  
**Versão**: 1.0  
**Contribuições**: Bem-vindas! 🚀
