import { useEffect, useState } from 'react';
import api from '../services/api';

const PROVEDORES = [
  { id: 'openai', label: 'OpenAI', descricao: 'Processamento de listas de produtos.' },
  { id: 'google', label: 'Google Gemini', descricao: 'Processamento de listas de produtos.' },
  { id: 'groq', label: 'Groq', descricao: 'Processamento de listas e classificação de imagens.' }
];

export default function ConfiguracoesChavesApi() {
  const [provedores, setProvedores] = useState([]);
  const [chaves, setChaves] = useState({});
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    const controle = new AbortController();
    api.get('/configuracoes/api-keys', { signal: controle.signal })
      .then(({ data }) => setProvedores(Array.isArray(data.providers) ? data.providers : []))
      .catch(error => {
        if (!controle.signal.aborted) {
          setErro(error.response?.data?.error || 'Não foi possível carregar o status das chaves.');
        }
      })
      .finally(() => {
        if (!controle.signal.aborted) setCarregando(false);
      });
    return () => controle.abort();
  }, []);

  const atualizarChave = (provider, value) => {
    setChaves(current => ({ ...current, [provider]: value }));
    setErro('');
    setAviso('');
  };

  const salvar = async (event, provider) => {
    event.preventDefault();
    const apiKey = chaves[provider]?.trim();
    if (!apiKey || ocupado) return;

    setOcupado(provider);
    setErro('');
    setAviso('');
    try {
      await api.put(`/configuracoes/api-keys/${provider}`, { apiKey });
      setChaves(current => ({ ...current, [provider]: '' }));
      setProvedores(current => current.map(item => item.provider === provider
        ? { ...item, configured: true, source: 'settings' }
        : item));
      setAviso(`Chave de ${PROVEDORES.find(item => item.id === provider)?.label} salva com segurança.`);
    } catch (error) {
      setErro(error.response?.data?.error || 'Não foi possível salvar a chave. Tente novamente.');
    } finally {
      setOcupado('');
    }
  };

  const remover = async provider => {
    if (ocupado || !window.confirm(`Remover a chave de ${PROVEDORES.find(item => item.id === provider)?.label}?`)) return;
    setOcupado(provider);
    setErro('');
    setAviso('');
    try {
      const { data } = await api.delete(`/configuracoes/api-keys/${provider}`);
      setProvedores(current => current.map(item => item.provider === provider ? data : item));
      setAviso('Chave cadastrada removida.');
    } catch (error) {
      setErro(error.response?.data?.error || 'Não foi possível remover a chave. Tente novamente.');
    } finally {
      setOcupado('');
    }
  };

  return <section className="trocas-box api-keys-box" aria-labelledby="api-keys-title">
    <h2 id="api-keys-title">Chaves de API para IA</h2>
    <p className="trocas-muted">
      Cadastre credenciais para usar os provedores no catálogo. As chaves são criptografadas no backend;
      nunca são exibidas de volta nem enviadas em chamadas do navegador para processamento.
    </p>
    {carregando && <p role="status" className="trocas-muted">Carregando status das chaves…</p>}
    {erro && <p className="trocas-erro" role="alert">{erro}</p>}
    {!carregando && !erro && <div className="api-keys-grid">
      {PROVEDORES.map(provider => {
        const status = provedores.find(item => item.provider === provider.id);
        const configurada = Boolean(status?.configured);
        const ambiente = status?.source === 'environment';
        return <form className="api-key-card" key={provider.id} onSubmit={event => salvar(event, provider.id)}>
          <div className="api-key-heading">
            <h3>{provider.label}</h3>
            <span className="trocas-status">{configurada
              ? (ambiente ? 'Configurada no ambiente' : 'Configurada')
              : 'Não configurada'}</span>
          </div>
          <p className="trocas-muted">{provider.descricao}</p>
          <label className="api-key-label" htmlFor={`api-key-${provider.id}`}>Chave de API
            <input id={`api-key-${provider.id}`} type="password" autoComplete="new-password"
              spellCheck={false} maxLength={512} value={chaves[provider.id] || ''}
              placeholder={configurada ? 'Digite para substituir a chave salva' : 'Cole a chave de API'}
              onChange={event => atualizarChave(provider.id, event.target.value)} />
          </label>
          <div className="api-key-actions">
            <button type="submit" className="trocas-btn" disabled={!chaves[provider.id]?.trim() || Boolean(ocupado)}>
              {ocupado === provider.id ? 'Salvando…' : 'Salvar chave'}
            </button>
            {status?.source === 'settings' && <button type="button" className="trocas-btn trocas-btn-secondary"
              disabled={Boolean(ocupado)} onClick={() => remover(provider.id)}>
              Remover
            </button>}
          </div>
        </form>;
      })}
    </div>}
    {aviso && <p className="trocas-sucesso" role="status">{aviso}</p>}
    <p className="trocas-muted api-keys-note">
      Alternativamente, o backend aceita OPENAI_API_KEY, GROQ_API_KEY, GEMINI_API_KEY ou GOOGLE_API_KEY
      como variáveis de ambiente. Uma chave cadastrada aqui tem prioridade sobre a variável correspondente.
    </p>
  </section>;
}
