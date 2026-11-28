# 🧪 Exemplo de Teste - Importador de Preços

Cole este texto no campo do Importador de Preços para testar o funcionamento:

---

⌚️🖥️📱 LISTA IPHONE/APPLE WATCH/MACBOOKS & ACESSORIOS LACRADOS 📱💻🎧

📝LISTA TESTE 📝

———⬇️ IPHONE LINHA 17 ⬇️———

📲 17 PRO MAX 256gb
⬜️ SILVER (PRATA) *R$ 6.990.00*
🟦 DEEP BLUE *R$ 6.900.00*
🟧 COSMIC ORANGE *R$ 7.100.00*

📲 17 PRO 256gb
⬜️ SILVER (PRATA) *R$ 6.400.00*
🟦 DEEP BLUE *R$ 6.380.00*

📲 17 AIR 256gb
🟨 LIGHT GOLD *R$ 5.200.00*

📲 17 256gb
⬜️ WHITE (BRANCO) *R$ 4.990.00*
⬛️ BLACK (PRETO) *R$ 4.950.00*

———⬇️ IPHONE 16/15 ⬇️———

📲 16 PLUS 128gb
🟦 AZUL *R$ 4.600.00*

📲 16 PLUS 256gb
⬜️ WHITE *R$ 5.450.00*

📲 iPhone 15 128GB
⬛️ PRETO *R$ 3.550.00*
🟦 AZUL *R$ 3.580.00*

———⬇️ APPLE WATCH ⬇️———

⌚️ ULTRA 3 2024
⬛️ PRETO *R$ 4.500.00*
⬜️ NATURAL *R$ 4.700.00*

⌚️ S11 42mm
⬜️ SILVER *R$ 2.030.00*
⬛️ JET BLACK *R$ 2.030.00*
🟪 ROSA *R$ 2.000.00*

———⬇️ IPAD ⬇️———

🔲 IPAD 11 128gb WIFI
⬜️ SILVER *R$ 2.700.00*
🟦 AZUL *R$ 2.650.00*

🔲 IPAD 11 256gb WIFI
⬜️ SILVER *R$ 3.500.00*
🟪 ROSA *R$ 3.500.00*

———⬇️ MACBOOK AIR M5 ⬇️———

💻 MACBOOK AIR M5 16/512GB 13"
⬜️ SILVER *R$ 8.300.00*
⬛️ MIDNIGHT *R$ 8.100.00*

💻 MACBOOK AIR M5 16/1TB 13"
⬜️ SILVER *R$ 9.000.00*
⬛️ MIDNIGHT *R$ 9.000.00*

———⬇️ MACBOOK PRO M5 ⬇️———

💻 MACBOOK PRO M5 16/512gb 14"
⬛️ SPACE BLACK *R$ 11.650.00*

💻 MACBOOK PRO M5 16/1TB 14"
⬜️ SILVER *R$ 12.000.00*
⬛️ SPACE BLACK *R$ 11.800.00*

———⬇️ AIRPODS ⬇️———

🎧 AIRPODS MAX 2024
⬛️ MIDNIGHT *R$ 2.900.00*
🟠 STARLIGHT *R$ 3.100.00*

🎧 AIRPODS 4 REGULAR *R$ 710.00*

🎧 AIRPODS 4 ANC *R$ 1.070.00*

———⬇️ ACESSORIOS ⬇️———

⌨️ MAGIC KEYBOARD NUMERICO COM TOUCH ID
⬜️ BRANCO *R$ 1.400.00*

✏️ PENCIL PRO *R$ 710.00*

✏️ PENCIL USBCS *R$ 520.00*

---

## ✅ O que esperar:

- **Produtos extraídos**: ~30-35 (alguns duplicados removidos)
- **Categorias identificadas**: 
  - IPHONE LINHA 17
  - IPHONE 16/15
  - APPLE WATCH
  - IPAD
  - MACBOOK AIR M5
  - MACBOOK PRO M5
  - AIRPODS
  - ACESSORIOS

- **Exemplo de preço calculado**:
  - Custo: R$ 6.990,00
  - Cálculo: (6990 × 1,07) + 500
  - **Preço Final: R$ 7.958,30** ✅

---

## 🎯 Passos do Teste:

1. Abra a página **"Produtos"** no dashboard
2. Clique no botão **"📊 Importar Preços"** (verde)
3. Cole o texto acima no campo de entrada
4. Clique em **"Analisar Lista"**
5. Verifique se os produtos foram extraídos corretamente
6. Edite algum produto para testar a funcionalidade de edição
7. Remova alguns produtos usando o botão 🗑️
8. Clique em **"✅ Confirmar & Importar"** (ou cancele para sair)
9. Monitore o progresso e aguarde a conclusão

---

## 🔍 Como Verificar se Funcionou:

✅ Produtos aparecem na tabela com imagens  
✅ Preços estão com a margem aplicada (custo + 7% + R$500)  
✅ Categorias estão preenchidas corretamente  
✅ Status de disponibilidade marcado como "✅ Ativo"  
✅ Editar/deletar produtos ainda funciona normalmente  

---

## 🐛 Possíveis Problemas e Soluções:

| Problema | Solução |
|----------|---------|
| "Nenhum produto encontrado" | Certifique-se que os preços estão no formato `*R$ 1000.00*` |
| Preços incorretos | Verifique se estão no formato brasileiro (ponto separador de milhar, vírgula para centavos) |
| Imagens em branco | Normal no backend, ele busca durante o save. Verifique logs do servidor |
| Categoria "Sem Categoria" | Significa que a categoria não foi identificada. Edite manualmente |

---

**Criado em**: 2026-09-01  
**Versão**: 1.0
