import { test, expect } from '@playwright/test';
import { Buffer } from 'node:buffer';

const ID = '012345678901234567890123';
const produtos = ['iPhone 14', 'iPhone 15', 'iPhone 16', 'iPhone 17'].map((nome, i) => ({
  _id: `p${i}`, nome, marca: 'Apple', categoria: 'Lacrado', disponivel: true, precoAPartir: 3000 + i * 1000,
  ifonteAtualizacao: i === 0 ? { status: 'updated', updatedAt: '2026-11-27T13:14:00.000Z' } : { status: 'not_updated' },
  cores: ['Azul', 'Preto', 'Rosa'], capacidades: ['128GB', '256GB', '512GB'],
  specs: { tela: '6,1 polegadas', chip: `A${15 + i}`, camera: i ? '48 MP' : '12 MP', bateria: `${20 + i * 2} horas`, '5g': true },
  variants: [
    { _id: `v${i}a`, cor: 'Azul', capacidade: '128GB', preco: 3000 + i * 1000, estoque: null, sku: `IP${i}A`, imagens: [] },
    { _id: `v${i}b`, cor: 'Preto', capacidade: '256GB', preco: 3500 + i * 1000, estoque: 2, sku: `IP${i}B`, imagens: [] },
    { _id: `v${i}z`, cor: 'Rosa', capacidade: '512GB', preco: 4500 + i * 1000, estoque: 0, sku: `IP${i}Z`, imagens: [] }
  ]
}));
async function preparar(page, { oferta = 1500, falhaTroca = false, logado = false, catalogo = produtos } = {}) {
  const pedidos = [];
  await page.addInitScript(id => {
    sessionStorage.setItem(`troca:${id}`, 'segredo');
    sessionStorage.setItem('troca:ultima', id);
  }, ID);
  if (logado) await page.addInitScript(() => localStorage.setItem('catalogo_admin_token', 'token-cliente'));
  await page.route('**/api/**', async route => {
    const caminho = new URL(route.request().url()).pathname;
    if (caminho === '/api/produtos') return route.fulfill({ json: catalogo });
    if (caminho.startsWith('/api/produtos/')) return route.fulfill({ json: catalogo.find(p => caminho.endsWith(p._id)) });
    if (caminho === '/api/filtros') return route.fulfill({ json: {} });
    if (caminho === '/api/auth/me') return route.fulfill({ json: { user: { nome: 'Cliente', email: 'cliente@example.com', telefone: '11999999999' } } });
    if (caminho === '/api/troca/configuracoes') return route.fulfill({ json: { checklist: [] } });
    if (caminho === '/api/troca/mid') return route.fulfill({ json: [{ _id: ID, modeloAparelho: 'iPhone 14', cor: 'Azul', capacidade: '128GB', status: 'aprovado', valorOferta: 1500 }] });
    if (caminho === '/api/troca') return route.fulfill({ status: 201, json: { sucesso: true, id: ID, protocolo: ID, status: 'pendente', acessoToken: 'segredo' } });
    if (caminho === `/api/troca/${ID}`) return route.fulfill({ status: falhaTroca ? 404 : 200, json: falhaTroca ? { error: 'Solicitação não encontrada' } : {
      _id: ID, modeloAparelho: 'iPhone 14', cor: 'Azul', capacidade: '128GB', descricaoEstado: 'Tela sem riscos',
      status: oferta === null ? 'pendente' : 'aprovado', valorOferta: oferta, fotos: {}
    } });
    if (caminho === '/api/pedidos') {
      pedidos.push({ body: route.request().postDataJSON(), token: route.request().headers()['x-troca-token'] });
      return route.fulfill({ status: 400, json: { error: 'Pedido capturado para teste' } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return pedidos;
}

test('troca recuperada, limite de dois, variantes, histórico, deep link e pedido associado', async ({ page }) => {
  const pedidos = await preparar(page);
  await page.goto('/comparar');
  await expect(page.getByRole('heading', { name: 'Seu aparelho', exact: true })).toBeVisible();
  await expect(page.getByText('Tela sem riscos', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Avançar', exact: true }).click();
  await expect(page).toHaveURL(/passo=loja/);
  await page.getByRole('button', { name: 'Selecionar iPhone 15', exact: true }).click();
  const seletor = page.getByRole('region', { name: 'Seleção de iPhone 15' });
  await expect(seletor.getByRole('button', { name: 'Rosa', exact: true })).toBeDisabled();
  await seletor.getByRole('button', { name: 'Preto', exact: true }).click();
  await expect(seletor.getByRole('button', { name: '256GB', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Selecionar iPhone 16', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Selecionar iPhone 17', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Avançar', exact: true }).click();
  await expect(page).toHaveURL(/passo=comparativo/);
  await expect(page.locator('.comparar-card')).toHaveCount(3);
  const card = page.getByRole('article', { name: 'iPhone 15' });
  await expect(card).toContainText('256GB');
  await expect(card).toContainText('R$ 3.000,00');
  await expect(card.locator('.comparar-diferenca')).not.toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('comparativo.png'), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(card).toContainText('256GB');
  await page.getByRole('button', { name: 'Voltar', exact: true }).click();
  await expect(page).toHaveURL(/passo=loja/);
  await page.goBack();
  await expect(page).toHaveURL(/passo=comparativo/);
  await card.getByRole('button', { name: 'Quero este com a troca', exact: true }).click();
  await expect(page).toHaveURL(/\/carrinho/);
  await page.getByPlaceholder('Seu nome completo').fill('Cliente');
  await page.getByPlaceholder('Telefone com DDD').fill('11999999999');
  page.on('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: /Enviar via WhatsApp/ }).click();
  await expect.poll(() => pedidos.length).toBe(1);
  expect(pedidos[0].body.tradeInId).toBe(ID);
  expect(pedidos[0].body.itens[0].variantId).toBe('v1b');
  expect(pedidos[0].token).toBe('segredo');
});

test('comparativo de compra compara dois modelos da loja sem troca', async ({ page }) => {
  await preparar(page);
  await page.goto('/comparar?modo=compra');
  await expect(page.getByRole('heading', { name: 'Escolha até 2 aparelhos da loja', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Seu aparelho', exact: true })).toHaveCount(0);
  await expect(page.getByText('Troca cadastrada')).toHaveCount(0);
  await page.getByRole('button', { name: 'Selecionar iPhone 15', exact: true }).click();
  await page.getByRole('button', { name: 'Selecionar iPhone 16', exact: true }).click();
  await page.getByRole('button', { name: 'Avançar', exact: true }).click();
  await expect(page).toHaveURL(/modo=compra/);
  await expect(page).toHaveURL(/passo=comparativo/);
  await expect(page.locator('.comparar-card')).toHaveCount(2);
  const card = page.getByRole('article', { name: 'iPhone 15' });
  await expect(card).toContainText('R$ 4.000,00');
  await expect(card).toContainText('48 MP');
  await expect(card.locator('.comparar-diferenca')).not.toHaveCount(0);
  await expect(page.getByText('Valor da troca')).toHaveCount(0);
  await expect(page.getByText('Valor final com a troca')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Adicionar ao carrinho', exact: true })).toHaveCount(2);
  await card.getByRole('button', { name: 'Adicionar ao carrinho', exact: true }).click();
  await expect(page).toHaveURL(/\/carrinho/);
  await expect(page.getByRole('dialog', { name: 'Seu carrinho' })).toContainText('iPhone 15');
  await expect(page.getByRole('dialog', { name: 'Seu carrinho' })).not.toContainText('Troca associada');
});

test('sem oferta mostra avaliação; troca inacessível bloqueia uso do crédito', async ({ page }) => {
  await preparar(page, { oferta: null });
  await page.goto(`/comparar?passo=comparativo&tradeInId=${ID}&item=p1:v1a`);
  await expect(page.getByRole('article', { name: 'iPhone 15' })).toContainText('Em avaliação');
  await expect(page.getByRole('article', { name: 'iPhone 15' })).toContainText('R$ 4.000,00');
  await page.unroute('**/api/**');
  await preparar(page, { falhaTroca: true });
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Solicitação não encontrada');
  await expect(page.getByRole('button', { name: 'Quero este com a troca' })).toHaveCount(0);
});

test('seleção na hora permite comparar e retorna ao cadastro sem perder variantes', async ({ page }) => {
  await preparar(page, { oferta: null });
  await page.goto('/comparar?passo=comparativo&meu=p0&variante=v0a&estado=Sem%20riscos&item=p2:v2b');
  await expect(page.getByRole('article', { name: 'iPhone 16' })).toBeVisible();
  await page.getByRole('button', { name: 'Quero este com a troca' }).click();
  await expect(page).toHaveURL(/\/troca\?/);
  await expect(page.locator('#modeloAparelho')).toHaveValue('iPhone 14');
  await expect(page.locator('#capacidade')).toHaveValue('128GB');
  await expect(page.locator('#cor')).toHaveValue('Azul');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  const arquivo = { name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') };
  for (const campo of ['frontal', 'traseira', 'superior', 'inferior', 'lateralEsq', 'lateralDir']) await page.locator(`#foto-${campo}`).setInputFiles(arquivo);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.locator('#descricaoEstado')).toHaveValue('Sem riscos');
  await page.locator('#imei').fill('490154203237518');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.locator('#nome').fill('Cliente teste');
  await page.locator('#email').fill('cliente@example.com');
  await page.locator('#telefone').fill('11999999999');
  await page.getByRole('button', { name: 'Enviar para avaliação' }).click();
  await page.getByRole('link', { name: 'Continuar minha comparação' }).click();
  await expect(page).toHaveURL(/passo=comparativo/);
  const card = page.getByRole('article', { name: 'iPhone 16' });
  await expect(card).toContainText('256GB');
  await expect(card).toContainText('Em avaliação');
  await card.getByRole('button', { name: 'Quero este com a troca' }).click();
  await expect(page).toHaveURL(/\/carrinho/);
  await expect(page.getByRole('dialog', { name: 'Seu carrinho' })).toContainText('Troca associada: iPhone 14');
});

test('deep link incompleto volta ao primeiro passo e catálogo oferece comparação', async ({ page }) => {
  await preparar(page);
  await page.goto('/comparar?passo=comparativo&meu=inexistente&item=p2:inexistente');
  await expect(page.getByRole('heading', { name: 'Seu aparelho', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Avançar', exact: true })).toBeDisabled();
  await page.goto('/');
  await page.getByRole('link', { name: 'Comparar aparelhos', exact: true }).first().click();
  await expect(page).toHaveURL(/\/comparar/);
});

test('perfil de cliente sem ID no contato recupera suas trocas pelo token', async ({ page }) => {
  await preparar(page, { logado: true });
  await page.goto('/comparar');
  await expect(page.getByLabel('Troca cadastrada')).toBeVisible();
  await expect(page.getByLabel('Troca cadastrada')).toHaveValue(ID);
  await page.getByLabel('Troca cadastrada').selectOption('');
  await expect(page.getByLabel('Modelo do seu aparelho')).toBeVisible();
  await page.getByLabel('Modelo do seu aparelho').selectOption('p0');
  await page.getByLabel('Estado descrito').fill('Sem riscos');
  await page.getByRole('button', { name: 'Avançar', exact: true }).click();
  await page.getByRole('button', { name: 'Selecionar iPhone 16', exact: true }).click();
  await page.getByRole('button', { name: 'Avançar', exact: true }).click();
  await expect(page.getByRole('article', { name: 'iPhone 14' })).toContainText('Sem riscos');
});

test('detalhe de produto compartilha seletor e leva a variante escolhida à comparação', async ({ page }) => {
  await preparar(page);
  await page.goto('/produto/p1');
  const seletor = page.getByRole('region', { name: 'Seleção de iPhone 15' });
  await seletor.getByRole('button', { name: 'Preto', exact: true }).click();
  await expect(page.locator('.variant-price')).toContainText('R$ 4.500,00');
  await page.getByRole('link', { name: 'Comparar este aparelho', exact: true }).click();
  await page.getByRole('button', { name: 'Avançar', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Seleção de iPhone 15' }).getByRole('button', { name: '256GB', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('CTA para falar com especialista abre o telefone da loja', async ({ page }) => {
  await preparar(page);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Ligar para especialista' })).toHaveAttribute('href', 'tel:+551938983284');
  await expect(page.getByRole('button', { name: 'Ver carrinho' })).toHaveCount(0);
});

test('catálogo oferece recuperação quando a busca não encontra aparelhos', async ({ page }) => {
  await preparar(page, { catalogo: [] });
  await page.goto('/?busca=modelo-inexistente');
  await expect(page.getByRole('status')).toContainText('Nenhum aparelho encontrado');
  await page.getByRole('button', { name: 'Limpar busca e filtros' }).click();
  await expect(page).toHaveURL('/');
});

test('catálogo exibe um produto por vez com largura responsiva e mantém todos na grade', async ({ page }) => {
  const catalogoComImagem = produtos.map((produto, indice) => (
    indice === 0 ? { ...produto, imagem: '/LogoEscrthinny.jpg' } : produto
  ));
  await preparar(page, { catalogo: catalogoComImagem });
  await page.goto('/');

  const destaques = page.getByRole('region', { name: 'Atualizados recentemente' });
  const trilha = destaques.getByRole('group', { name: 'Produtos atualizados recentemente' });
  await expect(destaques).toBeVisible();
  const faixa = destaques.locator('.catalog-marquee-track');
  await expect(faixa.locator('.catalog-feature-slide')).toHaveCount(5);
  await expect(faixa.locator('.catalog-feature-slide[aria-hidden="true"]')).toHaveCount(1);
  await expect(destaques).toContainText('Atualizado em');
  await expect(page.locator('.catalog-page .grid .card')).toHaveCount(4);
  await expect(page.locator('.pt-header .pt-wordmark--escuro')).toHaveCSS('border-radius', '999px');
  await expect(page.locator('.catalog-page footer .pt-wordmark--escuro')).toHaveCSS('border-radius', '999px');

  const larguraBanner = await destaques.evaluate(elemento => elemento.getBoundingClientRect().width);
  const dimensoesViewport = await page.evaluate(() => ({ largura: window.innerWidth }));
  if (dimensoesViewport.largura > 820) {
    expect(larguraBanner).toBeLessThanOrEqual(dimensoesViewport.largura * 0.61);
    expect(larguraBanner).toBeGreaterThanOrEqual(dimensoesViewport.largura * 0.5);
  } else {
    expect(larguraBanner).toBeGreaterThanOrEqual(dimensoesViewport.largura * 0.9);
    expect(larguraBanner).toBeLessThanOrEqual(dimensoesViewport.largura);
  }
  await expect(trilha).not.toContainText('Pausar movimento');

  const imagem = destaques.locator('.catalog-feature-product-image').first();
  await expect(imagem).toBeVisible();
  const dimensoesImagem = await imagem.evaluate(elemento => {
    const quadro = elemento.parentElement.getBoundingClientRect();
    const imagemRect = elemento.getBoundingClientRect();
    return {
      objectFit: getComputedStyle(elemento).objectFit,
      alturaIgualAoQuadro: Math.abs(quadro.height - imagemRect.height) < 1,
      larguraIgualAoQuadro: Math.abs(quadro.width - imagemRect.width) < 1
    };
  });
  expect(dimensoesImagem).toEqual({
    objectFit: 'cover',
    alturaIgualAoQuadro: true,
    larguraIgualAoQuadro: true
  });
  const nomesVisiveis = () => faixa.evaluate(elemento => {
    const quadro = elemento.parentElement.getBoundingClientRect();
    return [...elemento.children].filter(slide => {
      const retangulo = slide.getBoundingClientRect();
      const larguraVisivel = Math.max(0, Math.min(retangulo.right, quadro.right) - Math.max(retangulo.left, quadro.left));
      return larguraVisivel > quadro.width / 2;
    }).map(slide => slide.querySelector('h2').textContent);
  });
  await expect.poll(nomesVisiveis).toEqual(['iPhone 14']);
  await expect.poll(nomesVisiveis, { timeout: 6000 }).toEqual(['iPhone 15']);
  await faixa.getByRole('link', { name: 'Ver produto' }).first().focus();
  await expect.poll(nomesVisiveis, { timeout: 6000 }).toEqual(['iPhone 16']);
  await expect.poll(nomesVisiveis, { timeout: 6000 }).toEqual(['iPhone 17']);
  await expect.poll(nomesVisiveis, { timeout: 6000 }).toEqual(['iPhone 14']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.evaluate(async () => {
    const passo = Math.max(1, Math.round(window.innerHeight * 0.75));
    for (let posicao = 0; posicao < document.documentElement.scrollHeight; posicao += passo) {
      window.scrollTo(0, posicao);
      await new Promise(resolve => window.setTimeout(resolve, 40));
    }
    window.scrollTo(0, 0);
  });
  await expect(page.locator('.catalog-page .grid .card').first()).toHaveClass(/is-revealed/);
  await page.screenshot({
    path: test.info().outputPath(`catalog-${test.info().project.name}.png`),
    fullPage: true
  });
});

test('catálogo mantém skeleton enquanto os produtos carregam', async ({ page }) => {
  await preparar(page);
  await page.route('**/api/produtos', async route => {
    await new Promise(resolve => setTimeout(resolve, 2500));
    await route.fulfill({ json: produtos });
  });
  await page.goto('/');

  const skeletons = page.locator('.catalog-page .catalog-skeleton');
  await expect(page.getByRole('status')).toContainText('Carregando modelos...');
  await expect(skeletons).toHaveCount(6);
  await expect(skeletons.first()).toHaveAttribute('aria-hidden', 'true');
  await expect(skeletons).toHaveCount(0);
  await expect(page.locator('.catalog-page .grid .card')).toHaveCount(4);
});

test('catálogo mostra erro recuperável sem manter skeleton', async ({ page }) => {
  await preparar(page);
  await page.route('**/api/produtos', route => route.fulfill({
    status: 503,
    json: { error: 'Catálogo temporariamente indisponível.' }
  }));
  await page.goto('/');

  await expect(page.getByRole('alert')).toHaveText('Catálogo temporariamente indisponível.');
  await expect(page.locator('.catalog-page .catalog-skeleton')).toHaveCount(0);
  await expect(page.locator('.catalog-page .grid .card')).toHaveCount(0);
  await expect(page.locator('.catalog-highlights')).toHaveCount(0);
});

test('catálogo preserva o status de atualização parcial do produto', async ({ page }) => {
  const produtoParcial = {
    ...produtos[0],
    ifonteAtualizacao: { status: 'partial' }
  };
  await preparar(page, { catalogo: [produtoParcial] });
  await page.goto('/');

  const card = page.locator('.catalog-page .grid .card').first();
  await card.scrollIntoViewIfNeeded();
  await expect(card).toContainText('Atualização parcial');
  await expect(page.locator('.catalog-highlights')).toHaveCount(0);
});

test('parallax acompanha o scroll sem ultrapassar o deslocamento definido', async ({ page }) => {
  await preparar(page);
  await page.goto('/');

  const vantagens = page.locator('#vantagens');
  await vantagens.scrollIntoViewIfNeeded();
  const deslocamentoInicial = await vantagens.evaluate(elemento => elemento.style.getPropertyValue('--parallax-offset'));
  await page.evaluate(() => window.scrollBy(0, 100));
  await page.waitForTimeout(100);
  const deslocamentoFinal = await vantagens.evaluate(elemento => elemento.style.getPropertyValue('--parallax-offset'));

  expect(deslocamentoFinal).not.toBe(deslocamentoInicial);
  expect(Math.abs(Number.parseFloat(deslocamentoFinal))).toBeLessThanOrEqual(28);
});

test('catálogo mantém a troca automática de produtos com movimento reduzido configurado', async ({ page }) => {
  await preparar(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');

  const destaques = page.getByRole('region', { name: 'Atualizados recentemente' });
  const faixa = destaques.locator('.catalog-marquee-track');
  await expect(destaques).toBeVisible();
  await expect.poll(() => faixa.evaluate(elemento => getComputedStyle(elemento).transitionDuration)).toBe('0.75s');
  await expect.poll(
    () => faixa.evaluate(elemento => [...elemento.children].find(slide => {
      const quadro = elemento.parentElement.getBoundingClientRect();
      const retangulo = slide.getBoundingClientRect();
      return Math.min(retangulo.right, quadro.right) - Math.max(retangulo.left, quadro.left) > quadro.width / 2;
    })?.querySelector('h2')?.textContent),
    { timeout: 6000 }
  ).toBe('iPhone 15');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({
    path: test.info().outputPath(`catalog-reduced-${test.info().project.name}.png`),
    fullPage: true
  });
});

test('catálogo seleciona dois cards e abre o comparativo de compra', async ({ page }) => {
  await preparar(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Comparar iPhone 15', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Aparelhos selecionados para comparar' })).toContainText('iPhone 15');
  await expect(page.getByRole('button', { name: 'Comparar agora', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Comparar iPhone 16', exact: true }).click();
  // O 3º é impedido com aviso, sem trocar a seleção atual.
  await page.getByRole('button', { name: 'Comparar iPhone 17', exact: true }).click();
  await expect(page.getByText('Você já selecionou 2 aparelhos. Remova um para trocar.')).toBeVisible();
  await page.getByRole('link', { name: /Comparar agora/ }).click();
  await expect(page).toHaveURL(/modo=compra/);
  await expect(page).toHaveURL(/passo=comparativo/);
  await expect(page).toHaveURL(/item=p1%3Av1a/);
  await expect(page).toHaveURL(/item=p2%3Av2a/);
  await expect(page.locator('.comparar-card')).toHaveCount(2);
  await expect(page.getByRole('article', { name: 'iPhone 15' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'iPhone 16' })).toBeVisible();
});
