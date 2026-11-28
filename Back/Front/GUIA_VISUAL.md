# 📸 Guia Visual Passo-a-Passo

## 🎯 Objetivo

Converter uma lista de preços de texto em produtos cadastrados automaticamente.

---

## 📍 Localização do Botão

```
Página: Dashboard → Produtos
Local: Top-right, próximo ao filtro
Botões:
┌─────────────────┬──────────────────┐
│ Cadastro Manual │ 📊 Importar      │
│ (azul)          │ Preços (verde)   │
└─────────────────┴──────────────────┘
```

---

## 🔄 Fluxo Completo

### ETAPA 1️⃣ - Abrir Modal

```
Dashboard → Página Produtos
           ↓
     Clique no botão "📊 Importar Preços"
           ↓
     Modal abre com um grande campo de texto
```

### ETAPA 2️⃣ - Colar Lista

```
Modal vazio com placeholder:
┌─────────────────────────────────────────┐
│ 📋 Cole a lista de preços aqui:         │
├─────────────────────────────────────────┤
│                                         │
│ ⌚️🖥️📱 LISTA IPHONE/IPHONE CPO/...    │  ← Cole aqui
│ 📝LISTA UNIFICADA 📝                    │
│                                         │
│ 📲 17 PRO MAX 256gb                     │
│ ⬜️ SILVER (PRATA) *R$ 6.990.00*        │
│ ...                                     │
│                                         │
│                                         │
│                                         │
└─────────────────────────────────────────┘

Depois de colar:

[  Analisar Lista  ] ← Clique aqui
```

### ETAPA 3️⃣ - Analisar

```
Sistema processa...
⏳ Processando... (0/30)
⏳ Processando... (10/30)
⏳ Processando... (30/30)

Alert: ✅ 30 produtos extraídos!
       Revise os dados antes de salvar.
```

### ETAPA 4️⃣ - Revisar

```
Modal muda para modo de revisão:

✅ 30 Produtos Extraídos                [Voltar para colagem]

┌────────────────────────────────────────────┐
│ 📌 Produto #1                              │
├────────────────────────────────────────────┤
│ Nome:      [iPhone 17 Pro Max - SILVER  ]  │
│ Categoria: [IPHONE LINHA 17             ]  │
│ Preço:     [7958.30                     ]  │
│ Imagem:    [https://...                 ]  │
│                                  [🗑️ Remov…│
├────────────────────────────────────────────┤
│ 📌 Produto #2                              │
│ Nome:      [iPhone 17 Pro Max - DEEP BLU]  │
│ Categoria: [IPHONE LINHA 17             ]  │
│ ...                                        │
└────────────────────────────────────────────┘

Você pode:
- ✏️ Editar qualquer campo
- 🗑️ Remover produtos clicando no botão de lixeira
- ↩️ Voltar à colagem de lista

Quando estiver pronto:
[✅ Confirmar & Importar 30] [↩️ Voltar]
```

### ETAPA 5️⃣ - Confirmar

```
Alert: Salvar 30 produtos? Esta ação não pode ser desfeita.
       [Cancelar] [Confirmar]

Clique "Confirmar"
```

### ETAPA 6️⃣ - Processando

```
Modal mostra progresso:

💾 Salvando... (5/30)
💾 Salvando... (10/30)
...
💾 Salvando... (30/30)

[✅ Confirmar & Importar 30]
```

### ETAPA 7️⃣ - Sucesso!

```
Alert: ✅ 30 produtos importados com sucesso!

Modal fecha automaticamente.
Tabela atualiza com os novos produtos:

┌──────┬─────────────────────┬─────────┬───────────────┬────────┐
│ Foto │ Produto             │ Preço   │ Categoria     │ Status │
├──────┼─────────────────────┼─────────┼───────────────┼────────┤
│ 📱   │ iPhone 17 Pro Max…  │ R$ 7958│ IPHONE LINHA…│ ✅ Ativo│
│ 📱   │ iPhone 17 Pro…      │ R$ 7858│ IPHONE LINHA…│ ✅ Ativo│
│ 📱   │ iPhone 17 Air…      │ R$ 5964│ IPHONE LINHA…│ ✅ Ativo│
│ ...  │ ...                 │ ...     │ ...           │ ...    │
└──────┴─────────────────────┴─────────┴───────────────┴────────┘
```

---

## 🎨 Interface em Detalhe

### Modal - Etapa 1 (Entrada)

```
┌─────────────────────────────────────────────────────────┐
│ ✖️ 📊 Importador de Preços                              │
│    Cole a lista do fornecedor para cadastrar em lote    │
├─────────────────────────────────────────────────────────┤
│                                                          │
│ 📋 Cole a lista de preços aqui:                         │
│                                                          │
│ ┌──────────────────────────────────────────────────────┐│
│ │ ⌚️🖥️📱 LISTA IPHONE/IPHONE CPO...                   ││
│ │ 📝LISTA UNIFICADA 📝                                ││
│ │ 🚨 RETIRADAS 45-60 MINUTOS APOS O PAGAMENTO 🚨     ││
│ │                                                      ││
│ │ ———⬇️ IPHONE LINHA 17 ⬇️———                        ││
│ │ 📲 17 PRO MAX 256gb                                ││
│ │ ⬜️ SILVER (PRATA) *R$ 6.990.00*                    ││
│ │ ...                                                 ││
│ └──────────────────────────────────────────────────────┘│
│                                                          │
│ ┌──────────────────────────────────────────────────────┐│
│ │        [✅ Analisar Lista]                           ││
│ └──────────────────────────────────────────────────────┘│
│                                                          │
│ 📝 Formato esperado:                                    │
│    • A lista será parseada automaticamente              │
│    • Preço final = (custo × 1,07) + R$ 500            │
│    • Imagens serão buscadas automaticamente            │
│    • Você poderá revisar antes de confirmar           │
│                                                          │
└─────────────────────────────────────────────────────────┘
```

### Modal - Etapa 2 (Revisão)

```
┌─────────────────────────────────────────────────────────┐
│ ✖️ 📊 Importador de Preços                              │
│    Cole a lista do fornecedor para cadastrar em lote    │
├─────────────────────────────────────────────────────────┤
│                                                          │
│ ✅ 30 Produtos Extraídos              [Voltar para cola]│
│                                                          │
│ ┌──────────────────────────────────────────────────────┐│
│ │ ▼ Nome                                               ││
│ │   [iPhone 17 Pro Max - SILVER                   ]    ││
│ │                                                      ││
│ │ ▼ Categoria              ▼ Preço Final              ││
│ │   [IPHONE LINHA 17   ]  [7958.30            ]        ││
│ │                                                      ││
│ │ ▼ URL da imagem                                      ││
│ │   [https://images.unsplash.com/...          ]        ││
│ │                                                      ││
│ │                              [🗑️ Remover]           ││
│ ├──────────────────────────────────────────────────────┤│
│ │ ▼ Nome                                               ││
│ │   [iPhone 17 Pro Max - DEEP BLUE               ]     ││
│ │   ... mais produtos ...                              ││
│ │                                                      ││
│ │ (scrollável)                                         ││
│ └──────────────────────────────────────────────────────┘│
│                                                          │
│ ┌──────────────────┐  ┌─────────────────────────────┐   │
│ │ ✅ Confirmar & I…│  │ ↩️ Voltar                    │   │
│ │    Importar 30   │  │                             │   │
│ └──────────────────┘  └─────────────────────────────┘   │
│                                                          │
└─────────────────────────────────────────────────────────┘
```

---

## ⚙️ Processo Automático (O que acontece nos bastidores)

```
1. Frontend:
   ┌─────────────────────────────────┐
   │ 1. User clica "Importar Preços" │
   │ 2. Modal abre                   │
   │ 3. User cola lista              │
   │ 4. Clica "Analisar Lista"       │
   │ 5. parseListaPrecos() executa   │
   │    - Identifica categorias      │
   │    - Extrai produtos            │
   │    - Remove duplicatas          │
   │    - Calcula preços             │
   │ 6. Mostra para revisão          │
   │ 7. User clica "Confirmar"       │
   │ 8. Envia via POST /importar-lote│
   └─────────────────────────────────┘

2. Backend:
   ┌──────────────────────────────────┐
   │ 1. Recebe array de produtos      │
   │ 2. Processa em lotes (5x)        │
   │ 3. Para cada produto:            │
   │    - Valida dados                │
   │    - Busca imagem (se vazia)     │
   │    - Salva no MongoDB            │
   │ 4. Retorna resultado             │
   │    - Sucesso: lista de IDs       │
   │    - Erros: detalhes             │
   └──────────────────────────────────┘

3. Frontend:
   ┌──────────────────────────────┐
   │ 1. Recebe resposta            │
   │ 2. Mostra alert de sucesso    │
   │ 3. Fecha modal                │
   │ 4. Recarrega tabela           │
   │ 5. Produtos aparecem!         │
   └──────────────────────────────┘
```

---

## 🎓 Exemplos de Edição

### Exemplo 1: Corrigir Nome

```
Antes:
[iPhone 17 PRO MAX 256gb - SILVER]

Depois:
[iPhone 17 Pro Max 256GB - Prata]
```

### Exemplo 2: Corrigir Categoria

```
Antes:
[Sem Categoria]

Depois:
[iPhone Premium]
```

### Exemplo 3: Corrigir Preço

```
Antes:
[7958.30]

Depois:
[7500.00]
```

### Exemplo 4: Remover Produto

```
┌─────────────────────────────────┐
│ 📌 Produto #5                   │
│ Nome: [MacBook Air M5...]       │
│ Categoria: [MACBOOK AIR M5]     │
│ Preço: [9450.00]                │
│           🗑️ Remover ← Clique   │
└─────────────────────────────────┘

Resultado: Produto é removido da lista de importação
```

---

## 🔢 Calculadora de Preço (Referência)

```
Fórmula: (Preço Custo × 1,07) + 500

Exemplos:

Custo: R$ 1.000   → (1000 × 1.07) + 500 = R$ 1.570
Custo: R$ 3.000   → (3000 × 1.07) + 500 = R$ 3.710
Custo: R$ 6.990   → (6990 × 1.07) + 500 = R$ 7.958,30
Custo: R$ 10.000  → (10000 × 1.07) + 500 = R$ 11.200
```

---

## ✅ Checklist de Uso

- [ ] Abri a página de Produtos
- [ ] Cliquei em "📊 Importar Preços"
- [ ] Colei a lista completa do fornecedor
- [ ] Cliquei em "Analisar Lista"
- [ ] Revisei os produtos extraídos
- [ ] Editei/removi produtos conforme necessário
- [ ] Cliquei em "Confirmar & Importar"
- [ ] Aguardei o processamento
- [ ] Produtos aparecem na tabela
- [ ] Imagens foram buscadas
- [ ] Preços estão corretos

---

## 🆘 Troubleshooting Visual

### Problema: Nenhum produto encontrado

```
Alert: ❌ Nenhum produto encontrado. 
       Verifique o formato da lista.

Verificar:
✓ Lista tem emojis de produto? (📱 💻 ⌚️)
✓ Preços têm formato correto? (*R$ 1000.00*)
✓ Tem categorias? (———⬇️ ... ⬇️———)

Copie de TESTE_IMPORTADOR.md para testar!
```

### Problema: Preço incorreto

```
Seu preço: R$ 8000
Esperado:  R$ 7958,30

Verificar: (Preço × 1.07) + 500 = valor esperado?

Edite antes de confirmar!
```

### Problema: Modal não abre

```
Solução:
1. Atualizar a página (F5)
2. Verificar console (F12 → Console)
3. Procurar por erros em vermelho
4. Contactar suporte
```

---

## 📞 Botões Úteis

| Botão | Função |
|-------|--------|
| ✖️ | Fecha modal sem salvar |
| ✅ Analisar Lista | Parseia e mostra produtos |
| 🗑️ Remover | Remove produto da lista |
| ✅ Confirmar & Importar | Salva produtos no banco |
| ↩️ Voltar | Volta para entrada de texto |

---

## ⏱️ Tempos Esperados

| Ação | Tempo |
|------|-------|
| Analisar lista (30 produtos) | 1-2 segundos |
| Analisar lista (100 produtos) | 2-5 segundos |
| Confirmar & Importar (30 produtos) | 5-10 segundos |
| Busca de imagens (30 produtos) | Automático |
| Atualizar tabela | < 1 segundo |

---

**Data**: 2026-09-01  
**Versão**: 1.0  
**Pronto para uso**: ✅
