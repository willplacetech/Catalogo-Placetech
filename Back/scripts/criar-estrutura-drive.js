/**
 * Cria no Google Drive a estrutura de pastas do catalogo a partir do MongoDB.
 *
 *   RAIZ / <Marca> / <chave-do-produto> /   (as 3 imagens entram aqui depois)
 *
 * Uso:
 *   node scripts/criar-estrutura-drive.js --plano                  -> so lista o plano (nao toca no Drive)
 *   node scripts/criar-estrutura-drive.js                          -> simulacao (nao cria nada)
 *   node scripts/criar-estrutura-drive.js --apply                  -> cria de verdade
 *   node scripts/criar-estrutura-drive.js --apply --compartilhar   -> cria e deixa publico (leitor)
 *   node scripts/criar-estrutura-drive.js --apply --publicados     -> so produtos publicados
 *
 * Idempotente: pode rodar quantas vezes quiser, nao duplica pastas.
 * Saida: Back/logs/estrutura-drive.csv com chave,marca,pasta_id
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const fs = require('fs');
const dns = require('dns');
const mongoose = require('mongoose');
const { google } = require('googleapis');
const Produto = require('../models/Produto');

const APLICAR = process.argv.includes('--apply');
const COMPARTILHAR = process.argv.includes('--compartilhar');
const SO_PUBLICADOS = process.argv.includes('--publicados');
const SO_PLANO = process.argv.includes('--plano');

const DB = process.env.MONGODB_DB || 'catalogo';
const RAIZ_ID = process.env.GDRIVE_ROOT_FOLDER_ID || '1K4kC_leVasBKCQSh48zNJ8X87tnSwtX4';
const NOME_RAIZ = process.env.GDRIVE_ROOT_NAME || 'Catalogo-Placetech-Imagens';
const PASTA_MIME = 'application/vnd.google-apps.folder';

const slug = (s) => String(s || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().trim()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/**
 * Muitos produtos vem sem o campo `marca` (so com `categoria`).
 * Aqui inferimos a marca pela categoria para o Drive ficar em 2-3 pastas de topo
 * em vez de 10. Chaves em formato slug (minusculas, sem acento).
 */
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

function criarAuth() {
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

  const keyFile = process.env.GDRIVE_SA_FILE || path.join(__dirname, '..', 'catalogoplace-fe1b8fe4c9c9.json');
  const cred = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
  return {
    auth: new google.auth.JWT({
      email: cred.client_email,
      key: cred.private_key,
      scopes: ['https://www.googleapis.com/auth/drive']
    }),
    modo: 'service-account (somente leitura na pratica)'
  };
}

/**
 * Em algumas redes o resolver interno do Node recusa SRV (querySrv ECONNREFUSED), * mesmo com o DNS do Windows funcionando. Nesse caso tentamos de novo com DNS publico.
 */
async function conectarBanco() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 8000 });
  } catch (e) {
    if (!/querySrv|ECONNREFUSED|ENOTFOUND|ETIMEOUT/i.test(e.message)) throw e;
    console.log('DNS local falhou (' + e.message.split('\n')[0] + '). Tentando com 8.8.8.8...');
    dns.setServers(['8.8.8.8', '1.1.1.1']);
    await mongoose.connect(process.env.MONGODB_URI, { dbName: DB, serverSelectionTimeoutMS: 20000 });
  }
}

async function existePasta(drive, id) {
  try {
    await drive.files.get({ fileId: id, fields: 'id', supportsAllDrives: true });
    return true;
  } catch (e) {
    const status = e.code || (e.response && e.response.status);
    if (status === 404) return false;
    throw e;
  }
}

async function garantirPasta(drive, nome, paiId, cache, resumo) {
  const chave = `${paiId}/${nome}`;
  if (cache.has(chave)) return cache.get(chave);

  // Pai simulado em modo dry-run: nao chama a API
  if (String(paiId).startsWith('DRYRUN:')) {
    const simulado = `DRYRUN:${chave}`;
    cache.set(chave, simulado);
    resumo.simuladas++;
    return simulado;
  }

  const { data } = await drive.files.list({
    q: `name = '${esc(nome)}' and mimeType = '${PASTA_MIME}' and trashed = false and '${paiId}' in parents`,
    fields: 'files(id, name)',
    pageSize: 10,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  });

  if (data.files && data.files.length) {
    cache.set(chave, data.files[0].id);
    resumo.existentes++;
    return data.files[0].id;
  }

  if (!APLICAR) {
    const simulado = `DRYRUN:${chave}`;
    cache.set(chave, simulado);
    resumo.simuladas++;
    return simulado;
  }

  let novo;
  try {
    const resposta = await drive.files.create({
      requestBody: { name: nome, mimeType: PASTA_MIME, parents: [paiId] },
      fields: 'id',
      supportsAllDrives: true
    });
    novo = resposta.data.id;
  } catch (e) {
    if (/storage quota/i.test(e.message)) {
      throw new Error(
        'A credencial atual nao pode criar pastas (conta de servico sem cota). ' +
        'Rode scripts/google-auth.js e configure GOOGLE_REFRESH_TOKEN no Back/.env.'
      );
    }
    throw e;
  }

  resumo.criadas++;
  cache.set(chave, novo);

  if (COMPARTILHAR) {
    try {
      await drive.permissions.create({
        fileId: novo,
        requestBody: { role: 'reader', type: 'anyone' },
        supportsAllDrives: true
      });
      resumo.compartilhadas++;
    } catch (e) {
      resumo.erros.push({ pasta: chave, erro: 'compartilhar: ' + e.message });
    }
  }

  return novo;
}

function salvarCsv(linhas) {
  const logDir = path.join(__dirname, '..', 'logs');
  if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
  const csv = ['chave,marca,pasta_id']
    .concat(linhas.map((l) => `${l.chave},${l.marca},${l.pastaId}`))
    .join('\n');
  const destino = path.join(logDir, 'estrutura-drive.csv');
  fs.writeFileSync(destino, csv, 'utf8');
  console.log(`\nLista salva em ${path.relative(path.join(__dirname, '..'), destino)}`);
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI ausente em Back/.env');

  await conectarBanco();
  const filtro = SO_PUBLICADOS ? { catalogoStatus: 'publicado' } : {};
  const produtos = await Produto.find(filtro, 'nome marca chaveModelo categoria').lean();

  // Plano: agrupa por marca e deduplica as chaves
  const plano = new Map();
  for (const p of produtos) {
    const marca = inferirMarca(p);
    const chave = slug(p.chaveModelo || p.nome);
    if (!chave) continue;
    if (!plano.has(marca)) plano.set(marca, new Set());
    plano.get(marca).add(chave);
  }

  console.log(`\nProdutos no banco: ${produtos.length}`);
  console.log(`Pastas de marca:   ${plano.size}`);
  for (const [marca, chaves] of plano) {
    console.log(`  ${marca}: ${chaves.size} pasta(s) de produto`);
  }

  if (SO_PLANO) {
    const linhas = [];
    for (const [marca, chaves] of plano) {
      for (const chave of chaves) linhas.push({ chave, marca, pastaId: '(simulacao)' });
    }
    salvarCsv(linhas);
    await mongoose.disconnect();
    return;
  }

  const { auth, modo } = criarAuth();
  const drive = google.drive({ version: 'v3', auth });

  console.log(`\nCredencial: ${modo}`);
  console.log(`Modo: ${APLICAR ? 'GRAVANDO' : 'SIMULACAO (use --apply para gravar)'}\n`);

  const cache = new Map();
  const resumo = { criadas: 0, existentes: 0, simuladas: 0, compartilhadas: 0, erros: [] };
  const linhas = [];

  let raizId = RAIZ_ID;
  if (!(await existePasta(drive, raizId))) {
    console.log(`Pasta raiz ${RAIZ_ID} inacessivel. Criando "${NOME_RAIZ}" na raiz do Drive.`);
    raizId = await garantirPasta(drive, NOME_RAIZ, 'root', cache, resumo);
  }

  for (const p of produtos) {
    const marca = inferirMarca(p);
    const chave = slug(p.chaveModelo || p.nome);
    if (!chave) continue;

    try {
      const marcaId = await garantirPasta(drive, marca, raizId, cache, resumo);
      const pastaProduto = await garantirPasta(drive, chave, marcaId, cache, resumo);
      linhas.push({ chave, marca, pastaId: String(pastaProduto).replace('DRYRUN:', '') });
    } catch (e) {
      resumo.erros.push({ chave, erro: e.message });
    }
  }

  salvarCsv(linhas);

  console.log(`Pastas criadas:      ${resumo.criadas}`);
  console.log(`Pastas ja existiam:  ${resumo.existentes}`);
  console.log(`Seriam criadas:      ${resumo.simuladas} (simulacao)`);
  console.log(`Compartilhadas:      ${resumo.compartilhadas}`);
  console.log(`Erros:               ${resumo.erros.length}`);
  console.log(`\nLista salva em Back/logs/estrutura-drive.csv`);

  if (resumo.erros.length) {
    console.log('\nPrimeiros erros:');
    resumo.erros.slice(0, 5).forEach((e) => console.log(` - ${e.chave}: ${e.erro}`));
  }

  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error('\n❌', e.message);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
