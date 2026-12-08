import type { ReactNode } from "react";
import { addressUrl, txUrl } from "./config";
import type { SplitItem } from "./data";
import { fmtBps, short } from "./lib";

/** Ruled archival specification plate (no shadow; crisp 1px carbon border). */
export function Plate({
  title,
  kicker,
  right,
  children,
  headingLevel = "h2",
}: {
  title?: string;
  kicker?: string;
  right?: ReactNode;
  children: ReactNode;
  headingLevel?: "h2" | "h3";
}) {
  const Heading = headingLevel;
  return (
    <section className="rounded-[2px] border border-carbon bg-plate p-5 sm:p-6">
      {(title || kicker || right) && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3 border-b border-hairline pb-3">
          <div>
            {kicker && <p className="mb-1 font-mono text-xs text-graphite">{kicker}</p>}
            {title && <Heading className="text-2xl leading-snug text-carbon">{title}</Heading>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

/** Die-cut ERC-1155 license keycard: the only elevated surface in the system (see DESIGN.md R-12). */
export function Keycard({
  serial,
  badge,
  minted,
  children,
  footer,
}: {
  serial: string;
  badge?: ReactNode;
  minted?: boolean;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <article className={`keycard flex flex-col justify-between ${minted ? "keycard-mint" : ""}`}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 bg-carbon px-4 py-2.5 font-mono text-xs text-plate">
          <span>{serial}</span>
          {badge}
        </div>
        <div className="p-5">{children}</div>
      </div>
      {footer && <div className="notch-divider px-5 py-3.5">{footer}</div>}
    </article>
  );
}

export function PageTitle({
  kicker,
  title,
  right,
  children,
}: {
  kicker?: string;
  title: string;
  right?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-carbon pb-6">
      <div className="max-w-3xl">
        {kicker && <p className="mb-2 font-mono text-xs text-graphite">{kicker}</p>}
        <h1 className="text-4xl leading-tight text-carbon sm:text-5xl">{title}</h1>
        {children && <div className="mt-3 text-base text-graphite">{children}</div>}
      </div>
      {right}
    </header>
  );
}

const SEGMENT_SWATCHES = [
  "bg-carbon",
  "bg-forest",
  "bg-signal",
  "bg-amber",
  "bg-graphite",
  "bg-[#2d4a63]",
  "bg-[#5c3d2e]",
  "bg-[#3b5249]",
];

/** Proportional collaborator revenue bar scaled to on-chain basis points (10,000 bps = 100%). */
export function SplitMeter({ splits, compact = false }: { splits: SplitItem[]; compact?: boolean }) {
  if (!splits.length) return null;
  return (
    <div className="space-y-2">
      <div
        role="img"
        aria-label={`Collaborator revenue split across ${splits.length} wallet${splits.length === 1 ? "" : "s"}`}
        className="flex h-3.5 w-full overflow-hidden rounded-[2px] border border-carbon bg-canvas"
      >
        {splits.map((s, idx) => (
          <div
            key={s.account}
            style={{ width: `${Math.max(2, s.bps / 100)}%` }}
            title={`${fmtBps(s.bps)} to ${s.studioName ? `${s.studioName} (${short(s.account)})` : s.account}`}
            className={`${SEGMENT_SWATCHES[idx % SEGMENT_SWATCHES.length]} ${
              idx < splits.length - 1 ? "border-r border-plate" : ""
            }`}
          />
        ))}
      </div>
      <ul className={`flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs ${compact ? "text-graphite" : "text-carbon"}`}>
        {splits.map((s, idx) => (
          <li key={s.account} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`inline-block h-2.5 w-2.5 rounded-[1px] ${SEGMENT_SWATCHES[idx % SEGMENT_SWATCHES.length]}`}
            />
            <span className="font-medium text-carbon">{fmtBps(s.bps)}</span>
            <span className="text-graphite">{s.studioName ? s.studioName : short(s.account)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type TagTone = "verified" | "warn" | "signal" | "carbon" | "neutral";

/** Mechanical stamped serial status tag (real on-chain state only, per R-09). */
export function Tag({ tone = "neutral", children }: { tone?: TagTone; children: ReactNode }) {
  const cls: Record<TagTone, string> = {
    verified: "border-forest/40 bg-forest-wash text-forest",
    warn: "border-amber/40 bg-amber-wash text-amber",
    signal: "border-signal/40 bg-signal-wash text-[#8a1c07]",
    carbon: "border-carbon bg-carbon text-plate",
    neutral: "border-hairline bg-canvas text-carbon",
  };
  return (
    <span className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wider ${cls[tone]}`}>
      {children}
    </span>
  );
}

const btnBase =
  "inline-flex min-h-11 shrink-0 items-center justify-center rounded-[3px] px-4 text-sm font-medium transition-colors active:translate-y-[1px] disabled:translate-y-0 disabled:opacity-45";

export function Button({
  children,
  onClick,
  disabled,
  variant = "primary",
  type = "button",
  className = "",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "signal" | "primary" | "secondary" | "danger";
  type?: "button" | "submit";
  className?: string;
}) {
  const styles = {
    signal: "border border-signal bg-signal text-plate hover:bg-[#9e2e0c]",
    primary: "border border-carbon bg-carbon text-plate hover:bg-[#2a2d32]",
    secondary: "border border-carbon bg-plate text-carbon hover:bg-canvas",
    danger: "border border-signal bg-plate text-[#8a1c07] hover:bg-signal-wash",
  }[variant];
  return (
    <button type={type} onClick={onClick} disabled={disabled} className={`${btnBase} ${styles} ${className}`}>
      {children}
    </button>
  );
}

export function LinkButton({
  href,
  children,
  variant = "primary",
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: "signal" | "primary" | "secondary";
  className?: string;
}) {
  const styles = {
    signal: "border border-signal bg-signal text-plate hover:bg-[#9e2e0c]",
    primary: "border border-carbon bg-carbon text-plate hover:bg-[#2a2d32]",
    secondary: "border border-carbon bg-plate text-carbon hover:bg-canvas",
  }[variant];
  return (
    <a href={href} className={`${btnBase} ${styles} ${className}`}>
      {children}
    </a>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-medium text-carbon">{label}</span>
      {children}
      {hint && <span className="block text-xs text-graphite">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "min-h-11 w-full rounded-[2px] border border-carbon/60 bg-plate px-3 py-2 text-base text-carbon transition-colors placeholder:text-graphite/75 hover:border-carbon focus:border-carbon focus:bg-white";

export function Notice({ tone, children }: { tone: "ok" | "warn" | "bad" | "info"; children: ReactNode }) {
  const cls = {
    ok: "border-forest bg-forest-wash text-forest",
    warn: "border-amber bg-amber-wash text-amber",
    bad: "border-signal bg-signal-wash text-[#8a1c07]",
    info: "border-carbon bg-plate text-carbon",
  }[tone];
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={`rounded-[2px] border px-4 py-3 text-sm ${cls}`}>
      {children}
    </div>
  );
}

export function TxLink({ hash, label = "Tx" }: { hash: string; label?: string }) {
  return (
    <a
      className="font-mono text-xs text-carbon underline decoration-hairline underline-offset-4 hover:decoration-carbon"
      href={txUrl(hash)}
      target="_blank"
      rel="noreferrer"
    >
      {label} {hash.slice(0, 10)}...
    </a>
  );
}

export function AddressLink({ address, label }: { address: string; label?: string }) {
  return (
    <a
      className="font-mono text-xs text-carbon underline decoration-hairline underline-offset-4 hover:decoration-carbon"
      href={addressUrl(address)}
      target="_blank"
      rel="noreferrer"
      title={address}
    >
      {label || short(address)}
    </a>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-[2px] border border-hairline bg-plate px-5 py-8 font-mono text-sm text-graphite">
      {children}
    </div>
  );
}

export function EmptyPlate({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="rounded-[2px] border border-dashed border-carbon/50 bg-plate px-5 py-8 sm:px-6">
      <h3 className="text-xl text-carbon">{title}</h3>
      <p className="mt-2 max-w-xl text-sm text-graphite">{children}</p>
      {action && <div className="mt-5 flex flex-wrap gap-3">{action}</div>}
    </div>
  );
}
