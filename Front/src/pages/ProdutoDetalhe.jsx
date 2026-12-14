import SiteHeader from '../components/SiteHeader';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useCarrinho } from '../context/carrinho';
import Carrinho from '../components/carrinho';
import ImagemProduto from '../components/ImagemProduto';
import SeletorVariantes from '../components/SeletorVariantes';
import '../components/Variantes.css';
import { idDoParametroProduto, itemDaVariante, moeda, slugProduto, varianteDisponivel } from '../utils/variantes';

const textoAtualizacao = atualizacao => {
  if (atualizacao?.status === 'updated' && atualizacao.updatedAt) {
    const data = new Date(atualizacao.updatedAt);
    if (Number.isFinite(data.getTime())) {
      return `Preço de referência atualizado em ${new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Sao_Paulo'
      }).format(data)}`;
    }
  }
  return atualizacao?.status === 'partial' ? 'Atualização parcial' : 'Preço de referência ainda não atualizado';
};

export default function ProdutoDetalhe() {
  const { id: parametroId } = useParams();
  const id = idDoParametroProduto(parametroId);
  const [params] = useSearchParams();
  const query = params.toString();
  const [resultado, setResultado] = useState({ id: '', produto: null, erro: '' });
  const [cor, setCor] = useState('');
  const [capacidade, setCapacidade] = useState('');
  const [imagemAtiva, setImagemAtiva] = useState('');
  const [carrinhoAberto, setCarrinhoAberto] = useState(false);
  const [aviso, setAviso] = useState('');
  const { itens, adicionar } = useCarrinho();

  useEffect(() => {
    const controle = new AbortController();
    api.get(`/produtos/${id}`, { signal: controle.signal }).then(({ data }) => {
      const preferencias = new URLSearchParams(query);
      const disponiveis = data.variants.filter(varianteDisponivel);
      const inicial = disponiveis.find(v => (!preferencias.get('cor') || v.cor === preferencias.get('cor')) &&
        (!preferencias.get('capacidade') || v.capacidade === preferencias.get('capacidade'))) || disponiveis[0] || data.variants[0];
      setResultado({ id, produto: data, erro: '' });
      setCor(inicial?.cor || '');
      setCapacidade(inicial?.capacidade || '');
      setImagemAtiva('');
    }).catch(erro => {
      if (!controle.signal.aborted) setResultado({ id, produto: null, erro: erro.response?.data?.error || 'Não foi possível carregar o produto.' });
    });
    return () => controle.abort();
  }, [id, query]);

  const produto = resultado.id === id ? resultado.produto : null;
  const variante = produto?.variants.find(v => v.cor === cor && v.capacidade === capacidade);
  const imagens = variante?.imagens?.length ? variante.imagens : [...(produto?.galeria || []), produto?.imagem].filter(Boolean);
  const imagem = imagens.includes(imagemAtiva) ? imagemAtiva : imagens[0];
  const quantidadeNoCarrinho = itens.find(item => item._id === `${produto?._id}:${variante?._id}`)?.quantidade || 0;
  const podeAdicionar = variante && varianteDisponivel(variante) &&
    (variante.estoque === null || variante.estoque === undefined || quantidadeNoCarrinho < variante.estoque);
  const voltar = `/${query ? `?${query}` : ''}#catalogo`;

  // Dados estruturados Product/Offer para buscadores e agentes que renderizam a página.
  useEffect(() => {
    if (!produto) return undefined;
    const preco = variante?.preco ?? produto.precoAPartir;
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.dataset.produtoJsonLd = 'true';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: produto.nome,
      brand: produto.marca ? { '@type': 'Brand', name: produto.marca } : undefined,
      category: produto.categoria || undefined,
      description: produto.descricao || undefined,
      image: imagens[0] || undefined,
      url: `https://front-eazr.onrender.com/produto/${slugProduto(produto)}`,
      offers: preco ? {
        '@type': 'Offer',
        priceCurrency: 'BRL',
        price: preco,
        availability: variante && varianteDisponivel(variante)
          ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        url: `https://front-eazr.onrender.com/produto/${slugProduto(produto)}`
      } : undefined
    });
    document.head.appendChild(script);
    return () => script.remove();
    // imagens/variante mudam com a seleção; o JSON-LD acompanha a variante exibida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produto, variante]);

  const comprar = () => {
    if (!podeAdicionar) return;
    adicionar(itemDaVariante(produto, variante));
    setAviso(`${cor} · ${capacidade} adicionado ao carrinho.`);
  };

  return <div className="variant-page"><SiteHeader onCarrinho={() => setCarrinhoAberto(true)} /><div className="variant-page-inner">
    <nav className="variant-nav" aria-label="Navegação do produto">
      <Link to={voltar}>← Voltar ao catálogo</Link>

    </nav>
    {!produto ? <p className="variant-status" role="status">{resultado.id === id && resultado.erro ? resultado.erro : 'Carregando modelo...'}</p> :
      <main className="variant-detail">
        <div className="variant-gallery">
          <ImagemProduto className="variant-main-image" src={imagem} alt={`${produto.nome} ${cor}`} />
          {imagens.length > 1 && <div className="variant-thumbs">{imagens.map((src, indice) => <button key={`${src}-${indice}`} onClick={() => setImagemAtiva(src)} aria-label={`Ver imagem ${indice + 1}`} aria-pressed={src === imagem}>
            <ImagemProduto src={src} alt={`${produto.nome}, imagem ${indice + 1}`} />
          </button>)}</div>}
        </div>
        <div>
          <span className="variant-eyebrow">{produto.marca} · {produto.categoria}</span>
          <h1>{produto.nome}</h1>
          <p className="variant-description">{produto.descricao || 'Escolha sua cor e capacidade. Atendimento especializado e suporte Placetech.'}</p>
          <SeletorVariantes produto={produto} variante={variante} onChange={proxima => {
            setCor(proxima.cor); setCapacidade(proxima.capacidade); setAviso(''); setImagemAtiva('');
          }} />
          <div aria-live="polite">
            <p className="variant-price">{variante ? moeda(variante.preco) : 'Selecione uma variante'}</p>
            <div className="variant-meta">
              <span>{variante && varianteDisponivel(variante) ? variante.estoque === null || variante.estoque === undefined ? 'Sob encomenda · consulte o prazo de entrega' : `${variante.estoque} unidade(s) em estoque` : 'Combinação indisponível'}</span>
              {variante && <span>SKU: {variante.sku}</span>}
              <span>{textoAtualizacao(produto.ifonteAtualizacao)}</span>
            </div>
          </div>
          <button className="variant-buy" disabled={!podeAdicionar} onClick={comprar}>{podeAdicionar ? 'Adicionar ao carrinho →' : 'Indisponível para adicionar'}</button>
          <Link className="variant-clear" style={{ display: 'inline-block', marginTop: 12 }}
            to={`/comparar?item=${encodeURIComponent(`${produto._id}:${variante?._id || ''}`)}`}>Comparar este aparelho</Link>
          <Link className="variant-clear" style={{ display: 'inline-block', marginTop: 12, marginLeft: 12 }}
            to={`/comparar?modo=compra&item=${encodeURIComponent(`${produto._id}:${variante?._id || ''}`)}`}>Comparar para comprar</Link>
          <p className="variant-feedback" role="status">{aviso}</p>
          <section className="variant-specs"><h2>Especificações</h2><dl>
            {[['tela', 'Tela'], ['chip', 'Chip'], ['camera', 'Câmera'], ['bateria', 'Bateria']].map(([campo, label]) => <div key={campo}><dt>{label}</dt><dd>{produto.specs?.[campo] || (campo === 'camera' && produto.specs?.['câmera']) || 'Consulte nossa equipe'}</dd></div>)}
          </dl></section>
        </div>
      </main>}
    <Carrinho aberto={carrinhoAberto} fechar={() => setCarrinhoAberto(false)} />
  </div></div>;
}
