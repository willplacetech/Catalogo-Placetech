import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  processarImagensEmLote,
  selecionarProdutosPorPrefixoImagem
} from '../src/utils/processarImagensPendentes.js';

test('seleciona somente imagens do prefixo de storage informado', () => {
  const prefixo = 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/';
  const produtos = [
    { _id: '1', imagem: `${prefixo}object/public/produtos/a.jpg` },
    { _id: '2', imagem: 'https://outro.supabase.co/storage/v1/object/public/produtos/b.jpg' },
    { _id: '3', imagem: '  ' },
    { _id: '4', imagem: `${prefixo}object/public/produtos/c.webp` }
  ];

  assert.deepEqual(
    selecionarProdutosPorPrefixoImagem(produtos, prefixo).map(produto => produto._id),
    ['1', '4']
  );
});

test('aplica sequencialmente a primeira sugestão apenas aos produtos selecionados', async () => {
  const produtos = [
    { _id: '1', nome: 'Telefone A', imagem: '' },
    { _id: '3', nome: 'Telefone C', imagem: '  ' }
  ];
  const ordem = [];
  const aplicadas = [];
  let buscasAtivas = 0;
  let maximoBuscasAtivas = 0;

  const resultado = await processarImagensEmLote(produtos, {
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

test('permite substituir imagens existentes dos produtos selecionados', async () => {
  const produto = { _id: '1', nome: 'Telefone A', imagem: 'https://old.example/image.jpg' };
  const aplicadas = [];
  const resultado = await processarImagensEmLote([produto], {
    async buscarCandidatas() {
      return [{ imageUrl: 'https://new.example/image.jpg' }];
    },
    async aplicarImagem(produtoAtual, imagem) {
      aplicadas.push({ id: produtoAtual._id, imagem });
    }
  });

  assert.deepEqual(aplicadas, [{ id: '1', imagem: 'https://new.example/image.jpg' }]);
  assert.equal(resultado.aplicadas, 1);
  assert.equal(produto.imagem, 'https://old.example/image.jpg');
});

test('registra produtos sem sugestão e continua após falha isolada', async () => {
  const produtos = [
    { _id: '1', nome: 'Sem imagem' },
    { _id: '2', nome: 'Falha recuperável' },
    { _id: '3', nome: 'Com imagem' }
  ];
  const aplicadas = [];

  const resultado = await processarImagensEmLote(produtos, {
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

  const resultado = await processarImagensEmLote(produtos, {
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
