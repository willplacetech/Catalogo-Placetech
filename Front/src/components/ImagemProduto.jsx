import './ImagemProduto.css';

const IMAGEM_FALLBACK = '/LogoEscrthinny.jpg';

export default function ImagemProduto({ src, alt, semFallback = false, tratamentoFundo = false, ...props }) {
  if (semFallback && !src) return null;

  const imagem = (
    <img {...props} src={src || IMAGEM_FALLBACK} alt={alt} onError={event => {
      if (semFallback) {
        event.currentTarget.hidden = true;
        return;
      }
      event.currentTarget.onerror = null;
      event.currentTarget.src = IMAGEM_FALLBACK;
    }} />
  );

  return tratamentoFundo
    ? <span className="imagem-produto-fundo-suave">{imagem}</span>
    : imagem;
}
