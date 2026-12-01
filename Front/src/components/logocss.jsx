import { BoltIcon } from "@heroicons/react/24/solid"; // ícone de raio

import placetechMark from "../assets/placetech-mark.webp";
import placetechHero from "../assets/placetech-hero.webp";

const LARANJA_OFICIAL = "#f47a1f";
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
        fontSize: `calc(${altura} * 0.6)`,
        fontWeight: 700,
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
      <span style={{ color: PRETO, flexShrink: 0 }}>Place</span>
      <strong style={{ color: LARANJA_OFICIAL, flexShrink: 0 }}>Tech</strong>
    </div>
  );
}

// Wordmark follows the official PlaceTech spelling and orange from Pagina Placetech.
export { BoltIcon, placetechHero };
