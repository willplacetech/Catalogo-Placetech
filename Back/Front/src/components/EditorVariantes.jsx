import { useState } from 'react';
import api from '../services/api';
import './Variantes.css';

const ROTULOS_IFONTE = {
  not_checked: 'Não verificado',
  updated: 'Atualizado',
  not_found: 'Não encontrado',
  ambiguous: 'Ambíguo',
  pending_review: 'Aguardando revisão',
  error: 'Falha na consulta'
};

const formatarData = valor => {
  if (!valor || !Number.isFinite(new Date(valor).getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo'
  }).format(new Date(valor));
};

const precoFinal = variante => Number(variante.precoCusto) > 0 && variante.margem !== ''
  ? Number((Number(variante.precoCusto) + Number(variante.margem || 0)).toFixed(2))
  : Number(variante.preco);

export default function EditorVariantes({ produto, onClose, onSalvo }) {
  const [form, setForm] = useState(() => ({
    ...produto,
    variants: produto.variants.map(v => ({
      ...v,
      margem: v.margem ?? (Number(v.precoCusto) > 0 ? Number((Number(v.preco) - Number(v.precoCusto)).toFixed(2)) : '')
    }))
  }));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const alterar = (indice, campo, valor) => setForm(atual => ({ ...atual, variants: atual.variants.map((v, i) => i === indice ? { ...v, [campo]: valor } : v) }));

  const salvar = async event => {
    event.preventDefault();
    setSalvando(true);
    setErro('');
    try {
      await api.put(`/produtos/${produto._id}`, {
        nome: form.nome, marca: form.marca, categoria: form.categoria, specs: form.specs,
        descricao: form.descricao, disponivel: form.disponivel,
        variants: form.variants.map(v => ({ ...v, imagens: (v.imagens || []).map(src => src.trim()).filter(Boolean), preco: Number(v.preco),
          precoCusto: v.precoCusto ? Number(v.precoCusto) : undefined,
          margem: v.margem === '' || v.margem === undefined ? undefined : Number(v.margem),
          estoque: v.estoque === null || v.estoque === '' ? null : Number(v.estoque) }))
      });
      onSalvo();
    } catch (error) { setErro(error.response?.data?.error || 'Não foi possível salvar as variantes.'); }
    finally { setSalvando(false); }
  };

  return <form className="variant-editor" onSubmit={salvar}>
    <h3>Editar {produto.nome} · {form.variants.length} variantes</h3>
    <p>Estoque vazio indica venda sob encomenda. Zero indica indisponibilidade.</p>
    <div className="variant-editor-row">
      <label>Modelo<input required value={form.nome} onChange={e => setForm({ ...form, nome: e.target.value })} /></label>
      <label>Marca<input required value={form.marca || ''} onChange={e => setForm({ ...form, marca: e.target.value })} /></label>
      <label>Categoria<select value={form.categoria} onChange={e => setForm({ ...form, categoria: e.target.value })} style={{ padding: 12, borderRadius: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)' }}>{['Lacrado', 'CPO', 'Watch'].map(c => <option key={c}>{c}</option>)}</select></label>
    </div>
    <div className="variant-editor-row">
      {[['tela', 'Tela'], ['chip', 'Chip'], ['camera', 'Câmera'], ['bateria', 'Bateria']].map(([campo, label]) => <label key={campo}>{label}<input value={form.specs?.[campo] || ''} onChange={e => setForm({ ...form, specs: { ...form.specs, [campo]: e.target.value } })} /></label>)}
    </div>
    <label>Conectividade 5G<select value={form.specs?.['5g'] === true ? 'sim' : form.specs?.['5g'] === false ? 'nao' : ''}
      onChange={e => setForm({ ...form, specs: { ...form.specs, '5g': e.target.value === '' ? null : e.target.value === 'sim' } })}
      style={{ padding: 12, borderRadius: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)' }}>
      <option value="">Não informado</option><option value="sim">Sim</option><option value="nao">Não</option>
    </select></label>
    {form.variants.map((v, indice) => <div className="variant-editor-row" key={v._id}>
      <label>Cor<input required value={v.cor} onChange={e => alterar(indice, 'cor', e.target.value)} /></label>
      <label>Capacidade<input required value={v.capacidade} onChange={e => alterar(indice, 'capacidade', e.target.value)} /></label>
      <label>SKU<input required value={v.sku} onChange={e => alterar(indice, 'sku', e.target.value)} /></label>
      <label>Custo (R$)<input type="number" min="0.01" step="0.01" value={v.precoCusto ?? ''} onChange={e => alterar(indice, 'precoCusto', e.target.value)} /></label>
      <label>Margem fixa (R$)<input type="number" step="0.01" value={v.margem ?? ''} disabled={!v.precoCusto} required={Boolean(v.precoCusto)} aria-describedby={`margem-variante-${v._id}-ajuda`} onChange={e => alterar(indice, 'margem', e.target.value)} /></label>
      <p id={`margem-variante-${v._id}-ajuda`} style={{ margin: 0 }}>Venda final calculada: R$ {precoFinal(v).toFixed(2).replace('.', ',')}</p>
      <label>Estoque / sob encomenda<input type="number" min="0" step="1" placeholder="Sob encomenda" value={v.estoque ?? ''} onChange={e => alterar(indice, 'estoque', e.target.value)} /></label>
      <label>Disponível<input type="checkbox" checked={v.disponivel !== false} onChange={e => alterar(indice, 'disponivel', e.target.checked)} style={{ width: 20 }} /></label>
      <label style={{ flexBasis: '100%' }}>Imagens (uma URL por linha)<textarea value={(v.imagens || []).join('\n')} onChange={e => alterar(indice, 'imagens', e.target.value.split('\n'))} style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)', padding: 12, borderRadius: 12 }} /></label>
      <div className="variant-sync-status" aria-label={`Estado iFonte da variante ${v.cor}, ${v.capacidade}`}>
        <strong>iFonte: {ROTULOS_IFONTE[v.ifonteSync?.status] || 'Não verificado'}</strong>
        <span>Última tentativa: {formatarData(v.ifonteSync?.lastAttemptAt)}</span>
        <span>Última confirmação: {formatarData(v.ifonteSync?.confirmedAt)}</span>
        {v.ifonteSync?.message && <span>{v.ifonteSync.message}</span>}
        {v.ifonteSync?.offerUrl && <a href={v.ifonteSync.offerUrl} target="_blank" rel="noreferrer">Abrir consulta pública</a>}
      </div>
    </div>)}
    <label><input type="checkbox" checked={form.disponivel !== false} onChange={e => setForm({ ...form, disponivel: e.target.checked })} /> Modelo disponível no catálogo</label>
    {erro && <p className="variant-error" role="alert">{erro}</p>}
    <div className="variant-options" style={{ marginTop: 20 }}><button type="button" className="variant-clear" disabled={salvando} onClick={onClose}>Cancelar</button><button type="submit" className="variant-clear" disabled={salvando}>{salvando ? 'Salvando...' : 'Salvar variantes'}</button></div>
  </form>;
}
