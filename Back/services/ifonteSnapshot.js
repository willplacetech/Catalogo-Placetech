const { classificarMarca, validarImagemIfonte } = require('./ifontePublicCrawler');

const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];
const CAMPOS_PRODUTO = ['nome', 'marca', 'imagem', 'precoMinimo'];
const CAMPOS_OFERTA = ['condicao', 'cor', 'armazenamento', 'preco'];

function compararTexto(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function chaveOferta(oferta) {
  return oferta.sourceOfferId
    ? `id:${oferta.sourceOfferId}`
    : `atributos:${JSON.stringify([oferta.condicao, oferta.cor, oferta.armazenamento])}`;
}

function ordenarOfertas(a, b) {
  if (a.sourceOfferId && b.sourceOfferId) return compararTexto(a.sourceOfferId, b.sourceOfferId);
  if (a.sourceOfferId) return -1;
  if (b.sourceOfferId) return 1;
  return compararTexto(
    JSON.stringify([a.condicao, a.cor, a.armazenamento]),
    JSON.stringify([b.condicao, b.cor, b.armazenamento])
  );
}

function normalizarSnapshot(produtos) {
  if (!Array.isArray(produtos)) throw new TypeError('A lista de produtos deve ser um array.');

  const products = produtos.map(produto => {
    const imagemFonte = String(produto?.imagem || '').trim();
    const normalizado = {
      sourceProductId: String(produto?.sourceProductId || '').trim(),
      nome: String(produto?.nome || '').trim(),
      marca: String(produto?.marca || '').trim(),
      imagem: validarImagemIfonte(imagemFonte) ? imagemFonte : '',
      precoMinimo: Number.isFinite(Number(produto?.precoMinimo)) && Number(produto.precoMinimo) > 0
        ? Number(produto.precoMinimo) : null,
      ofertas: (Array.isArray(produto?.ofertas) ? produto.ofertas : []).map(oferta => {
        const resultado = {
          condicao: String(oferta?.condicao || '').trim(),
          cor: String(oferta?.cor || '').trim(),
          armazenamento: String(oferta?.armazenamento || '').trim(),
          preco: Number.isFinite(Number(oferta?.preco)) && Number(oferta.preco) > 0
            ? Number(oferta.preco) : null
        };
        const sourceOfferId = String(oferta?.sourceOfferId || '').trim();
        if (sourceOfferId) resultado.sourceOfferId = sourceOfferId;
        return resultado;
      }).sort(ordenarOfertas)
    };
    return normalizado;
  }).sort((a, b) => compararTexto(a.sourceProductId, b.sourceProductId));

  return { version: 1, products };
}

function compararSnapshots(anterior, atual) {
  const antigos = new Map((anterior?.products || []).map(produto => [produto.sourceProductId, produto]));
  const novos = new Map((atual?.products || []).map(produto => [produto.sourceProductId, produto]));
  const adicionados = [];
  const removidos = [];
  const alterados = [];

  for (const [id, produto] of novos) {
    if (!antigos.has(id)) {
      adicionados.push(produto);
      continue;
    }

    const anteriorProduto = antigos.get(id);
    const alteracoes = {};
    for (const campo of CAMPOS_PRODUTO) {
      if (campo === 'imagem' && !produto[campo]) continue;
      if (anteriorProduto[campo] !== produto[campo]) {
        alteracoes[campo] = { de: anteriorProduto[campo], para: produto[campo] };
      }
    }

    const ofertasAntigas = new Map((anteriorProduto.ofertas || []).map(oferta => [chaveOferta(oferta), oferta]));
    const ofertasNovas = new Map((produto.ofertas || []).map(oferta => [chaveOferta(oferta), oferta]));
    const alteracoesOfertas = [];
    for (const [identidade, oferta] of ofertasNovas) {
      const ofertaAntiga = ofertasAntigas.get(identidade);
      if (!ofertaAntiga) {
        alteracoesOfertas.push({ identidade, de: null, para: oferta });
        continue;
      }
      const campos = {};
      for (const campo of CAMPOS_OFERTA) {
        if (ofertaAntiga[campo] !== oferta[campo]) {
          campos[campo] = { de: ofertaAntiga[campo], para: oferta[campo] };
        }
      }
      if (Object.keys(campos).length) alteracoesOfertas.push({ identidade, alteracoes: campos });
    }
    for (const [identidade, oferta] of ofertasAntigas) {
      if (!ofertasNovas.has(identidade)) {
        alteracoesOfertas.push({ identidade, de: oferta, para: null });
      }
    }
    if (alteracoesOfertas.length) alteracoes.ofertas = alteracoesOfertas;
    if (Object.keys(alteracoes).length) alterados.push({ sourceProductId: id, alteracoes });
  }

  for (const [id, produto] of antigos) {
    if (!novos.has(id)) removidos.push(produto);
  }

  adicionados.sort((a, b) => compararTexto(a.sourceProductId, b.sourceProductId));
  removidos.sort((a, b) => compararTexto(a.sourceProductId, b.sourceProductId));
  alterados.sort((a, b) => compararTexto(a.sourceProductId, b.sourceProductId));
  return {
    mudou: adicionados.length > 0 || removidos.length > 0 || alterados.length > 0,
    adicionados,
    removidos,
    alterados
  };
}

function consolidarCobertura(resultadosPorMarca) {
  if (!resultadosPorMarca || typeof resultadosPorMarca !== 'object' ||
      Array.isArray(resultadosPorMarca)) {
    throw new Error('Resultados de cobertura por marca inválidos.');
  }

  for (const marca of Object.keys(resultadosPorMarca)) {
    if (!MARCAS.includes(marca)) throw new Error(`Marca inválida na cobertura: ${marca}.`);
  }

  const cobertura = {};
  for (const marca of MARCAS) {
    if (!Object.prototype.hasOwnProperty.call(resultadosPorMarca, marca)) {
      throw new Error(`Cobertura ausente para ${marca}.`);
    }

    const resultado = resultadosPorMarca[marca];
    const item = resultado?.cobertura;
    const contagens = [
      item?.resultadosBuscaMarca,
      item?.resultadosPublicosDaMarca,
      item?.itensForaDaBuscaMarca,
      item?.itensDaBuscaForaDoCatalogo
    ];
    if (resultado?.completa !== true || item?.consultaMarcaCompleta !== true ||
        item?.catalogoPublicoCompleto !== true ||
        contagens.some(valor => !Number.isInteger(valor) || valor < 0) ||
        item.resultadosBuscaMarca !== item.resultadosPublicosDaMarca ||
        item.itensForaDaBuscaMarca !== 0 || item.itensDaBuscaForaDoCatalogo !== 0) {
      throw new Error(`Cobertura inválida para ${marca}.`);
    }
    cobertura[marca] = { ...item };
  }

  return cobertura;
}

function validarSnapshot(snapshot, cobertura) {
  if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.products)) {
    throw new Error('Schema do snapshot inválido.');
  }
  if (!cobertura || typeof cobertura !== 'object') throw new Error('Cobertura pública ausente.');

  const ids = new Set();
  const quantidadesPorMarca = Object.fromEntries(MARCAS.map(marca => [marca, 0]));
  for (const produto of snapshot.products) {
    const id = produto?.sourceProductId;
    if (typeof id !== 'string' || !id.trim()) throw new Error('ID público de produto ausente.');
    if (ids.has(id)) throw new Error(`ID público de produto duplicado: ${id}.`);
    ids.add(id);
    if (typeof produto.nome !== 'string' || !produto.nome.trim()) throw new Error(`Nome inválido para ${id}.`);
    if (!MARCAS.includes(produto.marca)) throw new Error(`Marca não suportada para ${id}.`);
    if (classificarMarca(produto.nome) !== produto.marca) throw new Error(`Nome não corresponde à marca para ${id}.`);
    quantidadesPorMarca[produto.marca]++;
    if (typeof produto.imagem !== 'string') throw new Error(`Imagem pública inválida para ${id}.`);
    if (produto.precoMinimo !== null &&
        (!Number.isFinite(produto.precoMinimo) || produto.precoMinimo <= 0)) {
      throw new Error(`Preço mínimo inválido para ${id}.`);
    }
    if (!Array.isArray(produto.ofertas)) throw new Error(`Lista de ofertas inválida para ${id}.`);

    const identidades = new Set();
    for (const oferta of produto.ofertas) {
      if (!oferta || CAMPOS_OFERTA.slice(0, 3).some(campo => typeof oferta[campo] !== 'string') ||
          (oferta.preco !== null && (!Number.isFinite(oferta.preco) || oferta.preco <= 0))) {
        throw new Error(`Oferta inválida para ${id}.`);
      }
      if (oferta.sourceOfferId !== undefined &&
          (typeof oferta.sourceOfferId !== 'string' || !oferta.sourceOfferId.trim())) {
        throw new Error(`ID público de oferta inválido para ${id}.`);
      }
      const identidade = chaveOferta(oferta);
      if (!oferta.sourceOfferId &&
          !oferta.condicao.trim() && !oferta.cor.trim() && !oferta.armazenamento.trim()) {
        throw new Error(`Oferta sem ID ou atributos para ${id}.`);
      }
      if (identidades.has(identidade)) throw new Error(`Oferta duplicada para ${id}.`);
      identidades.add(identidade);
    }
  }

  for (const marca of MARCAS) {
    const item = cobertura[marca];
    if (!item || item.consultaMarcaCompleta !== true || item.catalogoPublicoCompleto !== true) {
      throw new Error(`Cobertura incompleta para ${marca}.`);
    }
    const contagens = [
      item.resultadosBuscaMarca,
      item.resultadosPublicosDaMarca,
      item.itensForaDaBuscaMarca,
      item.itensDaBuscaForaDoCatalogo
    ];
    if (contagens.some(valor => !Number.isInteger(valor) || valor < 0) ||
        item.resultadosBuscaMarca !== item.resultadosPublicosDaMarca ||
        item.resultadosPublicosDaMarca !== quantidadesPorMarca[marca] ||
        item.itensForaDaBuscaMarca !== 0 || item.itensDaBuscaForaDoCatalogo !== 0) {
      throw new Error(`Conjuntos públicos divergentes para ${marca}.`);
    }
  }

  return true;
}

module.exports = {
  normalizarSnapshot,
  compararSnapshots,
  consolidarCobertura,
  validarSnapshot
};
