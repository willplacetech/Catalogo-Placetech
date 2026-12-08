import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processarImagensPendentes } from '../src/utils/processarImagensPendentes.js';

test('aplica sequencialmente a primeira sugestão somente em produtos sem imagem', async () => {
  const produtos = [
    { _id: '1', nome: 'Telefone A', imagem: '' },
    { _id: '2', nome: 'Telefone B', imagem: 'https://example.test/existente.jpg' },
    { _id: '3', nome: 'Telefone C', imagem: '  ' }
  ];
  const ordem = [];
  const aplicadas = [];
  let buscasAtivas = 0;
  let maximoBuscasAtivas = 0;

  const resultado = await processarImagensPendentes(produtos, {
    async buscarCandidatas(produto) {
      buscasAtivas += 1;
      maximoBuscasAtivas = Math.max(maximoBuscasAtivas, buscasAtivas);
      ordem.push(produto._id);
      await new Promise(resolve => setTimeout(resolve, 1));
      buscasAtivas -= 1;
      return [
        { imageUrl: `https://example.test/${produto._id}-primeira.jpg` },
        { imageUrl: `https://example.test/${produto._id}-segunda.jpg` }
      ];
    },
    async aplicarImagem(produto, imagem) {
      aplicadas.push({ id: produto._id, imagem });
    }
  });

  assert.deepEqual(ordem, ['1', '3']);
  assert.equal(maximoBuscasAtivas, 1);
  assert.deepEqual(aplicadas, [
    { id: '1', imagem: 'https://example.test/1-primeira.jpg' },
    { id: '3', imagem: 'https://example.test/3-primeira.jpg' }
  ]);
  assert.equal(resultado.aplicadas, 2);
  assert.equal(resultado.processados, 2);
  assert.equal(resultado.restantes, 0);
});

test('registra produtos sem sugestão e continua após falha isolada', async () => {
  const produtos = [
    { _id: '1', nome: 'Sem imagem' },
    { _id: '2', nome: 'Falha recuperável' },
    { _id: '3', nome: 'Com imagem' }
  ];
  const aplicadas = [];

  const resultado = await processarImagensPendentes(produtos, {
    async buscarCandidatas(produto) {
      if (produto._id === '1') return [];
      if (produto._id === '2') {
        throw Object.assign(new Error('Imagem inválida.'), {
          response: { status: 422, data: { error: 'Imagem inválida.' } }
        });
      }
      return [{ imageUrl: 'https://example.test/3.jpg' }];
    },
    async aplicarImagem(produto, imagem) {
      aplicadas.push({ id: produto._id, imagem });
    }
  });

  assert.equal(resultado.semCandidatas, 1);
  assert.equal(resultado.aplicadas, 1);
  assert.equal(resultado.falhas.length, 1);
  assert.equal(resultado.falhas[0].id, '2');
  assert.equal(resultado.interrompido, false);
  assert.equal(resultado.restantes, 0);
  assert.deepEqual(aplicadas, [{ id: '3', imagem: 'https://example.test/3.jpg' }]);
});

test('interrompe a fila após erro de serviço e informa quantos produtos faltaram', async () => {
  const produtos = [
    { _id: '1', nome: 'Falha do serviço' },
    { _id: '2', nome: 'Não processado' }
  ];
  let chamadas = 0;

  const resultado = await processarImagensPendentes(produtos, {
    async buscarCandidatas() {
      chamadas += 1;
      throw Object.assign(new Error('Serviço temporariamente indisponível.'), {
        response: { status: 503, data: { error: 'Serviço temporariamente indisponível.' } }
      });
    },
    async aplicarImagem() {
      assert.fail('não deve aplicar imagem depois da falha de busca');
    }
  });

  assert.equal(chamadas, 1);
  assert.equal(resultado.interrompido, true);
  assert.equal(resultado.processados, 1);
  assert.equal(resultado.restantes, 1);
  assert.equal(resultado.falhas[0].mensagem, 'Serviço temporariamente indisponível.');
});
