import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  carregarCheckpointImagens,
  processarImagensEmLote,
  selecionarProdutosPorPrefixoImagem
} from '../src/utils/processarImagensPendentes.js';

function armazenamentoFalso() {
  const valores = new Map();
  return {
    getItem: chave => valores.get(chave) || null,
    setItem: (chave, valor) => valores.set(chave, valor),
    removeItem: chave => valores.delete(chave)
  };
}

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
    storage: armazenamentoFalso(),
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
    storage: armazenamentoFalso(),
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
    storage: armazenamentoFalso(),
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
  assert.equal(resultado.restantes, 2);
  assert.deepEqual(aplicadas, [{ id: '3', imagem: 'https://example.test/3.jpg' }]);
});

test('repete erros temporários e conclui a busca quando o serviço se recupera', async () => {
  const storage = armazenamentoFalso();
  const produto = { _id: '1', nome: 'Telefone A', imagem: '' };
  let chamadasBusca = 0;
  const aplicadas = [];
  const resultado = await processarImagensEmLote([produto], {
    storage,
    async buscarCandidatas() {
      chamadasBusca += 1;
      if (chamadasBusca === 1) {
        throw Object.assign(new Error('Serviço temporário.'), {
          response: { status: 503, data: { error: 'Serviço temporário.' } }
        });
      }
      return [{ imageUrl: 'https://example.test/1.jpg' }];
    },
    async aplicarImagem(item, imagem) {
      aplicadas.push({ id: item._id, imagem });
    },
    aguardar: async () => {}
  });

  assert.equal(chamadasBusca, 2);
  assert.deepEqual(aplicadas, [{ id: '1', imagem: 'https://example.test/1.jpg' }]);
  assert.equal(resultado.aplicadas, 1);
  assert.equal(resultado.restantes, 0);
  assert.equal(carregarCheckpointImagens(storage), null);
});

test('retoma o salvamento com a mesma imagem sugerida sem repetir a busca', async () => {
  const storage = armazenamentoFalso();
  const produto = { _id: '1', nome: 'Telefone A', imagem: '' };
  const urlsAplicadas = [];
  let chamadasBusca = 0;
  const primeiroResultado = await processarImagensEmLote([produto], {
    storage,
    async buscarCandidatas() {
      chamadasBusca += 1;
      return [{ imageUrl: 'https://example.test/primeira.jpg' }];
    },
    async aplicarImagem(item, imagem) {
      urlsAplicadas.push(imagem);
      throw Object.assign(new Error('Conexão interrompida após salvar.'), { code: 'ECONNRESET' });
    },
    maxTentativas: 1,
    aguardar: async () => {}
  });

  assert.equal(primeiroResultado.interrompido, true);
  assert.equal(primeiroResultado.restantes, 1);

  const checkpointSalvo = JSON.parse(storage.getItem('catalogo:imagens-em-lote:v1'));
  checkpointSalvo.itens[0].status = 'salvando';
  storage.setItem('catalogo:imagens-em-lote:v1', JSON.stringify(checkpointSalvo));
  const checkpoint = carregarCheckpointImagens(storage);
  assert.equal(checkpoint.itens[0].status, 'pendente');
  assert.equal(checkpoint.itens[0].imagemSugerida, 'https://example.test/primeira.jpg');
  const retomado = await processarImagensEmLote([], {
    storage,
    checkpoint,
    async buscarCandidatas() {
      assert.fail('não deve buscar outra imagem depois que a candidata foi salva no checkpoint');
    },
    async aplicarImagem(item, imagem) {
      urlsAplicadas.push(imagem);
    },
    aguardar: async () => {}
  });

  assert.equal(chamadasBusca, 1);
  assert.deepEqual(urlsAplicadas, [
    'https://example.test/primeira.jpg',
    'https://example.test/primeira.jpg'
  ]);
  assert.equal(retomado.aplicadas, 1);
  assert.equal(retomado.restantes, 0);
  assert.equal(carregarCheckpointImagens(storage), null);
});

test('retoma apenas o restante da fila sem repetir produtos já aplicados', async () => {
  const storage = armazenamentoFalso();
  const produtos = [
    { _id: '1', nome: 'Telefone aplicado', imagem: '' },
    { _id: '2', nome: 'Falha temporária', imagem: '' }
  ];
  const buscas = [];
  const aplicadas = [];

  const primeiroLote = await processarImagensEmLote(produtos, {
    storage,
    async buscarCandidatas(produto) {
      buscas.push(produto._id);
      if (produto._id === '2') {
        throw Object.assign(new Error('Serviço temporariamente indisponível.'), {
          response: { status: 503, data: { error: 'Serviço temporariamente indisponível.' } }
        });
      }
      return [{ imageUrl: `https://example.test/${produto._id}.jpg` }];
    },
    async aplicarImagem(produto, imagem) {
      aplicadas.push({ id: produto._id, imagem });
    },
    maxTentativas: 1,
    aguardar: async () => {}
  });

  assert.equal(primeiroLote.interrompido, true);
  assert.equal(primeiroLote.aplicadas, 1);
  assert.equal(primeiroLote.restantes, 1);

  const checkpoint = carregarCheckpointImagens(storage);
  const retomado = await processarImagensEmLote([], {
    storage,
    checkpoint,
    async buscarCandidatas(produto) {
      buscas.push(produto._id);
      return [{ imageUrl: `https://example.test/${produto._id}-retomada.jpg` }];
    },
    async aplicarImagem(produto, imagem) {
      aplicadas.push({ id: produto._id, imagem });
    },
    aguardar: async () => {}
  });

  assert.deepEqual(buscas, ['1', '2', '2']);
  assert.deepEqual(aplicadas.map(item => item.id), ['1', '2']);
  assert.equal(retomado.aplicadas, 2);
  assert.equal(retomado.restantes, 0);
});
