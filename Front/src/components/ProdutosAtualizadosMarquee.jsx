import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { moeda } from '../utils/variantes';
import { produtosMaisRecentes } from '../utils/catalogoDestaques';
import ImagemProduto from './ImagemProduto';

const LIMITE_DESTAQUES = 12;

function ProdutoDestaque({ produto, query, textoAtualizacao }) {
  const detalhe = `/produto/${produto._id}${query ? `?${query}` : ''}`;
  const imagem = produto.variants?.flatMap(variante => variante.imagens || [])[0] ||
    produto.imagem || produto.galeria?.[0];

  return (
    <article className="catalog-feature-slide" role="listitem">
      <div className="catalog-feature-copy">
        <span className="catalog-feature-eyebrow">Atualizados recentemente</span>
        <h2>{produto.nome}</h2>
        <span className="catalog-feature-price-label">A partir de</span>
        <strong className="catalog-feature-price">{moeda(produto.precoAPartir)}</strong>
        <span className={`ifonte-status ifonte-status--${produto.ifonteAtualizacao?.status || 'not_updated'}`}>
          {textoAtualizacao(produto.ifonteAtualizacao)}
        </span>
        <Link className="catalog-feature-action" to={detalhe}>
          Ver produto <span aria-hidden="true">→</span>
        </Link>
      </div>
      <div className="catalog-feature-image">
        <ImagemProduto
          src={imagem}
          alt={produto.nome}
          semFallback
          tratamentoFundo
          loading="lazy"
          decoding="async"
        />
      </div>
    </article>
  );
}

function GrupoProdutos({ produtos, query, textoAtualizacao, duplicado = false }) {
  return (
    <div className="catalog-marquee-group" role="list" aria-hidden={duplicado || undefined} inert={duplicado || undefined}>
      {produtos.map(produto => (
        <ProdutoDestaque
          key={produto._id || produto.nome}
          produto={produto}
          query={query}
          textoAtualizacao={textoAtualizacao}
        />
      ))}
    </div>
  );
}

export default function ProdutosAtualizadosMarquee({ produtos, query, textoAtualizacao }) {
  const destaques = produtosMaisRecentes(produtos, LIMITE_DESTAQUES);
  const larguraDoSlide = typeof window === 'undefined'
    ? 1200
    : Math.min(window.innerWidth, 1600) - 32;
  const duracaoPorSlide = Math.max(6, larguraDoSlide / 52);
  const [movimentoReduzido, setMovimentoReduzido] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    const preferencia = window.matchMedia('(prefers-reduced-motion: reduce)');
    const atualizarPreferencia = () => setMovimentoReduzido(preferencia.matches);
    atualizarPreferencia();
    preferencia.addEventListener('change', atualizarPreferencia);
    return () => preferencia.removeEventListener('change', atualizarPreferencia);
  }, []);

  if (destaques.length < 2) return null;

  return (
    <section
      className="catalog-highlights"
      role="region"
      aria-labelledby="catalog-highlights-title"
      data-reveal
    >
      <h2 id="catalog-highlights-title" className="visually-hidden">Produtos atualizados recentemente</h2>

      <div
        className={`catalog-marquee${movimentoReduzido ? ' is-static' : ''}`}
        role="group"
        aria-label="Produtos atualizados recentemente"
        tabIndex={movimentoReduzido ? 0 : undefined}
      >
        <div
          className="catalog-marquee-track"
          style={{ '--marquee-duration': `${destaques.length * duracaoPorSlide}s` }}
        >
          <GrupoProdutos produtos={destaques} query={query} textoAtualizacao={textoAtualizacao} />
          {!movimentoReduzido && (
            <GrupoProdutos
              produtos={destaques}
              query={query}
              textoAtualizacao={textoAtualizacao}
              duplicado
            />
          )}
        </div>
      </div>
    </section>
  );
}
