import clsx from "clsx";

/**
 * Logo repaginada (dez/2026): símbolo com linha de pulso branca em quadrado
 * navy + logotipo "Data" navy e "Pulse" azul. Arquivos em /public/brand.
 * `size` = altura em px. Respiro mínimo = metade da altura; não recolorir.
 */
const RATIO = 1600 / 341;

export function LogoMark({
  size = 28,
  className,
  onDark,
}: {
  size?: number;
  className?: string;
  /** Símbolo invertido (quadrado branco, pulso navy) para fundos escuros. */
  onDark?: boolean;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={onDark ? "/brand/logo-mark-on-dark.png" : "/brand/logo-mark.png"}
      alt=""
      aria-hidden
      width={size}
      height={size}
      className={clsx("shrink-0 select-none", className)}
      draggable={false}
    />
  );
}

export function Logo({
  size = 28,
  showTagline,
  onDark,
  className,
}: {
  size?: number;
  showTagline?: boolean;
  /** Versão para fundos navy ("Data" em branco). */
  onDark?: boolean;
  className?: string;
}) {
  return (
    <span className={clsx("inline-flex flex-col", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={onDark ? "/brand/logo-datapulse-on-dark.png" : "/brand/logo-datapulse.png"}
        alt="DataPulse"
        width={Math.round(size * RATIO)}
        height={size}
        style={{ height: size, width: "auto" }}
        className="select-none"
        draggable={false}
      />
      {showTagline && (
        <span className={clsx("mt-1.5 text-xs", onDark ? "text-slate-300" : "text-ink-soft")}>
          Inteligência para projetos em movimento
        </span>
      )}
    </span>
  );
}
