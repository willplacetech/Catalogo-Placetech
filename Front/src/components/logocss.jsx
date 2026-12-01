import "./LogoPlacetech.css";
import placetechMark from "../assets/placetech-mark.webp";

const LARANJA_OFICIAL = "#f47a1f";

export default function LogoPlacetech({ altura = "42px", tema = "claro" }) {
  return (
    <span
      className={`pt-wordmark${tema === "escuro" ? " pt-wordmark--escuro" : " pt-wordmark--claro"}`}
      style={{
        "--pt-wordmark-height": altura,
        "--pt-wordmark-font-size": `calc(${altura} * 0.6)`,
      }}
    >
      <img
        className="pt-wordmark-mark"
        src={placetechMark}
        alt=""
        width="435"
        height="495"
      />
      <span className="pt-wordmark-name"><span className="pt-wordmark-place">Place</span><strong className="pt-wordmark-tech">Tech</strong></span>
    </span>
  );
}

export { LARANJA_OFICIAL };
