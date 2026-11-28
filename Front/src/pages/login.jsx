import { useState } from 'react';
import { useAuth } from '../context/auth';

export default function Login() {
  const { entrar } = useAuth();
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);

  const enviar = async (event) => {
    event.preventDefault();
    setErro('');
    setCarregando(true);
    try {
      await entrar(usuario, senha);
    } catch (error) {
      setErro(error.response?.data?.error || 'Não foi possível entrar');
    } finally {
      setCarregando(false);
    }
  };

  return (
    <main className="pt-login" style={{
      minHeight: '100vh',
      display: 'grid',
      placeItems: 'center',
      background: 'radial-gradient(circle at top, rgba(245,158,11,0.1), transparent 32%), var(--bg-base)',
      padding: 24
    }}>
      <form onSubmit={enviar} style={{
        width: '100%',
        maxWidth: 430,
        background: 'var(--bg-surface)',
        padding: 32,
        borderRadius: 20,
        boxShadow: 'var(--e2)',
        border: '1px solid var(--border)'
      }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{
            width: 52, height: 52, borderRadius: 16,
            background: 'var(--brand)',
            color: 'var(--text-on-brand)', fontWeight: 900, fontSize: 24,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 16px 30px rgba(245,165,36,0.25)', marginBottom: 12
          }}>P</div>
          <h1 style={{ fontSize: 28, marginBottom: 8, color: 'var(--text-primary)', fontWeight: 800 }}>Área administrativa</h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>Entre para gerenciar sua loja.</p>
        </div>
        {erro && <p role="alert" style={{ color: 'var(--text-primary)', background: '#fff7ed', border: '1px solid rgba(217,119,6,0.22)', padding: '10px 12px', borderRadius: '10px', marginBottom: 16 }}>{erro}</p>}
        <label style={{ display: 'block', marginBottom: 16, color: 'var(--text-secondary)', fontWeight: 600 }}>
          Usuário
          <input required value={usuario} onChange={(event) => setUsuario(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 8, padding: '12px 14px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg-surface-2)', color: 'var(--text-primary)', outline: 'none' }} />
        </label>
        <label style={{ display: 'block', marginBottom: 24, color: 'var(--text-secondary)', fontWeight: 600 }}>
          Senha
          <input required type="password" value={senha} onChange={(event) => setSenha(event.target.value)} style={{ display: 'block', width: '100%', marginTop: 8, padding: '12px 14px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg-surface-2)', color: 'var(--text-primary)', outline: 'none' }} />
        </label>
        <button type="submit" disabled={carregando} style={{ width: '100%', padding: '14px 16px', background: 'var(--brand)', color: 'var(--text-on-brand)', border: 0, borderRadius: 12, fontWeight: 800, cursor: 'pointer', boxShadow: '0 18px 36px rgba(245,165,36,0.18)' }}>
          {carregando ? 'Entrando...' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
