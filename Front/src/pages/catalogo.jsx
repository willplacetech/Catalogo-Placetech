import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import SiteHeader from '../components/SiteHeader';
import CarrosselDestaques from '../components/CarrosselDestaques';
import './Catalogo.css';
import Carrinho from '../components/carrinho';
import FiltrosCatalogo from '../components/FiltrosCatalogo';
import { moeda } from '../utils/variantes';

const IMAGEM_FALLBACK = '/LogoEscrthinny.jpg';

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
  const [menuRecolhido, setMenuRecolhido] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [mobile, setMobile] = useState(false);
  const menuRef = useRef(null);
  const botaoMenuRef = useRef(null);
  const menuEstavaAberto = useRef(false);
  const query = params.toString();
  const busca = params.get('busca') || '';
  const filtros = Object.fromEntries(params);

  useEffect(() => {
    const controle = new AbortController();
    const configuracao = { params: Object.fromEntries(new URLSearchParams(query)), signal: controle.signal };
    Promise.all([api.get('/produtos', configuracao), api.get('/filtros', configuracao)])
      .then(([catalogo, filtrosDisponiveis]) => {
        setProdutos(catalogo.data);
        setOpcoes(filtrosDisponiveis.data);
        setErro('');
      })
      .catch(error => { if (!controle.signal.aborted) setErro(error.response?.data?.error || 'Não foi possível carregar o catálogo. Tente novamente.'); })
      .finally(() => { if (!controle.signal.aborted) setLoading(false); });
    return () => controle.abort();
  }, [query]);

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

  const filtrados = produtos;
  const limparFiltros = () => { if (!query) return; setLoading(true); setParams({}, { replace: true }); };
  const fecharMenu = () => setMenuAberto(false);

  const atualizarFiltro = (campo, valor) => {
    const ordem = ['marca', 'categoria', 'modelo', 'cor', 'capacidade'];
    const novos = new URLSearchParams(params);
    ordem.slice(ordem.indexOf(campo) + 1).forEach(descendente => novos.delete(descendente));
    if (valor) novos.set(campo, valor); else novos.delete(campo);
    setLoading(true);
    setParams(novos, { replace: true });
  };

  const atualizarBusca = (valor) => {
    const novos = new URLSearchParams(params);
    if (valor) novos.set('busca', valor); else novos.delete('busca');
    setLoading(true);
    setParams(novos, { replace: true });
  };

  return (
    <div className="catalog-page">


      <SiteHeader onCarrinho={() => setCarrinhoAberto(true)} />

      <main>
        <section className="hero">
          <div className="wrap">
            <div className="hero-inner">
              <span className="hero-badge">Seleção premium</span>
              <h1>Tecnologia à altura das suas escolhas.</h1>
              <p>Apple, Xiaomi, Garmin e outras linhas selecionadas, com procedência e atendimento Placetech.</p>

              <div className="actions">
                <a className="primary" href="#catalogo">Explorar aparelhos</a>
                <Link className="secondary" to="/troca">Trocar meu aparelho</Link>
                <Link className="secondary" to="/comparar">Comparar aparelhos</Link>
              </div>

              <div className="trust">
                <span><i></i>Atendimento especializado</span>
                <span><i></i>Envio nacional</span>
                <span><i></i>Garantia e suporte</span>
              </div>

            </div>
          </div>
        </section>

        {!loading && !erro && (
          <div className="catalog-wrap catalog-recent-wrap">
            <CarrosselDestaques produtos={produtos} query={query} renderImagemProduto={renderImagemProduto} textoAtualizacao={textoAtualizacao} />
          </div>
        )}

        <section id="catalogo">
          <div className="catalog-wrap">
            <div className="section-head">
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
                aria-label="Buscar aparelho"
                placeholder="Buscar por modelo, linha ou memória..."
              />

              <FiltrosCatalogo filtros={filtros} opcoes={opcoes} onChange={atualizarFiltro} onLimpar={limparFiltros} />
            </div>

            {(loading || erro) && <p className="variant-status" role="status">{erro || 'Carregando modelos...'}</p>}
            <div className="grid">
              {!loading && !erro && filtrados.length > 0 ? filtrados.map((prod) => {
                const precoExib = prod.precoAPartir;
                const badge = prod.categoria || 'Destaque';
                const specs = [
                  prod.marca,
                  `${prod.cores.length} cor(es)`,
                  prod.capacidades.join(' · ')
                ].filter(Boolean);
                const detalhe = `/produto/${prod._id}${query ? `?${query}` : ''}`;

                return (
                  <article className="card" key={prod._id || prod.nome}>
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

            {!loading && !erro && filtrados.length === 0 && (
              <div className="empty" role="status">
                <p>{query ? 'Nenhum aparelho encontrado. Tente outro termo ou ajuste os filtros.' : 'Nenhum aparelho disponível no momento.'}</p>
                {query && <button className="variant-clear" onClick={limparFiltros}>Limpar busca e filtros</button>}
              </div>
            )}
          </div>
        </section>

        <section className="why" id="vantagens">
          <div className="catalog-wrap">
            <div className="section-head">
              <div>
                <span className="hero-badge">Compra segura</span>
                <h2>Mais que um aparelho.</h2>
              </div>
              <p>Uma experiência de compra com orientação técnica do primeiro contato ao pós-venda.</p>
            </div>

            <div className="benefits">
              <div className="benefit"><b>Procedência</b><span>Produtos selecionados e informações transparentes.</span></div>
              <div className="benefit"><b>Garantia</b><span>Segurança e suporte especializado após a compra.</span></div>
              <div className="benefit"><b>Atendimento humano</b><span>Recomendação conforme seu uso e investimento.</span></div>
              <div className="benefit"><b>Entrega nacional</b><span>Logística para atender clientes em todo o Brasil.</span></div>
            </div>
          </div>
        </section>

        <section id="contato">
          <div className="catalog-wrap">
            <div className="cta-panel">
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
            <a className="brand" href="#">
              <span className="mark" />
              <span><em>place</em>tech</span>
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
      <Carrinho aberto={carrinhoAberto} fechar={() => setCarrinhoAberto(false)} />
    </div>
  );
}
