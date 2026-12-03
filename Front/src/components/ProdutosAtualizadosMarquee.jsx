import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { moeda } from '../utils/variantes';
import { produtosMaisRecentes } from '../utils/catalogoDestaques';
import ImagemProduto from './ImagemProduto';

const LIMITE_DESTAQUES = 12;

function ProdutoDestaque({ produto, query, textoAtualizacao, duplicado = false }) {
  const detalhe = `/produto/${produto._id}${query ? `?${query}` : ''}`;
  const imagem = produto.variants?.flatMap(variante => variante.imagens || [])[0] ||
    produto.imagem || produto.galeria?.[0];

  return (
    <article className="catalog-marquee-card" role="listitem">
      <Link to={detalhe} tabIndex={duplicado ? -1 : undefined} aria-label={`Ver produto ${produto.nome}`}>
        <span className="catalog-marquee-image">
          <ImagemProduto src={imagem} alt="" tratamentoFundo loading="lazy" decoding="async" />
        </span>
        <span className="catalog-marquee-copy">
          <span className="catalog-marquee-eyebrow">Atualizado recentemente</span>
          <strong className="catalog-marquee-name">{produto.nome}</strong>
          <span className="catalog-marquee-price">{moeda(produto.precoAPartir)}</span>
          <span className={`ifonte-status ifonte-status--${produto.ifonteAtualizacao?.status || 'not_updated'}`}>
            {textoAtualizacao(produto.ifonteAtualizacao)}
          </span>
          <span className="catalog-marquee-action">Ver produto <span aria-hidden="true">→</span></span>
        </span>
      </Link>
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
          duplicado={duplicado}
        />
      ))}
    </div>
  );
}

export default function ProdutosAtualizadosMarquee({ produtos, query, textoAtualizacao }) {
  const destaques = produtosMaisRecentes(produtos, LIMITE_DESTAQUES);
  const [pausado, setPausado] = useState(false);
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
      <div className="catalog-highlights-heading">
        <div>
          <span className="catalog-marquee-kicker">Seleção PlaceTech</span>
          <h2 id="catalog-highlights-title">Atualizados recentemente</h2>
        </div>
        {!movimentoReduzido && (
          <button
            type="button"
            className="catalog-marquee-toggle"
            onClick={() => setPausado(value => !value)}
          >
            {pausado ? 'Retomar movimento' : 'Pausar movimento'}
          </button>
        )}
      </div>

      <div
        className={`catalog-marquee${pausado ? ' is-paused' : ''}`}
        role="group"
        aria-label="Produtos atualizados recentemente"
        tabIndex={movimentoReduzido ? 0 : undefined}
      >
        <div className="catalog-marquee-track">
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
