const assert = require('node:assert/strict');
const test = require('node:test');

const {
  executarRecuperacaoManual,
  executarManualViaAmbiente
} = require('../scripts/monitor-ifonte-manual-github');

test('recuperação manual não inicia o crawler nem chama a API', async () => {
  let coletaIniciada = false;
  let requisicaoEnviada = false;

  await assert.rejects(executarRecuperacaoManual({
    coletor: {
      async coletarEscopoManual() { coletaIniciada = true; }
    },
    query: 'iPhone',
    category: 'Celulares',
    condition: 'Novo',
    action: 'preview',
    requisitarApi: async () => { requisicaoEnviada = true; }
  }), /Recuperação iFonte desativada/);

  assert.equal(coletaIniciada, false);
  assert.equal(requisicaoEnviada, false);
});

test('execução manual via ambiente falha antes de criar crawler ou enviar requisição', async () => {
  let crawlerCriado = false;
  let requisicaoEnviada = false;

  await assert.rejects(executarManualViaAmbiente({
    criarColetor: async () => {
      crawlerCriado = true;
      return {};
    },
    fetchImpl: async () => { requisicaoEnviada = true; }
  }), /Recuperação iFonte desativada/);

  assert.equal(crawlerCriado, false);
  assert.equal(requisicaoEnviada, false);
});
