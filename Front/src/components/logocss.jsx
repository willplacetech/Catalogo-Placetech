import { BoltIcon } from "@heroicons/react/24/solid"; // ícone de raio

import placetechMark from "../assets/placetech-mark.webp";
import placetechHero from "../assets/placetech-hero.webp";

const AMARELO = "var(--brand)";
const PRETO = "var(--text-primary)";

export default function LogoPlacetech({ altura = "42px" }) {
  return (
    <div
      className="pt-wordmark"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "8px",
        height: altura,
        fontFamily: "Geologica, Trebuchet MS, sans-serif",
        fontSize: `calc(${altura} * 0.75)`,
        fontWeight: 500,
        letterSpacing: "-0.07em",
        lineHeight: 1,
      }}
    >
      <img
        className="pt-wordmark-mark"
        src={placetechMark}
        alt=""
        width="435"
        height="495"
        style={{
          width: "25px",
          height: "29px",
          objectFit: "contain",
          flexShrink: 0,
        }}
      />
      <span style={{ color: PRETO, flexShrink: 0 }}>place</span>
      <strong style={{ color: AMARELO, flexShrink: 0 }}>tech</strong>
    </div>
  );
}

// shortcut: BoltIcon/hero fallback kept only for callers that import the icon directly;
// the wordmark now mirrors the Pagina Placetech reference (mark image + "place"<strong>tech</strong>).
export { BoltIcon, placetechHero };
