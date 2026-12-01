import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { moeda } from '../utils/variantes';
import { indiceSlideMaisProximo, produtosMaisRecentes } from '../utils/catalogoCarrossel';
import ImagemProduto from './ImagemProduto';

const LIMITE_DESTAQUES = 12;
const MINIMO_DESTAQUES = 10;

export default function CarrosselDestaques({ produtos, query, textoAtualizacao }) {
  const destaques = produtosMaisRecentes(produtos, LIMITE_DESTAQUES);
  const trilhaRef = useRef(null);
  const [indiceAtual, setIndiceAtual] = useState(0);
  const [anuncio, setAnuncio] = useState('');

  useEffect(() => {
    const trilha = trilhaRef.current;
    if (!trilha) return undefined;

    let quadro = 0;
    let temporizador = 0;
    let ultimoIndiceAnunciado = 0;
    const temScrollEnd = 'onscrollend' in trilha;
    const obterIndice = () => {
      const retanguloTrilha = trilha.getBoundingClientRect();
      const centros = [...trilha.children].map(slide => {
        const retanguloSlide = slide.getBoundingClientRect();
        return retanguloSlide.left - retanguloTrilha.left - trilha.clientLeft +
          trilha.scrollLeft + retanguloSlide.width / 2;
      });
      return indiceSlideMaisProximo(trilha.scrollLeft + trilha.clientWidth / 2, centros);
    };
    const atualizarIndice = anunciar => {
      const indice = obterIndice();
      if (indice < 0) return;

      setIndiceAtual(indice);
      if (anunciar && indice !== ultimoIndiceAnunciado) {
        setAnuncio(`Destaque ${indice + 1} de ${destaques.length}`);
        ultimoIndiceAnunciado = indice;
      }
    };
    const aoRolar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(() => atualizarIndice(false));
      if (!temScrollEnd) {
        clearTimeout(temporizador);
        temporizador = window.setTimeout(() => atualizarIndice(true), 150);
      }
    };
    const aoFinalizarRolagem = () => {
      cancelAnimationFrame(quadro);
      clearTimeout(temporizador);
      atualizarIndice(true);
    };
    const aoRedimensionar = () => {
      ultimoIndiceAnunciado = obterIndice();
      atualizarIndice(false);
    };

    trilha.scrollLeft = 0;
    ultimoIndiceAnunciado = obterIndice();
    atualizarIndice(false);
    setAnuncio('');
    trilha.addEventListener('scroll', aoRolar, { passive: true });
    if (temScrollEnd) trilha.addEventListener('scrollend', aoFinalizarRolagem);
    window.addEventListener('resize', aoRedimensionar);
    return () => {
      cancelAnimationFrame(quadro);
      clearTimeout(temporizador);
      trilha.removeEventListener('scroll', aoRolar);
      if (temScrollEnd) trilha.removeEventListener('scrollend', aoFinalizarRolagem);
      window.removeEventListener('resize', aoRedimensionar);
    };
  }, [produtos, destaques.length]);

  const irPara = indice => {
    const trilha = trilhaRef.current;
    const slide = trilha?.children[indice];
    if (!trilha || !slide) return;
    const retanguloTrilha = trilha.getBoundingClientRect();
    const retanguloSlide = slide.getBoundingClientRect();
    trilha.scrollTo({
      left: trilha.scrollLeft + retanguloSlide.left - retanguloTrilha.left - trilha.clientLeft,
      behavior: 'auto'
    });
  };
  const detalheDoProduto = produto => `/produto/${produto._id}${query ? `?${query}` : ''}`;

  useEffect(() => {
    if (destaques.length <= 1) return undefined;
    const temporizador = window.setInterval(() => {
      setIndiceAtual(indiceAnterior => {
        const proximo = (indiceAnterior + 1) % destaques.length;
        irPara(proximo);
        return proximo;
      });
    }, 4000);
    return () => window.clearInterval(temporizador);
  }, [destaques.length]);

  if (destaques.length < MINIMO_DESTAQUES) return null;

  return (
    <section className="catalog-highlights" aria-roledescription="carrossel" aria-labelledby="catalog-highlights-title">
      <h1 id="catalog-highlights-title" className="visually-hidden">Produtos atualizados recentemente</h1>
      <div className="catalog-carousel-controls">
        <button type="button" aria-label="Slide anterior"
          onClick={() => irPara((indiceAtual - 1 + destaques.length) % destaques.length)}>‹</button>
        <button type="button" aria-label="Próximo slide"
          onClick={() => irPara((indiceAtual + 1) % destaques.length)}>›</button>
      </div>

      <div ref={trilhaRef} className="catalog-feature-track" role="group" aria-label="Produtos atualizados recentemente" tabIndex="0">
        {destaques.map((produto, indice) => (
          <article className="catalog-feature-slide" key={produto._id || produto.nome}
            role="group" aria-roledescription="slide" aria-label={`${indice + 1} de ${destaques.length}`}>
            <div className="catalog-feature-copy">
              <span className="catalog-feature-eyebrow">Atualizados recentemente</span>
              <h2>{produto.nome}</h2>
              <span className="catalog-feature-price-label">A partir de</span>
              <strong className="catalog-feature-price">{moeda(produto.precoAPartir)}</strong>
              <span className={`ifonte-status ifonte-status--${produto.ifonteAtualizacao?.status || 'not_updated'}`}>
                {textoAtualizacao(produto.ifonteAtualizacao)}
              </span>
              <Link className="catalog-feature-action" to={detalheDoProduto(produto)}>
                Ver produto <span aria-hidden="true">→</span>
              </Link>
            </div>
            <div className="catalog-feature-image">
              <ImagemProduto
                src={produto.variants?.flatMap(variante => variante.imagens || [])[0] || produto.imagem || produto.galeria?.[0]}
                alt={produto.nome}
                semFallback
                tratamentoFundo
              />
            </div>
          </article>
        ))}
      </div>

      <nav className="catalog-carousel-markers" aria-label="Escolher produto atualizado">
        {destaques.map((produto, indice) => (
          <button key={produto._id || produto.nome} type="button"
            aria-label={`Ir para produto ${indice + 1}: ${produto.nome}`}
            aria-current={indice === indiceAtual ? 'true' : undefined}
            onClick={() => irPara(indice)} />
        ))}
      </nav>
      <p className="visually-hidden" role="status" aria-live="polite">{anuncio}</p>
    </section>
  );
}
