import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { moeda, slugProduto } from '../utils/variantes';
import { produtosMaisRecentes } from '../utils/catalogoDestaques';
import ImagemProduto from './ImagemProduto';

const LIMITE_DESTAQUES = 12;

function ProdutoDestaque({ produto, query, textoAtualizacao, indice, total, duplicado = false }) {
  const detalhe = `/produto/${slugProduto(produto)}${query ? `?${query}` : ''}`;
  const imagem = produto.variants?.flatMap(variante => variante.imagens || [])[0] ||
    produto.imagem || produto.galeria?.[0];

  return (
    <article
      className="catalog-feature-slide"
      role="group"
      aria-roledescription="slide"
      aria-label={`${indice + 1} de ${total}`}
      aria-hidden={duplicado || undefined}
      inert={duplicado || undefined}
    >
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
          className="catalog-feature-product-image"
          loading="lazy"
          decoding="async"
        />
      </div>
    </article>
  );
}

export default function ProdutosAtualizadosMarquee({ produtos, query, textoAtualizacao }) {
  const destaques = produtosMaisRecentes(produtos, LIMITE_DESTAQUES);
  const [indiceAtual, setIndiceAtual] = useState(0);
  const [transicaoAtiva, setTransicaoAtiva] = useState(true);

  useEffect(() => {
    if (destaques.length < 2) return undefined;

    const temporizador = window.setInterval(() => {
      setIndiceAtual(indice => Math.min(indice + 1, destaques.length));
    }, 4000);
    return () => window.clearInterval(temporizador);
  }, [destaques.length]);

  const finalizarTransicao = event => {
    if (
      event.target !== event.currentTarget ||
      event.propertyName !== 'transform' ||
      indiceAtual < destaques.length
    ) return;

    setTransicaoAtiva(false);
    setIndiceAtual(0);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setTransicaoAtiva(true));
    });
  };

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
        className="catalog-marquee"
        role="group"
        aria-label="Produtos atualizados recentemente"
      >
        <div
          className={`catalog-marquee-track${transicaoAtiva ? '' : ' is-resetting'}`}
          style={{ transform: `translateX(-${Math.min(indiceAtual, destaques.length) * 100}%)` }}
          onTransitionEnd={finalizarTransicao}
        >
          {destaques.map((produto, indice) => (
            <ProdutoDestaque
              key={produto._id || produto.nome}
              produto={produto}
              query={query}
              textoAtualizacao={textoAtualizacao}
              indice={indice}
              total={destaques.length}
            />
          ))}
          <ProdutoDestaque
            produto={destaques[0]}
            query={query}
            textoAtualizacao={textoAtualizacao}
            indice={0}
            total={destaques.length}
            duplicado
          />
        </div>
      </div>
    </section>
  );
}
