require('dotenv').config();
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
  const maxProducts = limiteArg ? Number(limiteArg.slice('--max-products='.length)) : Infinity;
  const desconhecidos = argumentos.filter(argumento =>
    argumento !== '--apply' && argumento !== '--allow-partial' &&
    !argumento.startsWith('--max-products='));
  if (desconhecidos.length) throw new Error(`Argumentos não reconhecidos: ${desconhecidos.join(', ')}`);
  if (limiteArg && (!Number.isInteger(maxProducts) || maxProducts < 1)) {
    throw new Error('--max-products deve ser um inteiro positivo.');
  }
  if (apply && limiteArg) throw new Error('--max-products só é permitido em simulação.');
  return { dryRun: !apply, maxProducts, allowPartial };
}

async function main(argumentos = process.argv.slice(2)) {
  const opcoes = lerArgumentos(argumentos);
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI não está configurada.');

  let crawler;
  try {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' });
    crawler = await criarColetorPublico({ allowProductFailures: opcoes.allowPartial });
    const repository = criarRepositorioIfonte({ Produto, Execucao: IfonteSyncExecution });
    const resultado = await criarSincronizador({ crawler, repository }).executar(opcoes);
    console.log(JSON.stringify(resultado, null, 2));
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
