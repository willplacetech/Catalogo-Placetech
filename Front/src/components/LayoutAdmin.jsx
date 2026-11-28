import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/auth';
import { useTrocasAdmin } from '../context/trocasAdmin';
import {
  HomeIcon, ShoppingBagIcon, DocumentTextIcon, Cog6ToothIcon,
  ChartBarIcon, ArrowDownTrayIcon, ArrowTopRightOnSquareIcon,
  Bars3Icon, XMarkIcon, ArrowRightStartOnRectangleIcon, ArrowsRightLeftIcon
} from '@heroicons/react/24/outline';

const MENU = [
  { path: '',         icon: HomeIcon,           label: 'Dashboard',   desc: 'Visão geral' },
  { path: 'produtos', icon: ShoppingBagIcon,    label: 'Produtos',    desc: 'Gerenciar itens' },
  { path: 'importar', icon: ArrowDownTrayIcon,  label: 'Novo Produto',desc: 'Adicionar produto' },
  { path: 'pedidos',  icon: DocumentTextIcon,   label: 'Pedidos',     desc: 'Acompanhar vendas' },
  { path: 'trocas', icon: ArrowsRightLeftIcon, label: 'Trocas', desc: 'Avaliar aparelhos' },
  { path: 'configuracoes', icon: Cog6ToothIcon, label: 'Configurações', desc: 'Configurar a troca' },
  { path: 'relatorios',icon: ChartBarIcon,      label: 'Relatórios',  desc: 'Dados gerenciais' },
];

export default function LayoutAdmin({ children, loading = false, titulo = '', subtitulo = '', contentMaxWidth = '1240px' }) {
  const location = useLocation();
  const [menuAberto, setMenuAberto] = useState(false);
  const { sair } = useAuth();
  const trocasAdmin = useTrocasAdmin();
  const labelMenu = item => item.path === 'trocas' ? `Trocas (${trocasAdmin?.pendentes ?? 0})` : item.label;

  const caminhoAtual = location.pathname.replace('/loja', '').replace(/^\//, '') || '';
  const isAtivo = (p) => caminhoAtual === p || p && caminhoAtual.startsWith(`${p}/`);

  return (
    <div className="admin-shell" style={{ minHeight: '100vh', background: 'radial-gradient(circle at top, rgba(245,165,36,0.12), transparent 35%), var(--bg-surface)', fontFamily: 'var(--sans)' }}>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap" rel="stylesheet" />
      <style>{`
        * { box-sizing: border-box; }
        svg { max-width: none !important; max-height: none !important; }

        /* SIDEBAR */
        .sidebar {
          width: 260px;
          min-height: 100vh;
          background: linear-gradient(180deg, var(--bg-base) 0%, var(--bg-surface-2) 100%);
          position: fixed;
          top: 0;
          left: 0;
          z-index: 100;
          display: flex;
          flex-direction: column;
          border-right: 1px solid var(--border);
          box-shadow: 16px 0 40px rgba(41,37,36,0.08);
        }
        .sidebar-logo {
          padding: 24px 20px 20px;
          border-bottom: 1px solid var(--border);
          background: rgba(255,254,250,0.7);
        }
        .sidebar-nav { flex: 1; padding: 18px 12px; display: flex; flex-direction: column; gap: 6px; }
        .sidebar-footer { padding: 16px 12px; border-top: 1px solid var(--border); }

        .nav-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 14px;
          border-radius: 12px;
          text-decoration: none;
          color: var(--text-secondary);
          transition: all 0.2s ease;
          cursor: pointer;
          border: 1px solid transparent;
          background: transparent;
          width: 100%;
          text-align: left;
        }
        .nav-item:hover {
          background: var(--bg-surface-2);
          color: var(--text-primary);
          border-color: var(--border);
        }
        .nav-item.ativo {
          background: var(--brand);
          color: var(--text-on-brand);
          font-weight: 700;
          box-shadow: 0 12px 24px rgba(245,165,36,0.18);
        }
        .nav-item.ativo .nav-desc { color: rgba(31,26,16,0.68); }
        .nav-icon-wrap { width: 22px; height: 22px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .nav-label { font-size: 14px; font-weight: 600; line-height: 1.2; }
        .nav-desc { font-size: 11px; opacity: 0.6; line-height: 1; margin-top: 2px; }

        /* CONTEÚDO */
        .main-content { margin-left: 260px; min-height: 100vh; background: var(--bg-base); }

        /* TOPBAR */
        .topbar {
          background: rgba(255,254,250,0.92);
          border-bottom: 1px solid var(--border);
          padding: 0 32px;
          height: 72px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          position: sticky;
          top: 0;
          z-index: 50;
          backdrop-filter: blur(10px);
          box-shadow: 0 8px 24px rgba(41,37,36,0.06);
        }
        .topbar-title { font-size: 18px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.03em; }
        .topbar-sub { font-size: 13px; color: var(--text-secondary); margin-top: 1px; }

        /* CARDS */
        .card-admin {
          background: var(--bg-surface);
          border-radius: 18px;
          border: 1px solid var(--border);
          box-shadow: var(--e1);
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .card-admin:hover {
          transform: translateY(-1px);
          box-shadow: 0 18px 40px rgba(245,165,36,0.06), 0 2px 8px rgba(0,0,0,0.12);
        }

        /* MOBILE */
        @media (max-width: 768px) {
          .sidebar { display: none; }
          .main-content { margin-left: 0; }
          .topbar { padding: 0 16px; }
          .mobile-menu-btn { display: inline-flex !important; }
          .main-content > main { padding: 20px 14px !important; }
        }
        .mobile-sidebar {
          position: fixed;
          inset: 0;
          z-index: 200;
          display: flex;
        }
        .mobile-sidebar-overlay {
          position: absolute;
          inset: 0;
          background: rgba(0,0,0,0.7);
          backdrop-filter: blur(3px);
        }
        .mobile-sidebar-panel {
          position: relative;
          width: 280px;
          background: linear-gradient(180deg, var(--bg-base) 0%, var(--bg-surface-2) 100%);
          display: flex;
          flex-direction: column;
          z-index: 1;
        }

        /* BADGE */
        .badge-status {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 3px 10px;
          border-radius: 20px;
          font-size: 12px;
          font-weight: 500;
        }
      `}</style>

      {/* ========== SIDEBAR DESKTOP ========== */}
      <aside className="sidebar">
        <div className="sidebar-logo">
          <Link to="/loja" style={{ textDecoration: 'none' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '36px', height: '36px',
                background: 'var(--bg-surface-2)',
                borderRadius: '12px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontWeight: 900, fontSize: '16px', color: 'var(--text-primary)',
                boxShadow: '0 12px 24px rgba(245,165,36,0.22)'
              }}>P</div>
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1.2 }}>Placetech</div>
                <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)', lineHeight: 1 }}>Painel Admin</div>
              </div>
            </div>
          </Link>
        </div>

        <nav className="sidebar-nav">
          {MENU.map(item => {
            const Icone = item.icon;
            const ativo = isAtivo(item.path);
            return (
              <Link key={item.path} to={`/loja/${item.path}`} className={`nav-item ${ativo ? 'ativo' : ''}`}>
                <div className="nav-icon-wrap">
                  <Icone style={{ width: '18px', height: '18px' }} />
                </div>
                <div>
                  <div className="nav-label">{labelMenu(item)}</div>
                  <div className="nav-desc">{item.desc}</div>
                </div>
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <a href="/" target="_blank" className="nav-item" style={{ marginBottom: '6px' }}>
            <div className="nav-icon-wrap">
              <ArrowTopRightOnSquareIcon style={{ width: '18px', height: '18px' }} />
            </div>
            <div className="nav-label">Ver Catálogo</div>
          </a>
          <button onClick={sair} className="nav-item" style={{ color: 'var(--text-secondary)' }}>
            <div className="nav-icon-wrap">
              <ArrowRightStartOnRectangleIcon style={{ width: '18px', height: '18px' }} />
            </div>
            <div className="nav-label">Sair</div>
          </button>
        </div>
      </aside>

      {/* ========== MENU MOBILE ========== */}
      {menuAberto && (
        <div className="mobile-sidebar">
          <div className="mobile-sidebar-overlay" onClick={() => setMenuAberto(false)} />
          <div className="mobile-sidebar-panel">
            <div className="sidebar-logo" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '16px', fontWeight: 700, color: 'white' }}>Placetech Admin</span>
              <button aria-label="Fechar menu" onClick={() => setMenuAberto(false)} style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer' }}>
                <XMarkIcon style={{ width: '22px', height: '22px' }} />
              </button>
            </div>
            <nav className="sidebar-nav">
              {MENU.map(item => {
                const Icone = item.icon;
                return (
                  <Link key={item.path} to={`/loja/${item.path}`} onClick={() => setMenuAberto(false)}
                    className={`nav-item ${isAtivo(item.path) ? 'ativo' : ''}`}>
                    <div className="nav-icon-wrap"><Icone style={{ width: '18px', height: '18px' }} /></div>
                    <div className="nav-label">{labelMenu(item)}</div>
                  </Link>
                );
              })}
            </nav>
            <div className="sidebar-footer">
              <button onClick={sair} className="nav-item" style={{ color: 'var(--text-secondary)' }}>
                <div className="nav-icon-wrap"><ArrowRightStartOnRectangleIcon style={{ width: '18px', height: '18px' }} /></div>
                <div className="nav-label">Sair</div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========== CONTEÚDO PRINCIPAL ========== */}
      <div className="main-content">
        {/* TOPBAR */}
        <header className="topbar">
          <div>
            <div className="topbar-title">{titulo || 'Painel'}</div>
            {subtitulo && <div className="topbar-sub">{subtitulo}</div>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <a href="/" target="_blank" style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              padding: '9px 16px', background: 'var(--brand)',               color: 'var(--text-on-brand)',
              borderRadius: '10px', fontWeight: 800, fontSize: '13px', textDecoration: 'none',
              transition: 'all 0.15s', boxShadow: '0 12px 22px rgba(245,165,36,0.17)'
            }}>
              <ArrowTopRightOnSquareIcon style={{ width: '15px', height: '15px' }} />
              Ver Loja
            </a>
            {/* Botão mobile */}
            <button aria-label="Abrir menu" aria-expanded={menuAberto} onClick={() => setMenuAberto(true)} style={{
              display: 'none', background: 'var(--bg-surface)', border: 'none', borderRadius: '8px',
              padding: '8px', cursor: 'pointer'
            }} className="mobile-menu-btn">
              <Bars3Icon style={{ width: '20px', height: '20px' }} />
            </button>
          </div>
        </header>

        {/* CONTEÚDO */}
        <main style={{ padding: '32px 24px', maxWidth: `min(${contentMaxWidth}, 1240px)`, width: '100%', margin: '0 auto' }}>
          {loading ? (
            <div style={{
              background: 'var(--bg-surface)', borderRadius: '16px', padding: '80px',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px',
              boxShadow: '0 1px 4px rgba(0,0,0,0.06)'
            }}>
              <div style={{
                width: '44px', height: '44px',
                border: '3px solid var(--text-primary)',
                borderTopColor: 'var(--brand)',
                borderRadius: '50%',
                animation: 'spin 0.8s linear infinite'
              }} />
              <p style={{ color: 'var(--text-secondary)', margin: 0, fontWeight: 500 }}>Carregando dados...</p>
              <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
            </div>
          ) : children}
        </main>
      </div>
    </div>
  );
}
