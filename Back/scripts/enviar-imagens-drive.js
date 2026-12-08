/**
 * Baixa as imagens dos produtos (URLs que ja estao no Mongo) e envia para a
 * pasta certa no Google Drive. Ate 3 imagens por produto.
 *
 * Uso:
 *   node scripts/enviar-imagens-drive.js                        -> simulacao (baixa, nao envia)
 *   node scripts/enviar-imagens-drive.js --apply                -> envia de verdade
 *   node scripts/enviar-imagens-drive.js --limite 10 --apply    -> so 10 produtos (teste)
 *   node scripts/enviar-imagens-drive.js --apply --refazer      -> reenvia mesmo se a pasta ja tem arquivo
 *
 * Regras:
 *  - usa `galeria` + `imagem`, remove repetidos e links do proprio Drive
 *  - so aceita content-type image/* e arquivo > 4KB
 *  - nomeia 01.ext, 02.ext, 03.ext (ordem alfabetica = ordem que o site usa)
 *  - idempotente: se a pasta ja tem o arquivo, pula
 *  - checkout: logs/upload-imagens.csv com o que subiu e o que faltou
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

const APLICAR = process.argv.includes('--apply');
const REFAZER = process.argv.includes('--refazer');

const valorArg = (nome) => {
  const i = process.argv.indexOf(nome);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

const LIMITE = Number(valorArg('--limite') || 0);
const CONCORRENCIA = Number(valorArg('--concorrencia') || 3);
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

function criarAuth(paraEscrita) {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN } = process.env;

  if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_REFRESH_TOKEN) {
    const oauth2 = new google.auth.OAuth2(
      GOOGLE_CLIENT_ID,
      GOOGLE_CLIENT_SECRET,
      'http://localhost:4321/oauth2callback'
    );
    oauth2.setCredentials({ refresh_token: GOOGLE_REFRESH_TOKEN });
    return { auth: oauth2, modo: 'oauth (sua conta)' };
  }

  if (paraEscrita) {
    throw new Error('Para ENVIAR arquivos preciso do GOOGLE_REFRESH_TOKEN no Back/.env (conta de servico nao pode criar arquivos).');
  }

  const keyFile = process.env.GDRIVE_SA_FILE || path.join(__dirname, '..', 'catalogoplace-fe1b8fe4c9c9.json');
  const cred = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
  return {
    auth: new google.auth.JWT({ email: cred.client_email, key: cred.private_key, scopes: ['https://www.googleapis.com/auth/drive'] }),
    modo: 'service-account'
  };
}

async function conectarBanco() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 8000 });
  } catch (e) {
    if (!/querySrv|ECONNREFUSED|ENOTFOUND|ETIMEOUT/i.test(e.message)) throw e;
    console.log('DNS local falhou. Tentando com 8.8.8.8...');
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

function urlsDoProduto(produto) {
  const candidatos = [...(produto.galeria || []), produto.imagem];
  const vistos = new Set();
  const saida = [];

  for (const url of candidatos) {
    if (typeof url !== 'string') continue;
    const limpa = url.trim();
    if (!/^https?:\/\//i.test(limpa)) continue;
    if (limpa.includes('drive.google.com')) continue;
    if (vistos.has(limpa)) continue;
    vistos.add(limpa);
    saida.push(limpa);
  }

  return saida.slice(0, MAX_IMAGENS);
}

async function baixarImagem(url) {
  const resposta = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 25000,
    maxRedirects: 5,
    maxContentLength: 15 * 1024 * 1024,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8'
    }
  });

  const tipo = String(resposta.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!EXTENSOES[tipo]) throw new Error('nao e imagem (' + (tipo || 'sem content-type') + ')');

  const buffer = Buffer.from(resposta.data);
  if (buffer.length < 4096) throw new Error('arquivo muito pequeno (' + buffer.length + ' bytes)');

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

async function processarProduto(ctx, produto) {
  const { drive, pastas, resumo, linhas } = ctx;

  const marca = inferirMarca(produto);
  const chave = slug(produto.chaveModelo || produto.nome);
  const pastaId = pastas.get(chave);

  if (!pastaId) {
    resumo.semPasta++;
    linhas.push({ chave, marca, enviadas: 0, faltam: MAX_IMAGENS, obs: 'pasta nao encontrada' });
    return;
  }

  const urls = urlsDoProduto(produto);
  if (!urls.length) {
    resumo.semLink++;
    linhas.push({ chave, marca, enviadas: 0, faltam: MAX_IMAGENS, obs: 'sem link valido' });
    return;
  }

  const existentes = await listarArquivos(drive, pastaId);
  const nomesExistentes = new Set(existentes.map((f) => f.name));
  let enviadas = 0;
  const erros = [];

  for (let i = 0; i < urls.length; i += 1) {
    const numero = String(i + 1).padStart(2, '0');

    if (!REFAZER && [...nomesExistentes].some((n) => n.startsWith(numero + '.'))) {
      enviadas++;
      continue;
    }

    try {
      const { buffer, tipo, ext } = await baixarImagem(urls[i]);
      const nome = `${numero}.${ext}`;

      if (APLICAR) {
        await enviarImagem(drive, pastaId, nome, buffer, tipo);
        nomesExistentes.add(nome);
      }

      enviadas++;
      resumo.baixadas++;
    } catch (e) {
      erros.push(`${numero}: ${e.message}`);
    }
  }

  resumo.ok += enviadas >= MAX_IMAGENS ? 1 : 0;
  if (enviadas > 0) resumo.produtosComImagem++;
  if (enviadas < MAX_IMAGENS) resumo.incompletos++;

  linhas.push({
    chave,
    marca,
    enviadas,
    faltam: Math.max(0, MAX_IMAGENS - enviadas),
    obs: erros.join(' | ')
  });
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI ausente em Back/.env');

  const { auth, modo } = criarAuth(APLICAR);
  const drive = google.drive({ version: 'v3', auth });

  await conectarBanco();

  const filtro = { $or: [{ imagem: /^https?:\/\// }, { 'galeria.0': { $exists: true } }] };
  let produtos = await Produto.find(filtro, 'nome marca categoria chaveModelo imagem galeria').lean();
  if (LIMITE > 0) produtos = produtos.slice(0, LIMITE);

  // Mapa chave -> pasta
  const pastas = new Map();
  const marcas = await listarPastas(drive, RAIZ_ID);
  for (const marcaPasta of marcas) {
    const filhos = await listarPastas(drive, marcaPasta.id);
    for (const pasta of filhos) pastas.set(pasta.name, pasta.id);
  }

  console.log(`\nCredencial: ${modo}`);
  console.log(`Modo: ${APLICAR ? 'ENVIANDO' : 'SIMULACAO (use --apply para enviar)'}`);
  console.log(`Produtos na fila: ${produtos.length} | Pastas no Drive: ${pastas.size}\n`);

  const ctx = {
    drive,
    pastas,
    resumo: { baixadas: 0, produtosComImagem: 0, ok: 0, incompletos: 0, semPasta: 0, semLink: 0 },
    linhas: []
  };

  for (let i = 0; i < produtos.length; i += CONCORRENCIA) {
    const lote = produtos.slice(i, i + CONCORRENCIA);
    await Promise.all(lote.map((p) => processarProduto(ctx, p).catch((e) => {
      ctx.linhas.push({ chave: slug(p.nome), marca: '', enviadas: 0, faltam: MAX_IMAGENS, obs: e.message });
    })));

    const feitos = Math.min(i + CONCORRENCIA, produtos.length);
    if (feitos % 15 === 0 || feitos === produtos.length) {
      console.log(`  ${feitos}/${produtos.length} produtos | ${ctx.resumo.baixadas} imagens`);
    }
  }

  const logDir = path.join(__dirname, '..', 'logs');
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  const csv = ['chave,marca,enviadas,faltam,obs']
    .concat(ctx.linhas.map((l) => `${l.chave},${l.marca},${l.enviadas},${l.faltam},${String(l.obs).replace(/,/g, ';')}`))
    .join('\n');
  fs.writeFileSync(path.join(logDir, 'upload-imagens.csv'), csv, 'utf8');

  console.log('\n----------------------------------------');
  console.log(`Imagens processadas:     ${ctx.resumo.baixadas}`);
  console.log(`Produtos com 3 imagens:  ${ctx.resumo.ok}`);
  console.log(`Produtos com 1-2:        ${ctx.resumo.incompletos}`);
  console.log(`Produtos sem pasta:      ${ctx.resumo.semPasta}`);
  console.log(`Produtos sem link:       ${ctx.resumo.semLink}`);
  console.log(`Relatorio: Back/logs/upload-imagens.csv`);

  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error('\n❌', e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
