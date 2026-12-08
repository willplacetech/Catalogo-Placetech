const { test } = require('node:test');
const assert = require('node:assert/strict');
const { processarLoteIa } = require('../utils/processarLoteIa');

const respostaJson = { categorias: [{ nomeCategoria: 'Celulares', produtos: [{ nome: 'Produto' }] }] };

test('processa lote com Gemini usando credencial do backend e formato JSON', async () => {
  let promptRecebido;
  let configuracaoRecebida;
  const resultado = await processarLoteIa({
    loteTexto: 'Produto X',
    contexto: 'Celulares',
    sessao: { provedorIa: 'google', modeloIa: 'gemini-2.5-flash' },
    apiKey: 'server-only-key'
  }, {
    googleClientFactory: key => {
      assert.equal(key, 'server-only-key');
      return {
        getGenerativeModel: options => {
          configuracaoRecebida = options;
          return {
            generateContent: async prompt => {
              promptRecebido = prompt;
              return { response: { text: () => JSON.stringify(respostaJson) } };
            }
          };
        }
      };
    }
  });

  assert.deepEqual(resultado, respostaJson);
  assert.equal(configuracaoRecebida.model, 'gemini-2.5-flash');
  assert.equal(configuracaoRecebida.generationConfig.responseMimeType, 'application/json');
  assert.equal(configuracaoRecebida.generationConfig.maxOutputTokens, 4096);
  assert.match(promptRecebido, /Produto X/);
});

test('falhas do provedor não propagam mensagens que possam conter credenciais', async () => {
  await assert.rejects(processarLoteIa({
    loteTexto: 'Produto X',
    contexto: '',
    sessao: { provedorIa: 'groq', modeloIa: 'test-model' },
    apiKey: 'server-only-key'
  }, {
    groqClientFactory: () => ({
      chat: { completions: { create: async () => { throw new Error('server-only-key leaked'); } } }
    })
  }), error => {
    assert.equal(error.message.includes('server-only-key'), false);
    return /Groq/.test(error.message);
  });
});
