require('dotenv').config();
const fs = require('node:fs/promises');
const mongoose = require('mongoose');
const Produto = require('../models/Produto');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
const { criarColetorPublico } = require('../services/ifontePublicCrawler');
const { criarSincronizador } = require('../services/ifonteSync');
const { criarRepositorioIfonte } = require('../services/ifonteRepository');

function lerArgumentos(argumentos) {
  const apply = argumentos.includes('--apply');
  const allowPartial = argumentos.includes('--allow-partial');
  const limiteArg = argumentos.find(argumento => argumento.startsWith('--max-products='));
  const comparativoArg = argumentos.find(argumento => argumento.startsWith('--comparison='));
  const maxProducts = limiteArg ? Number(limiteArg.slice('--max-products='.length)) : Infinity;
  const comparisonPath = comparativoArg ? comparativoArg.slice('--comparison='.length).trim() : null;
  const desconhecidos = argumentos.filter(argumento =>
    argumento !== '--apply' && argumento !== '--allow-partial' &&
    !argumento.startsWith('--max-products=') && !argumento.startsWith('--comparison='));
  if (desconhecidos.length) throw new Error(`Argumentos não reconhecidos: ${desconhecidos.join(', ')}`);
  if (limiteArg && (!Number.isInteger(maxProducts) || maxProducts < 1)) {
    throw new Error('--max-products deve ser um inteiro positivo.');
  }
  if (apply && limiteArg) throw new Error('--max-products só é permitido em simulação.');
  if (comparativoArg && (!comparisonPath || apply || limiteArg)) {
    throw new Error('--comparison exige um caminho e só é permitido em simulação sem limite de produtos.');
  }
  return { dryRun: !apply, maxProducts, allowPartial, comparisonPath };
}

async function main(argumentos = process.argv.slice(2)) {
  throw new Error('Sincronização iFonte desativada porque o site de origem foi removido.');
  const opcoes = lerArgumentos(argumentos);
  const { comparisonPath, ...opcoesSync } = opcoes;
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI não está configurada.');

  let crawler;
  try {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' });
    crawler = await criarColetorPublico({ allowProductFailures: opcoes.allowPartial });
    const repository = criarRepositorioIfonte({ Produto, Execucao: IfonteSyncExecution });
    const resultado = await criarSincronizador({ crawler, repository }).executar(opcoesSync);
    if (comparisonPath) {
      const caminhoComparativo = require('node:path').resolve(comparisonPath);
      await fs.writeFile(caminhoComparativo, `${JSON.stringify({
        generatedAt: new Date().toISOString(),
        mode: resultado.mode,
        status: resultado.status,
        brands: resultado.brands,
        failures: resultado.falhas,
        avisosImagem: resultado.avisosImagem || [],
        candidates: resultado.comparativo || []
      }, null, 2)}\n`, 'utf8');
      console.log(JSON.stringify({
        mode: resultado.mode,
        status: resultado.status,
        comparisonPath: caminhoComparativo,
        candidates: resultado.comparativo?.length || 0,
        avisosImagem: resultado.avisosImagem?.length || 0,
        brands: resultado.brands.map(({ brand, status, publicProducts, updated, drafts, ambiguous, notFound }) => ({
          brand, status, publicProducts, updated, drafts, ambiguous, notFound
        })),
        failures: resultado.falhas
      }, null, 2));
    } else {
      console.log(JSON.stringify(resultado, null, 2));
    }
    if (!['dry_run', 'completed'].includes(resultado.status) &&
        !(opcoes.allowPartial && resultado.status === 'partial')) {
      process.exitCode = 1;
    }
    return resultado;
  } finally {
    if (crawler) await crawler.fechar();
    if (mongoose.connection.readyState) await mongoose.connection.close();
  }
}

if (require.main === module) {
  main().catch(erro => {
    console.error(`Falha na sincronização iFonte: ${erro.message}`);
    process.exitCode = 1;
  });
}

module.exports = { lerArgumentos, main };
