# Placetech — DESIGN.md

> Design system para e-commerce de smartphones premium (iPhones/Xiaomi).
> Tema claro confortável, acento laranja único, estética premium e minimalista.
> Usar em todo componente novo. Se um elemento não couber aqui, pergunte antes de inventar.

## 1. Visual Theme & Atmosphere
- **Mood:** premium, claro e confiável. Usar brancos quentes e fundos levemente bege para reduzir o brilho visual.
- **Densidade:** espaçosa. Conteúdo com respiro; nunca apertado.
- **Filosofia:** laranja é reservado a CTA, preço e estado ativo. Nunca decorativo.
- **Padrão recorrente:** eyebrow em MAIÚSCULO com espaçamento de letras, precedido por um traço curto laranja (ex: "— CATÁLOGO 2026").

## 2. Color Palette & Roles
| Token | Hex | Papel |
|---|---|---|
| `--bg-base` | `#F6F5F0` | fundo da página |
| `--bg-surface` | `#FFFEFA` | cards, inputs, pills inativas |
| `--bg-surface-2` | `#EFEEE8` | hover de card, dropdowns |
| `--border` | `rgba(41,37,36,0.12)` | bordas sutis |
| `--brand` | `#F59E0B` | CTA primário, preço, estado ativo, links de ênfase |
| `--brand-hover` | `#FBBF24` | hover de botão primário |
| `--brand-pressed` | `#D97706` | pressed |
| `--brand-text` | `#92400E` | texto de destaque sobre superfícies claras, com contraste legível |
| `--brand-glow` | `rgba(245,158,11,0.18)` | sombra sutil ao redor de CTAs |
| `--text-primary` | `#242321` | títulos, texto principal |
| `--text-secondary` | `#57534E` | corpo, legendas |
| `--text-muted` | `#78716C` | placeholders, dados secundários |
| `--text-on-brand` | `#1F1A10` | texto sobre ações e estados ativos da marca |
| `--success` | `#16A34A` | "Disponível em estoque" (usar pouco) |

Texto sobre `--brand`: usar `--text-on-brand`, nunca branco.
Em texto sobre superfícies claras, usar `--brand-text` em vez de `--brand` ou `--brand-pressed`.

## 3. Typography
- Família: `Inter, system-ui, -apple-system, sans-serif`. (Se o projeto usa outra, mantenha uma sans-serif moderna.)
- **Hierarquia:**
  - Display (hero): 48–64px, weight 700–800, line-height 1.05, `--text-primary`
  - H1: 32–40px, weight 700, line-height 1.15
  - H2 (seção): 24–28px, weight 700
  - H3 (card/produto): 16–18px, weight 600
  - Body: 15–16px, line-height 1.6, `--text-secondary`
  - Eyebrow: 11–12px, uppercase, letter-spacing 0.15em, `--text-secondary`, com traço `--brand` à esquerda
  - Preço: 22–28px, weight 700, `--brand-text`
  - Badge/categoria: 10–11px, uppercase, letter-spacing 0.12em

## 4. Component Stylings
**Botão primário** — pill (`border-radius: 999px`), fundo `--brand`, texto `--text-on-brand`, weight 600, padding 12px 24px, sombra sutil `var(--brand-glow)`. Hover: `--brand-hover`.
**Botão secundário** — pill, fundo `--bg-surface`, borda `--border`, texto `--text-primary`. Hover: `--bg-surface-2`.
**Card de produto** — `border-radius: 16–20px`, fundo `--bg-surface`, borda `--border`, padding 20px. Hover: borda `rgba(245,165,36,0.4)` + elevação sutil. Badge de categoria no topo: uppercase, texto `--brand-text`, fundo `--brand-glow`, pill.
**Pill de filtro** — inativa: `--bg-surface` + borda + `--text-secondary`. Ativa: fundo `--brand` + texto `--text-on-brand`.
**Input** — `border-radius: 12px`, fundo `--bg-surface`, borda `--border`, placeholder `--text-muted`. Focus: borda `--brand` + `box-shadow: 0 0 0 3px rgba(245,165,36,0.2)`.
**Nav** — fixa no topo, fundo `--bg-surface` com blur, links `--text-secondary` (hover `--text-primary`), CTA "Meu carrinho" como botão primário pill.

## 5. UX Principles
- Manter uma ação principal clara por área; ações secundárias não competem visualmente.
- Agrupar controles relacionados, mostrar estado atual e permitir recuperação simples de buscas sem resultado.
- Dar feedback imediato para carregamento, seleção, envio e erro; nunca indicar sucesso antes da confirmação.
- Manter padrões familiares de navegação, nomes e controles, com alvos de toque de pelo menos 44×44px.
- Usar hierarquia e destaque com parcimônia; não criar urgência, escassez, avaliações ou números de vendas sem dados reais.
- Aplicar as leis de UX como heurísticas relevantes ao contexto, sem adicionar elementos artificiais para marcar uma lista.

## 6. Layout Principles
- Container: `max-width: 1240px`, padding lateral 24px, centralizado.
- Escala de espaçamento: 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64 / 96px. Sem valores fora da escala.
- Grid de catálogo: 3 colunas (desktop) → 2 (tablet) → 1 (mobile). Gap 24px.
- Seções: margem vertical mínima de 64px entre blocos.
- Hero: conteúdo alinhado à esquerda, título grande, CTA primário + secundário lado a lado.

## 7. Depth & Elevation
- Sombras suaves e escuras, nunca duras. 3 níveis:
  - `e1` (cards): `0 1px 0 rgba(255,255,255,0.9) inset, 0 10px 30px rgba(41,37,36,0.07)`
  - `e2` (dropdowns/modais): `0 18px 50px rgba(41,37,36,0.1)` + borda `--border`
  - `glow` (CTA ativo): `0 0 24px var(--brand-glow)`
- Superfícies empilhadas: cada nível sobe de `--bg-surface` para `--bg-surface-2`.

## 8. Do's and Don'ts
**Do:** usar laranja apenas em CTA/preço/ativo; eyebrow uppercase com traço laranja; cantos arredondados em elementos interativos; superfícies claras quentes e contraste legível.
**Don't:** usar roxo/índigo/azul como acento; fundo laranja em área grande; texto com contraste abaixo de `--text-muted`; cantos vivos (90°) em botões/cards; mais de uma cor de destaque além do laranja; fundo branco puro em grandes áreas.

## 9. Responsive Behavior
- Breakpoints: 640 / 768 / 1024 / 1280px.
- Touch target: mínimo 44×44px em botões e links tocáveis.
- Nav: colapsa para hambúrguer abaixo de 768px.
- Grid: 3→2→1 colunas. Comparativos lado a lado empilham no mobile.
- Tipografia: display reduz para 36–40px no mobile.

## 10. Agent Prompt Guide (cola nos prompts do Codex)
> "Siga o DESIGN.md: fundo `#F6F5F0`, superfícies `#FFFEFA` e `#EFEEE8`, acento laranja `#F59E0B` reservado a CTA/preço/ativo, texto escuro de alto contraste, botões pill, cards 16px radius com borda sutil, eyebrow uppercase com traço laranja, Inter, container 1240px. Não use roxo/azul nem grandes áreas de branco puro."