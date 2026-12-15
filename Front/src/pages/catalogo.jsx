import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import SiteHeader from '../components/SiteHeader';
import Paginacao from '../components/Paginacao';
import useUrlPagination from '../hooks/useUrlPagination';
import { paginarItens } from '../hooks/usePagination';
import LogoPlacetech from '../components/logocss';
import ProdutosAtualizadosMarquee from '../components/ProdutosAtualizadosMarquee';
import './Catalogo.css';
import Carrinho from '../components/carrinho';
import FiltrosCatalogo from '../components/FiltrosCatalogo';
import { moeda, slugProduto } from '../utils/variantes';
import { BarraComparar, BotaoCompararCard } from '../components/CompararCards';
import { alternarComparacao } from '../utils/compararCards';

const IMAGEM_FALLBACK = '/LogoEscrthinny.jpg';
const SKELETONS_CATALOGO = 6;

function SkeletonProdutos() {
  return Array.from({ length: SKELETONS_CATALOGO }, (_, indice) => (
    <article className="card catalog-skeleton" key={`skeleton-${indice}`} aria-hidden="true">
      <span className="catalog-skeleton-block catalog-skeleton-badge" />
      <span className="catalog-skeleton-block catalog-skeleton-image" />
      <span className="catalog-skeleton-block catalog-skeleton-title" />
      <span className="catalog-skeleton-block catalog-skeleton-description" />
      <span className="catalog-skeleton-block catalog-skeleton-specs" />
      <span className="catalog-skeleton-block catalog-skeleton-price" />
      <span className="catalog-skeleton-block catalog-skeleton-footer" />
    </article>
  ));
}

const textoAtualizacao = atualizacao => {
  if (atualizacao?.status === 'updated' && atualizacao.updatedAt) {
    const data = new Date(atualizacao.updatedAt);
    if (Number.isFinite(data.getTime())) {
      return `Atualizado em ${new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
        timeZone: 'America/Sao_Paulo'
      }).format(data)}`;
    }
  }
  if (atualizacao?.status === 'partial') return 'Atualização parcial';
  return 'Preço ainda não atualizado';
};

const resolverUrlImagem = src => {
  const valor = String(src || '').trim();
  if (!valor) return IMAGEM_FALLBACK;

  const url = valor.startsWith('//') ? `https:${valor}` : valor;
  if (!/^https?:\/\//i.test(url)) return IMAGEM_FALLBACK;

  // URLs do Google Drive (thumbnail/uc) não têm extensão de imagem, mas são imagens válidas
  if (/^https?:\/\/drive\.google\.com\/(thumbnail|uc)(\?|$)/i.test(url)) {
    return url;
  }
  
  if (!/\.(jpeg|jpg|png|webp|gif|avif|svg)(\?.*)?$/i.test(url)) {
    return IMAGEM_FALLBACK;
  }

  return url;
};

const renderImagemProduto = (src, alt, estilo = {}) => {
  const urlInicial = resolverUrlImagem(src);

  return (
    <img
      src={urlInicial}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={{
        maxHeight: '180px',
        maxWidth: '100%',
        objectFit: 'contain',
        ...estilo
      }}
      onError={e => {
        if (e.currentTarget.getAttribute('src') !== IMAGEM_FALLBACK) {
          e.currentTarget.onerror = null;
          e.currentTarget.src = IMAGEM_FALLBACK;
        }
      }}
    />
  );
};

export default function Catalogo() {
  const [produtos, setProdutos] = useState([]);
  const [carrinhoAberto, setCarrinhoAberto] = useState(false);
  const [params, setParams] = useSearchParams();
  const [opcoes, setOpcoes] = useState({});
  const [erro, setErro] = useState('');
  const [loading, setLoading] = useState(true);
  const [menuRecolhido, setMenuRecolhido] = useState(true);
  const [menuAberto, setMenuAberto] = useState(false);
  const [comparar, setComparar] = useState({ selecionados: [], aviso: '' });
  const [mobile, setMobile] = useState(false);
  const menuRef = useRef(null);
  const botaoMenuRef = useRef(null);
  const menuEstavaAberto = useRef(false);
  const query = params.toString();
  const busca = params.get('busca') || '';
  const filtros = Object.fromEntries(params);
  const { paginaAtual, limiteAtual, alterarPagina, alterarLimite } = useUrlPagination();
  // pagina/limite vivem na URL, mas não são parâmetros da API: a busca
  // usa só os filtros, para a troca de página não refazer a requisição.
  const queryApi = useMemo(() => {
    const p = new URLSearchParams(query);
    p.delete('pagina');
    p.delete('limite');
    return p.toString();
  }, [query]);

  useEffect(() => {
    const controle = new AbortController();
    const configuracao = { params: Object.fromEntries(new URLSearchParams(queryApi)), signal: controle.signal };
    Promise.all([api.get('/produtos', configuracao), api.get('/filtros', configuracao)])
      .then(([catalogo, filtrosDisponiveis]) => {
        setProdutos(catalogo.data);
        setOpcoes(filtrosDisponiveis.data);
        setErro('');
      })
      .catch(error => { if (!controle.signal.aborted) setErro(error.response?.data?.error || 'Não foi possível carregar o catálogo. Tente novamente.'); })
      .finally(() => { if (!controle.signal.aborted) setLoading(false); });
    return () => controle.abort();
  }, [queryApi]);

  useEffect(() => {
    const mediaQuery = window.matchMedia('(max-width: 820px)');
    const atualizarLayout = event => {
      setMobile(event.matches);
      setMenuAberto(false);
    };
    atualizarLayout(mediaQuery);
    mediaQuery.addEventListener('change', atualizarLayout);
    return () => mediaQuery.removeEventListener('change', atualizarLayout);
  }, []);

  useEffect(() => {
    if (menuAberto && mobile) {
      menuEstavaAberto.current = true;
      menuRef.current?.querySelector('a, button')?.focus();
    } else if (menuEstavaAberto.current) {
      menuEstavaAberto.current = false;
      botaoMenuRef.current?.focus();
    }
  }, [menuAberto, mobile]);

  useEffect(() => {
    if (!menuAberto || !mobile) return undefined;
    const fecharComEscape = event => {
      if (event.key === 'Escape') setMenuAberto(false);
    };
    document.addEventListener('keydown', fecharComEscape);
    return () => document.removeEventListener('keydown', fecharComEscape);
  }, [menuAberto, mobile]);

  useEffect(() => {
    const alvos = [...document.querySelectorAll('.catalog-page [data-reveal]')];
    if (!alvos.length) return undefined;

    const revelarTudo = () => alvos.forEach(alvo => alvo.classList.add('is-revealed'));
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      revelarTudo();
      return undefined;
    }

    const observer = new IntersectionObserver(entradas => {
      entradas.forEach(entrada => {
        if (!entrada.isIntersecting) return;
        entrada.target.classList.add('is-revealed');
        observer.unobserve(entrada.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -24px 0px' });

    alvos.forEach(alvo => {
      alvo.classList.remove('is-revealed');
      alvo.classList.add('is-reveal-pending');
      observer.observe(alvo);
    });

    return () => observer.disconnect();
  }, [erro, loading, produtos.length, paginaAtual]);

  useEffect(() => {
    const alvos = [...document.querySelectorAll('.catalog-page [data-parallax]')];
    if (!alvos.length) return undefined;

    const movimentoReduzido = window.matchMedia('(prefers-reduced-motion: reduce)');
    let quadro = 0;
    const atualizar = () => {
      quadro = 0;
      if (movimentoReduzido.matches) {
        alvos.forEach(alvo => alvo.style.removeProperty('--parallax-offset'));
        return;
      }

      alvos.forEach(alvo => {
        const limites = alvo.getBoundingClientRect();
        const centro = limites.top + limites.height / 2;
        const intensidade = Number(alvo.dataset.parallax) || 0.04;
        const deslocamento = Math.max(-28, Math.min(28, (window.innerHeight / 2 - centro) * intensidade));
        alvo.style.setProperty('--parallax-offset', `${deslocamento.toFixed(2)}px`);
      });
    };
    const agendarAtualizacao = () => {
      if (!quadro) quadro = window.requestAnimationFrame(atualizar);
    };
    const aoAlterarPreferencia = () => {
      if (movimentoReduzido.matches && quadro) {
        window.cancelAnimationFrame(quadro);
        quadro = 0;
      }
      agendarAtualizacao();
    };

    atualizar();
    window.addEventListener('scroll', agendarAtualizacao, { passive: true });
    window.addEventListener('resize', agendarAtualizacao);
    movimentoReduzido.addEventListener('change', aoAlterarPreferencia);
    return () => {
      if (quadro) window.cancelAnimationFrame(quadro);
      window.removeEventListener('scroll', agendarAtualizacao);
      window.removeEventListener('resize', agendarAtualizacao);
      movimentoReduzido.removeEventListener('change', aoAlterarPreferencia);
    };
  }, []);

  const filtrados = produtos;
  const { itensPagina: produtosPagina } = paginarItens(filtrados, paginaAtual, limiteAtual);
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / limiteAtual));

  // Se o total filtrado encolher, volta para a última página válida
  // em vez de mostrar uma página vazia.
  useEffect(() => {
    if (paginaAtual > totalPaginas) alterarPagina(totalPaginas);
  }, [paginaAtual, totalPaginas, alterarPagina]);

  const limparFiltros = () => { if (!query) return; setLoading(true); setParams({}, { replace: true }); };
  const fecharMenu = () => setMenuAberto(false);
  const alternarComparar = produto => setComparar(atual => alternarComparacao(atual.selecionados, produto));
  const removerComparar = produtoId => setComparar(atual => ({
    selecionados: atual.selecionados.filter(s => s.produtoId !== produtoId), aviso: ''
  }));

  const atualizarFiltro = (campo, valor) => {
    const ordem = ['marca', 'categoria', 'modelo', 'cor', 'capacidade'];
    const novos = new URLSearchParams(params);
    ordem.slice(ordem.indexOf(campo) + 1).forEach(descendente => novos.delete(descendente));
    if (valor) novos.set(campo, valor); else novos.delete(campo);
    novos.delete('pagina');
    setLoading(true);
    setParams(novos, { replace: true });
  };

  const atualizarBusca = (valor) => {
    const novos = new URLSearchParams(params);
    if (valor) novos.set('busca', valor); else novos.delete('busca');
    novos.delete('pagina');
    setLoading(true);
    setParams(novos, { replace: true });
  };

  return (
    <div className="catalog-page">


      <SiteHeader onCarrinho={() => setCarrinhoAberto(true)} />

      {!loading && !erro && (
        <ProdutosAtualizadosMarquee produtos={produtos} query={query} textoAtualizacao={textoAtualizacao} />
      )}

      <main>
        <section id="catalogo" data-reveal data-parallax="0.035">
          <div className="catalog-wrap">
            <div className="section-head" data-reveal>
              <div>
                <span className="hero-badge">Catálogo Placetech</span>
                <h2>Encontre seu próximo aparelho.</h2>
              </div>
              <p>Explore modelos, relógios e acessórios. Consulte disponibilidade, variantes e data da última atualização.</p>
            </div>

            <div className="controls">
              <input
                className="search"
                value={busca}
                onChange={(e) => atualizarBusca(e.target.value)}
                aria-label="Buscar produtos e acessórios"
                placeholder="Buscar por modelo, marca ou acessório..."
              />

              <FiltrosCatalogo filtros={filtros} opcoes={opcoes} onChange={atualizarFiltro} onLimpar={limparFiltros} />
            </div>

            {erro && <p className="variant-status" role="alert">{erro}</p>}
            {loading && !erro && <p className="variant-status" role="status">Carregando modelos...</p>}
            <div className="grid" aria-busy={loading}>
            {loading && !erro && <SkeletonProdutos />}
              {!loading && !erro && filtrados.length > 0 ? produtosPagina.map((prod) => {
                const precoExib = prod.precoAPartir;
                const badge = prod.categoria || 'Destaque';
                const specs = [
                  prod.marca,
                  `${prod.cores.length} cor(es)`,
                  prod.capacidades.join(' · ')
                ].filter(Boolean);
                const detalhe = `/produto/${slugProduto(prod)}${query ? `?${query}` : ''}`;
                const naComparacao = comparar.selecionados.some(s => s.produtoId === prod._id);

                return (
                  <article className={`card${naComparacao ? ' is-comparando' : ''}`} key={prod._id || prod.nome} data-reveal>
                    <span className="badge">{badge}</span>
                    <Link to={detalhe} className="variant-card-link" aria-label={`Ver variantes de ${prod.nome}`}>
                    <div className="img-wrap">
                      {renderImagemProduto(prod.variants?.flatMap(variante => variante.imagens || [])[0] || prod.imagem || prod.galeria?.[0],
                        prod.nome, { height: '180px', width: '100%' })}
                    </div>
                    <h3>{prod.nome}</h3>
                    </Link>
                    <span className="family">{prod.descricao || 'Produto selecionado com garantia e suporte'}</span>
                    <div className="specs">
                      {specs.slice(0, 3).map((item, idx) => (
                        <span key={`${prod._id || prod.nome}-${idx}`}>{item}</span>
                      ))}
                    </div>
                    <div className="price-box">
                      <div>
                        <strong>A partir de</strong>
                        <div className="valor">{moeda(precoExib)}</div>
                      </div>
                      <div className="parcelas">até 10x</div>
                    </div>

                    <BotaoCompararCard produto={prod} selecionado={naComparacao} onAlternar={alternarComparar} />

                    <div className="card-foot">
                      <span className="availability">
                        <b>{prod.sobEncomenda ? 'Sob encomenda' : 'Disponível em estoque'}</b>
                        <span className={`ifonte-status ifonte-status--${prod.ifonteAtualizacao?.status || 'not_updated'}`}>
                          {textoAtualizacao(prod.ifonteAtualizacao)}
                        </span>
                      </span>
                      <Link className="ask" to={detalhe}>Escolher →</Link>
                    </div>
                  </article>
                );
              }) : null}
            </div>

            {!loading && !erro && filtrados.length > 0 && (
              <Paginacao
                total={filtrados.length}
                paginaAtual={paginaAtual}
                limiteAtual={limiteAtual}
                onChangePagina={alterarPagina}
                onChangeLimite={alterarLimite}
              />
            )}

            {!loading && !erro && filtrados.length === 0 && (
              <div className="empty" role="status">
                <p>{query ? 'Nenhum aparelho encontrado. Tente outro termo ou ajuste os filtros.' : 'Nenhum aparelho disponível no momento.'}</p>
                {query && <button className="variant-clear" onClick={limparFiltros}>Limpar busca e filtros</button>}
              </div>
            )}
          </div>
        </section>

        <section className="why" id="vantagens" data-reveal data-parallax="0.045">
          <div className="catalog-wrap">
            <div className="section-head" data-reveal>
              <div>
                <span className="hero-badge">Compra segura</span>
                <h2>Mais que um aparelho.</h2>
              </div>
              <p>Uma experiência de compra com orientação técnica do primeiro contato ao pós-venda.</p>
            </div>

            <div className="benefits" data-reveal>
              <div className="benefit" data-reveal><b>Procedência</b><span>Produtos selecionados e informações transparentes.</span></div>
              <div className="benefit" data-reveal><b>Garantia</b><span>Segurança e suporte especializado após a compra.</span></div>
              <div className="benefit" data-reveal><b>Atendimento humano</b><span>Recomendação conforme seu uso e investimento.</span></div>
              <div className="benefit" data-reveal><b>Entrega nacional</b><span>Logística para atender clientes em todo o Brasil.</span></div>
            </div>
          </div>
        </section>

        <section id="contato" data-reveal>
          <div className="catalog-wrap">
            <div className="cta-panel" data-reveal>
              <div>
                <h2>Qual modelo combina com você?</h2>
                <p>Fale com nossa equipe e receba uma recomendação personalizada, com condição atualizada e disponibilidade em tempo real.</p>
              </div>
              <a className="secondary" href="tel:+551938983284">Ligar para especialista →</a>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="foot">
          <div>
            <a className="brand" href="#" aria-label="PlaceTech, início">
              <LogoPlacetech altura="42px" tema="escuro" />
            </a>
            <small>Soluções em Tecnologia · Lindóia — SP</small>
          </div>

          <div className="contact">(19) 3898-3284 · @placetechh<br />contato@placetech.com.br · www.placetech.com.br</div>
        </div>
      </footer>

      {mobile && menuAberto && (
        <button type="button" className="catalog-menu-backdrop" onClick={fecharMenu} aria-label="Fechar menu do catálogo" />
      )}
      <nav
        ref={menuRef}
        id="catalog-side-nav"
        className={`catalog-side-nav${menuRecolhido && !mobile ? ' is-collapsed' : ''}${mobile ? ' is-mobile' : ''}${menuAberto ? ' is-open' : ''}`}
        aria-label="Navegação do catálogo"
        inert={mobile && !menuAberto ? true : undefined}
        onKeyDown={event => {
          if (event.key === 'Escape') setMenuAberto(false);
        }}
      >
        {!mobile && (
          <button type="button" className="catalog-side-toggle" onClick={() => setMenuRecolhido(value => !value)}
            aria-expanded={!menuRecolhido} aria-controls="catalog-side-links">
            <span aria-hidden="true">{menuRecolhido ? '⇥' : '⇤'}</span>
            <span className="catalog-side-label">{menuRecolhido ? 'Expandir menu' : 'Recolher menu'}</span>
          </button>
        )}
        {mobile && <button type="button" className="catalog-side-close" onClick={fecharMenu}>Fechar menu</button>}
        <div id="catalog-side-links" className="catalog-side-links">
          <a href="#catalogo" aria-label="Busca e produtos" onClick={fecharMenu}><span aria-hidden="true">⌕</span><span className="catalog-side-label">Produtos</span></a>
          <button type="button" aria-label="Abrir carrinho" onClick={() => { setCarrinhoAberto(true); fecharMenu(); }}><span aria-hidden="true">▣</span><span className="catalog-side-label">Carrinho</span></button>
          <Link to="/comparar" aria-label="Comparar aparelhos" onClick={fecharMenu}><span aria-hidden="true">⇄</span><span className="catalog-side-label">Comparar</span></Link>
          <Link to="/troca" aria-label="Trocar aparelho" onClick={fecharMenu}><span aria-hidden="true">↻</span><span className="catalog-side-label">Troca</span></Link>
          <a href="#vantagens" aria-label="Vantagens" onClick={fecharMenu}><span aria-hidden="true">✦</span><span className="catalog-side-label">Vantagens</span></a>
          <a href="#contato" aria-label="Contato" onClick={fecharMenu}><span aria-hidden="true">☎</span><span className="catalog-side-label">Contato</span></a>
        </div>
      </nav>
      {mobile && (
        <button
          ref={botaoMenuRef}
          type="button"
          className="catalog-menu-trigger"
          aria-expanded={menuAberto}
          aria-controls="catalog-side-nav"
          onClick={() => setMenuAberto(value => !value)}
        >
          <span aria-hidden="true">{menuAberto ? '×' : '☰'}</span>
          <span className="visually-hidden">{menuAberto ? 'Fechar menu do catálogo' : 'Abrir menu do catálogo'}</span>
        </button>
      )}
      <BarraComparar
        selecionados={comparar.selecionados}
        aviso={comparar.aviso}
        onRemover={removerComparar}
        onLimpar={() => setComparar({ selecionados: [], aviso: '' })}
      />
      <Carrinho aberto={carrinhoAberto} fechar={() => setCarrinhoAberto(false)} />
    </div>
  );
}
