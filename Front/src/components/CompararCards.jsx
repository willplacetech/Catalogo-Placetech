import { Link } from 'react-router-dom';
import { LIMITE_COMPARAR, itemComparacao, urlCompararCompra } from '../utils/compararCards';

export function BotaoCompararCard({ produto, selecionado, onAlternar }) {
  const disponivel = Boolean(itemComparacao(produto));
  return (
    <button
      type="button"
      className={`compare-toggle${selecionado ? ' is-selected' : ''}`}
      aria-pressed={selecionado}
      disabled={!disponivel}
      aria-label={selecionado ? `Remover ${produto.nome} da comparação` : `Comparar ${produto.nome}`}
      onClick={() => onAlternar(produto)}
    >
      <span aria-hidden="true">{selecionado ? '✓' : '⇄'}</span>
      {selecionado ? 'Na comparação' : 'Comparar'}
    </button>
  );
}

export function BarraComparar({ selecionados, aviso, onRemover, onLimpar }) {
  if (!selecionados.length) return null;
  const pronto = selecionados.length === LIMITE_COMPARAR;
  return (
    <div className="compare-bar" role="region" aria-label="Aparelhos selecionados para comparar">
      <ul className="compare-bar-itens">
        {selecionados.map(item => (
          <li key={item.produtoId}>
            {item.imagem && (
              <img src={item.imagem} alt="" onError={e => { e.currentTarget.remove(); }} />
            )}
            <span>{item.nome}</span>
            <button
              type="button"
              aria-label={`Remover ${item.nome} da comparação`}
              onClick={() => onRemover(item.produtoId)}
            >
              ×
            </button>
          </li>
        ))}
        {!pronto && <li className="compare-bar-vazio">Selecione mais 1 aparelho</li>}
      </ul>
      {aviso && <p className="compare-bar-aviso" role="status">{aviso}</p>}
      <div className="compare-bar-acoes">
        <button type="button" className="compare-bar-limpar" onClick={onLimpar}>Limpar</button>
        {pronto
          ? <Link className="compare-bar-agora" to={urlCompararCompra(selecionados)}>Comparar agora →</Link>
          : <button type="button" className="compare-bar-agora" disabled>Comparar agora</button>}
      </div>
    </div>
  );
}
