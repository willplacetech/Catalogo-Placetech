/**
 * Coleta 3 imagens NOVAS por produto (busca + ranking por IA) e envia ao Drive.
 *
 * Fluxo por produto:
 *   1. busca candidatas no Bing (utils/imagemSearch)
 *   2. IA (Groq) pontua 0-100 pela aderencia ao nome do produto
 *   3. baixa as melhores acima do corte e envia como 01, 02, 03
 *
 * Uso:
 *   node scripts/coletar-imagens-oficiais.js --limite 5            -> simulacao
 *   node scripts/coletar-imagens-oficiais.js --limite 5 --apply    -> envia de verdade
 *   node scripts/coletar-imagens-oficiais.js --apply               -> todos os produtos
 *   ... --refazer        -> apaga as 01-03 antigas e poe novas
 *   ... --min-pontos 60  -> corte de aderencia da IA (padrao 55)
 *   ... --concorrencia 2 -> produtos em paralelo (padrao 2, cuidado com limite do Groq)
 *
 * Saida: logs/coleta-imagens.csv
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const fs = require('fs');
const dns = require('dns');
const { Readable } = require('stream');
const mongoose = require('mongoose');
const axios = require('axios');
const { google } = require('googleapis');
const Produto = require('../models/Produto');
const { buscarCandidatasBing, classificarCandidatasComIA } = require('../utils/imagemSearch');

const APLICAR = process.argv.includes('--apply');
const REFAZER = process.argv.includes('--refazer');

const valorArg = (nome) => {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const LIMITE = Number(valorArg('--limite') || 0);
const CONCORRENCIA = Number(valorArg('--concorrencia') || 2);
const MIN_PONTOS = Number(valorArg('--min-pontos') || 55);
const MAX_IMAGENS = 3;
const DB = process.env.MONGODB_DB || 'catalogo';
const RAIZ_ID = process.env.GDRIVE_ROOT_FOLDER_ID || '1K4kC_leVasBKCQSh48zNJ8X87tnSwtX4';

const EXTENSOES = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif'
};

const slug = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

const MARCA_POR_CATEGORIA = {
  'iphones-cpo': 'Apple',
  'iphones-lacrados': 'Apple',
  'ipads': 'Apple',
  'macbooks': 'Apple',
  'macdesktops': 'Apple',
  'apple-watch': 'Apple',
  'acessorios': 'Apple',
  'garmin': 'Garmin',
  'xiaomi': 'Xiaomi'
};

function inferirMarca(produto) {
  const marca = (produto.marca || '').trim();
  if (marca) return marca;
  const categoria = (produto.categoria || '').trim();
  if (!categoria) return 'Outros';
  return MARCA_POR_CATEGORIA[slug(categoria)] || categoria;
}

/** "iPhone 14 512GB CPO Branco" -> "iPhone 14 branco apple" */
function montarConsulta(produto, marca) {
  let base = String(produto.nome || '').replace(/\bCPO\b/gi, ' ').replace(/\s+/g, ' ').trim();
  base = base.replace(/\b\d+\s?(gb|tb)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  return `${base} ${marca}`.trim();
}

function criarAuth() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REFRESH_TOKEN) {
    throw new Error('Preciso de GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REFRESH_TOKEN no Back/.env.');
  }
  const oauth2 = new google.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    'http://localhost:4321/oauth2callback'
  );
  oauth2.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
  return oauth2;
}

async function conectarBanco() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 8000 });
  } catch (e) {
    if (!/querySrv|ECONNREFUSED|ENOTFOUND|ETIMEOUT/i.test(e.message)) throw e;
    dns.setServers(['8.8.8.8', '1.1.1.1']);
    await mongoose.connect(process.env.MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 20000 });
  }
}

async function listarPastas(drive, id) {
  const out = [];
  let pageToken;
  do {
    const { data } = await drive.files.list({
      q: `'${id}' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'`,
      fields: 'nextPageToken, files(id, name)',
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true
    });
    out.push(...(data.files || []));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return out;
}

async function listarArquivos(drive, pastaId) {
  const { data } = await drive.files.list({
    q: `'${pastaId}' in parents and trashed = false and mimeType contains 'image/'`,
    fields: 'files(id, name)',
    pageSize: 50,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  });
  return data.files || [];
}

async function baixarImagem(url) {
  const resposta = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 25000,
    maxRedirects: 5,
    maxContentLength: 15 * 1024 * 1024,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
      Referer: new URL(url).origin
    }
  });

  const tipo = String(resposta.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!EXTENSOES[tipo]) throw new Error('nao e imagem (' + (tipo || 'sem content-type') + ')');

  const buffer = Buffer.from(resposta.data);
  if (buffer.length < 8192) throw new Error('imagem muito pequena (' + buffer.length + ' bytes)');

  return { buffer, tipo, ext: EXTENSOES[tipo] };
}

async function enviarImagem(drive, pastaId, nome, buffer, tipo) {
  const { data } = await drive.files.create({
    requestBody: { name: nome, parents: [pastaId] },
    media: { mimeType: tipo, body: Readable.from(buffer) },
    fields: 'id, name',
    supportsAllDrives: true
  });
  return data;
}

async function apagarAntigas(drive, pastaId, arquivos) {
  const antigas = arquivos.filter((f) => /^0[1-3]\.[a-z0-9]+$/i.test(f.name));
  for (const f of antigas) {
    await drive.files.update({ fileId: f.id, requestBody: { trashed: true }, supportsAllDrives: true });
  }
  return antigas.length;
}

async function processarProduto(ctx, produto) {
  const { drive, pastas, resumo, linhas } = ctx;
  const marca = inferirMarca(produto);
  const chave = slug(produto.chaveModelo || produto.nome);
  const pastaId = pastas.get(chave);

  if (!pastaId) {
    resumo.semPasta++;
    linhas.push({ chave, marca, enviadas: 0, obs: 'pasta nao encontrada', urls: '' });
    return;
  }

  const existentes = await listarArquivos(drive, pastaId);

  if (existentes.length >= MAX_IMAGENS && !REFAZER) {
    resumo.jaCompletos++;
    linhas.push({ chave, marca, enviadas: existentes.length, obs: 'ja tinha 3 (pulei)', urls: '' });
    return;
  }

  const consulta = montarConsulta(produto, marca);
  let candidatas = [];
  try {
    candidatas = await buscarCandidatasBing(consulta);
  } catch (e) {
    resumo.errosBusca++;
    linhas.push({ chave, marca, enviadas: 0, obs: 'busca: ' + e.message, urls: '' });
    return;
  }

  if (!candidatas.length) {
    resumo.semCandidata++;
    linhas.push({ chave, marca, enviadas: 0, obs: 'busca sem resultado', urls: '' });
    return;
  }

  let ranqueadas = candidatas;
  try {
    ranqueadas = await classificarCandidatasComIA(consulta, candidatas, { apiKey: process.env.GROQ_API_KEY });
    resumo.classificadas++;
  } catch (e) {
    resumo.errosIA++;
    // sem IA: segue na ordem da busca, marcando no relatorio
  }

  const aprovadas = ranqueadas.filter((c) => (c.aiScore === undefined ? true : c.aiScore >= MIN_PONTOS)).slice(0, MAX_IMAGENS);

  if (REFAZER && existentes.length) {
    const removidas = await apagarAntigas(drive, pastaId, existentes);
    resumo.removidas += removidas;
  }

  let enviadas = 0;
  const detalhes = [];
  const erros = [];

  for (let i = 0; i < aprovadas.length; i += 1) {
    const candidata = aprovadas[i];
    const numero = String(i + 1).padStart(2, '0');
    try {
      const { buffer, tipo, ext } = await baixarImagem(candidata.imageUrl);
      if (APLICAR) await enviarImagem(drive, pastaId, `${numero}.${ext}`, buffer, tipo);
      enviadas++;
      detalhes.push(`${numero}:${candidata.aiScore ?? '-'}@${candidata.source}`);
    } catch (e) {
      erros.push(`${numero}:${e.message}`);
    }
  }

  if (enviadas >= MAX_IMAGENS) resumo.completos++;
  else if (enviadas > 0) resumo.parciais++;
  else resumo.zerados++;

  linhas.push({
    chave,
    marca,
    enviadas,
    obs: [...erros, ...(ranqueadas === candidatas && !resumo.classificadas ? ['sem IA'] : [])].join(' | '),
    urls: detalhes.join(' ')
  });
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI ausente em Back/.env');
  if (!process.env.GROQ_API_KEY) console.log('AVISO: sem GROQ_API_KEY, a selecao nao sera rankeada por IA.');

  const auth = criarAuth();
  const drive = google.drive({ version: 'v3', auth });
  await conectarBanco();

  let produtos = await Produto.find({}, 'nome marca categoria chaveModelo').lean();
  if (LIMITE > 0) produtos = produtos.slice(0, LIMITE);

  const pastas = new Map();
  for (const marcaPasta of await listarPastas(drive, RAIZ_ID)) {
    for (const pasta of await listarPastas(drive, marcaPasta.id)) pastas.set(pasta.name, pasta.id);
  }

  console.log(`\nModo: ${APLICAR ? 'ENVIANDO' : 'SIMULACAO'} | refazer: ${REFAZER ? 'sim' : 'nao'} | corte IA: ${MIN_PONTOS}`);
  console.log(`Produtos: ${produtos.length} | Pastas: ${pastas.size}\n`);

  const ctx = {
    drive,
    pastas,
    resumo: {
      completos: 0, parciais: 0, zerados: 0, jaCompletos: 0, semPasta: 0,
      semCandidata: 0, errosBusca: 0, errosIA: 0, classificadas: 0, removidas: 0
    },
    linhas: []
  };

  for (let i = 0; i < produtos.length; i += CONCORRENCIA) {
    const lote = produtos.slice(i, i + CONCORRENCIA);
    await Promise.all(lote.map((p) => processarProduto(ctx, p).catch((e) => {
      ctx.linhas.push({ chave: slug(p.nome), marca: '', enviadas: 0, obs: e.message, urls: '' });
    })));

    const feitos = Math.min(i + CONCORRENCIA, produtos.length);
    if (feitos % 10 === 0 || feitos === produtos.length) {
      console.log(`  ${feitos}/${produtos.length} | 3 imagens: ${ctx.resumo.completos} | parciais: ${ctx.resumo.parciais} | zero: ${ctx.resumo.zerados}`);
    }
  }

  const logDir = path.join(__dirname, '..', 'logs');
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  const csv = ['chave,marca,enviadas,obs,urls']
    .concat(ctx.linhas.map((l) => [l.chave, l.marca, l.enviadas, String(l.obs).replace(/,/g, ';'), l.urls].join(',')))
    .join('\n');
  fs.writeFileSync(path.join(logDir, 'coleta-imagens.csv'), csv, 'utf8');

  console.log('\n----------------------------------------');
  console.log(`Produtos com 3 imagens: ${ctx.resumo.completos}`);
  console.log(`Com 1-2:                ${ctx.resumo.parciais}`);
  console.log(`Nenhuma:                ${ctx.resumo.zerados}`);
  console.log(`Ja estavam completos:   ${ctx.resumo.jaCompletos}`);
  console.log(`Sem pasta no Drive:     ${ctx.resumo.semPasta}`);
  console.log(`Busca sem resultado:    ${ctx.resumo.semCandidata}`);
  console.log(`Falha na busca:         ${ctx.resumo.errosBusca}`);
  console.log(`Falha na IA:            ${ctx.resumo.errosIA}`);
  if (REFAZER) console.log(`Imagens antigas removidas: ${ctx.resumo.removidas}`);
  console.log(`Relatorio: Back/logs/coleta-imagens.csv`);

  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error('\n❌', e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
