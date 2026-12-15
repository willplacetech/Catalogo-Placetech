// preencher_specs_restante.js — preenche specs (tela, chip, camera, bateria, 5g)
// de TODOS os registros de cada modelo não-iPhone (Xiaomi, Garmin, Apple e
// Outras) a partir dos dados oficiais em ./specs_restante_oficiais.json.
// A correspondência é pelo modelo mais longo que é prefixo do nome no banco,
// sem diferenciar maiúsculas de minúsculas — assim variantes de RAM/cor no fim
// caem no mesmo modelo, e "Redmi Note 15 Pro+ 8RAM" casa com Pro+, não com
// Redmi Note 15. iPhones ficam fora: já foram tratados pelo script próprio.
// NÃO toca em nenhum outro campo (preço, variantes, estoque, imagens etc.).
// Uso: node preencher_specs_restante.js            (dry-run: só lista o que mudaria)
//      node preencher_specs_restante.js --apply    (grava no banco)
// Rodar dentro da pasta Back, com o .env do projeto (MONGODB_URI).
require('dotenv').config();
const mongoose = require('mongoose');
const Produto = require('./models/Produto');
const SPECS = require('./specs_restante_oficiais.json');

const APLICAR = process.argv.includes('--apply');

const normalizar = (nome) =>
  String(nome || '')
    .trim()
    .toLocaleLowerCase('pt-BR');

// Compara só os 5 campos de specs; ignora "modelo", "fonte" e "observacao".
const specsIguais = (atuais = {}, novas) =>
  String(atuais.tela || '') === novas.tela &&
  String(atuais.chip || '') === novas.chip &&
  String(atuais.camera || '') === novas.camera &&
  String(atuais.bateria || '') === novas.bateria &&
  (atuais['5g'] ?? null) === novas['5g'];

(async () => {
  try {
    if (!process.env.MONGODB_URI) {
      console.error('MONGODB_URI não encontrado no .env');
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' });
    console.log('Conectado ao MongoDB');
    console.log(
      APLICAR
        ? 'MODO: --apply (vai gravar)'
        : 'MODO: dry-run (nada será gravado — use --apply para gravar)'
    );

    let totalEncontrados = 0;
    let totalJaCertos = 0;
    let totalAtualizados = 0;

    // Carrega os produtos não-iPhone uma vez e atribui cada um ao modelo mais
    // longo que é prefixo do nome (com fronteira de espaço ou fim do nome).
    const modelosOrdenados = [...SPECS].sort(
      (a, b) => b.modelo.length - a.modelo.length
    );
    const modeloDoRegistro = (nome) => {
      const n = normalizar(nome);
      const entrada = modelosOrdenados.find((e) => {
        const m = normalizar(e.modelo);
        return n === m || n.startsWith(`${m} `);
      });
      return entrada ? entrada.modelo : null;
    };
    const todosProdutos = await Produto.find(
      { nome: { $not: /iphone/i } },
      { nome: 1, marca: 1, specs: 1 }
    ).lean();
    const porModelo = new Map(SPECS.map((e) => [e.modelo, []]));
    const semDados = [];
    for (const p of todosProdutos) {
      const modelo = modeloDoRegistro(p.nome);
      if (modelo) porModelo.get(modelo).push(p);
      else semDados.push(p.nome);
    }

    for (const entrada of SPECS) {
      const { modelo, fonte, observacao, ...dados } = entrada;
      const specs = {
        tela: dados.tela,
        chip: dados.chip,
        camera: dados.camera,
        bateria: dados.bateria,
        '5g': dados['5g'],
      };
      const produtos = porModelo.get(modelo);
      const jaCertos = produtos.filter((p) =>
        specsIguais(p.specs, specs)
      ).length;
      const aAtualizar = produtos.length - jaCertos;
      totalEncontrados += produtos.length;
      totalJaCertos += jaCertos;

      if (!produtos.length) {
        console.log(`- ${modelo}: nenhum registro no catálogo`);
        continue;
      }
      if (APLICAR && aAtualizar > 0) {
        const r = await Produto.updateMany(
          { _id: { $in: produtos.map((p) => p._id) } },
          { $set: { specs } }
        );
        totalAtualizados += r.modifiedCount;
        console.log(
          `- ${modelo}: ${produtos.length} registro(s), ${jaCertos} já certo(s), ${r.modifiedCount} atualizado(s)`
        );
      } else {
        console.log(
          `- ${modelo}: ${produtos.length} registro(s), ${jaCertos} já certo(s), ${aAtualizar} a atualizar`
        );
      }
    }

    // Rede de segurança: produtos não-iPhone sem entrada no JSON.
    const nomesSemDados = [...new Set(semDados)];
    console.log(
      `\nResumo: ${totalEncontrados} registro(s) encontrados, ${totalJaCertos} já com specs certas, ${APLICAR ? `${totalAtualizados} atualizado(s)` : `${totalEncontrados - totalJaCertos} a atualizar`}.`
    );
    if (nomesSemDados.length)
      console.log(
        'ATENÇÃO — produtos SEM dados oficiais no JSON (sem specs aplicáveis ou sem fonte oficial):',
        nomesSemDados.join(' | ')
      );
    else
      console.log('Todos os produtos não-iPhone têm dados oficiais no JSON.');

    await mongoose.disconnect();
    process.exit(0);
  } catch (e) {
    console.error('Error:', e);
    process.exit(1);
  }
})();
