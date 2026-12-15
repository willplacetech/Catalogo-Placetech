// reaplicar_margens_regras.js — reaplica as regras fixas de margem
// (utils/margemRegras.js, bilhetes confirmados em 15/12/2026) nos produtos
// JÁ cadastrados: margem = regra da categoria/faixa, preço = custo + margem.
// Só mexe em quem tem regra e custo válido; Xiaomi/Garmin/Mac mini/acessórios
// e quem está fora das faixas ficam intactos. Não publica nem despublica nada.
// Uso: node reaplicar_margens_regras.js            (dry-run: relatório, não grava)
//      node reaplicar_margens_regras.js --apply    (backup JSON + grava)
// Rodar dentro da pasta Back, com o .env do projeto (MONGODB_URI).
const fs = require('fs');
const path = require('path');
const { margemPorRegra } = require('./utils/margemRegras');

const dinheiro = valor => Number(Number(valor).toFixed(2));

// Planeja as mudanças sem tocar no banco (testável).
function planejar(produtos) {
  const mudancas = [];
  const resumo = {
    produtos: produtos.length,
    variantesCobertas: 0,
    variantesMudam: 0,
    sobem: 0,
    descem: 0,
    semCusto: 0,
    deltaTotal: 0
  };

  for (const produto of produtos) {
    const variants = Array.isArray(produto.variants) ? produto.variants : [];
    if (variants.length) {
      const novasVariants = variants.map(variante => ({ ...variante }));
      let mudou = false;
      variants.forEach((variante, indice) => {
        const custo = Number(variante.precoCusto);
        const regra = margemPorRegra({
          nome: variante.nomeLegado || produto.nome,
          categoria: produto.categoria,
          custo
        });
        if (regra === null) {
          if (Number.isFinite(custo) && custo > 0) return;
          // Sem custo não dá para saber se teria regra: só conta se o nome
          // é de categoria com regra em alguma faixa (custo fictício alto).
          if (margemPorRegra({ nome: variante.nomeLegado || produto.nome, categoria: produto.categoria, custo: 99999 }) !== null) {
            resumo.semCusto += 1;
          }
          return;
        }
        resumo.variantesCobertas += 1;
        const precoNovo = dinheiro(custo + regra);
        const precoAtual = Number(variante.preco);
        if (Number(variante.margem) === regra && Math.abs(precoAtual - precoNovo) < 0.005) return;
        novasVariants[indice] = { ...variante, margem: regra, preco: precoNovo };
        mudou = true;
        resumo.variantesMudam += 1;
        const delta = dinheiro(precoNovo - (Number.isFinite(precoAtual) ? precoAtual : custo));
        resumo.deltaTotal = dinheiro(resumo.deltaTotal + delta);
        if (delta > 0) resumo.sobem += 1;
        else if (delta < 0) resumo.descem += 1;
        mudancas.push({
          produtoId: produto._id,
          nome: produto.nome,
          variante: [variante.cor, variante.capacidade].filter(Boolean).join(' / '),
          custo,
          margemAtual: Number.isFinite(Number(variante.margem)) ? Number(variante.margem) : null,
          margemNova: regra,
          precoAtual: Number.isFinite(precoAtual) ? precoAtual : null,
          precoNovo,
          delta
        });
      });
      if (mudou) {
        const precos = novasVariants.map(v => Number(v.preco)).filter(p => Number.isFinite(p) && p > 0);
        mudancas.atualizacoes = mudancas.atualizacoes || [];
        mudancas.atualizacoes.push({
          produtoId: produto._id,
          campos: {
            variants: novasVariants,
            ...(precos.length ? { precoPersonalizado: Math.min(...precos) } : {})
          }
        });
      }
    } else {
      const custo = Number(produto.preco);
      const regra = margemPorRegra({ nome: produto.nome, categoria: produto.categoria, custo });
      if (regra === null) continue;
      resumo.variantesCobertas += 1;
      const precoNovo = dinheiro(custo + regra);
      const precoAtual = Number(produto.precoPersonalizado);
      if (Number(produto.margem) === regra && Math.abs(precoAtual - precoNovo) < 0.005) continue;
      resumo.variantesMudam += 1;
      const delta = dinheiro(precoNovo - (Number.isFinite(precoAtual) ? precoAtual : custo));
      resumo.deltaTotal = dinheiro(resumo.deltaTotal + delta);
      if (delta > 0) resumo.sobem += 1;
      else if (delta < 0) resumo.descem += 1;
      mudancas.push({
        produtoId: produto._id,
        nome: produto.nome,
        variante: '',
        custo,
        margemAtual: Number.isFinite(Number(produto.margem)) ? Number(produto.margem) : null,
        margemNova: regra,
        precoAtual: Number.isFinite(precoAtual) ? precoAtual : null,
        precoNovo,
        delta
      });
      mudancas.atualizacoes = mudancas.atualizacoes || [];
      mudancas.atualizacoes.push({
        produtoId: produto._id,
        campos: { margem: regra, precoPersonalizado: precoNovo }
      });
    }
  }
  return { mudancas, atualizacoes: mudancas.atualizacoes || [], resumo };
}

async function main() {
  require('dotenv').config();
  const mongoose = require('mongoose');
  const Produto = require('./models/Produto');
  const aplicar = process.argv.includes('--apply');
  if (!process.env.MONGODB_URI) {
    console.error('MONGODB_URI não encontrado no .env');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' });
  console.log('Conectado ao MongoDB');
  console.log(aplicar ? 'MODO: --apply (vai gravar)' : 'MODO: dry-run (nada será gravado — use --apply para gravar)');

  const produtos = await Produto.find({}).lean();
  const { mudancas, atualizacoes, resumo } = planejar(produtos);

  console.log(`Resumo: ${resumo.produtos} produto(s), ${resumo.variantesCobertas} variante(s) com regra, ` +
    `${resumo.variantesMudam} mudaria(m) (${resumo.sobem} sobe(m), ${resumo.descem} desce(m)), ` +
    `${resumo.semCusto} sem custo (pulada(s)), delta total de preço R$ ${resumo.deltaTotal.toFixed(2)}.`);

  const maiores = [...mudancas].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)).slice(0, 20);
  if (maiores.length) {
    console.log('Maiores mudanças (nome | variante | custo | margem atual -> nova | preço atual -> novo):');
    for (const m of maiores) {
      console.log(`- ${m.nome} | ${m.variante || '-'} | custo ${m.custo.toFixed(2)} | ` +
        `${m.margemAtual ?? 'sem'} -> ${m.margemNova} | ${m.precoAtual?.toFixed(2) ?? 'sem'} -> ${m.precoNovo.toFixed(2)}`);
    }
  }

  if (!aplicar) {
    console.log('Dry-run: nada gravado. Confira e rode com --apply para aplicar.');
    await mongoose.disconnect();
    return;
  }
  if (!atualizacoes.length) {
    console.log('Nada para gravar: tudo já está nas regras.');
    await mongoose.disconnect();
    return;
  }

  const ids = new Set(atualizacoes.map(a => String(a.produtoId)));
  const backup = produtos
    .filter(p => ids.has(String(p._id)))
    .map(p => ({
      _id: p._id, nome: p.nome, preco: p.preco, precoPersonalizado: p.precoPersonalizado,
      margem: p.margem,
      variants: (p.variants || []).map(v => ({
        _id: v._id, cor: v.cor, capacidade: v.capacidade,
        preco: v.preco, precoCusto: v.precoCusto, margem: v.margem
      }))
    }));
  const arquivoBackup = path.join(__dirname,
    `backup-margens-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(arquivoBackup, JSON.stringify(backup, null, 2));
  console.log(`Backup salvo em ${arquivoBackup} (${backup.length} produto(s)).`);

  const resultado = await Produto.bulkWrite(atualizacoes.map(a => ({
    updateOne: { filter: { _id: a.produtoId }, update: { $set: a.campos } }
  })));
  console.log(`Aplicado: ${resultado.modifiedCount} produto(s) atualizado(s), ` +
    `${resumo.variantesMudam} variante(s) com margem/preço novos.`);
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(erro => {
    console.error('Erro:', erro.message);
    process.exit(1);
  });
}

module.exports = { planejar };
