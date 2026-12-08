import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { EXPLORER_URL, FAUCET_URL, aevum, contractsConfigured } from "./config";
import { useBalances } from "./data";
import { errorMessage, fmtUsd, short } from "./lib";
import { Notice } from "./ui";
import { useWallet } from "./wallet";
import Catalog from "./pages/Catalog";
import ReleaseDetail from "./pages/ReleaseDetail";
import Licenses from "./pages/Licenses";
import Publish from "./pages/Publish";
import Desk from "./pages/Desk";

function useHashRoute() {
  const [route, setRoute] = useState(() => window.location.hash.slice(1) || "/");
  useEffect(() => {
    const on = () => {
      setRoute(window.location.hash.slice(1) || "/");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

const NAV = [
  ["/", "Catalog"],
  ["/licenses", "My licenses"],
  ["/publish", "Publish release"],
  ["/desk", "Studio & earnings"],
] as const;

function Page({ route }: { route: string }) {
  const rel = route.match(/^\/release\/(\d+)$/);
  if (rel) return <ReleaseDetail skuId={BigInt(rel[1])} />;
  switch (route) {
    case "/licenses":
      return <Licenses />;
    case "/publish":
      return <Publish />;
    case "/desk":
      return <Desk />;
    default:
      return <Catalog />;
  }
}

const walletBtn = "inline-flex min-h-11 items-center rounded-[3px] px-3 text-sm font-medium transition-colors";
const isLocalDemo = import.meta.env.DEV && import.meta.env.VITE_DEV_WALLET === "1";

const DEMO_ROLES = [
  [0, "0 Operator"],
  [1, "1 Kinetik Studio (Lead 60%)"],
  [2, "2 Visual Co-Author (25%)"],
  [3, "3 Sound Co-Author (15%)"],
  [4, "4 Buyer"],
  [5, "5 Unverified Studio"],
] as const;

export default function App() {
  const route = useHashRoute();
  const { account, chainId, hasWallet, connect, ensureChain } = useWallet();
  const { usd, gas, reload } = useBalances(account);
  const [error, setError] = useState<string>();
  const [demoRole, setDemoRole] = useState(() => Number(localStorage.getItem("devwallet:index") || "4"));

  useEffect(() => {
    reload();
  }, [route, reload]);

  const wrongChain = Boolean(account && chainId !== undefined && chainId !== aevum.id);
  const isActive = (path: string) => {
    if (path === "/") return route === "/" || route.startsWith("/release/");
    return route === path;
  };

  async function pickDemoRole(idx: number) {
    const dw = (window as unknown as { devWallet?: { use: (i: number) => Promise<string> } }).devWallet;
    if (!dw) return;
    await dw.use(idx);
    setDemoRole(idx);
  }

  return (
    <div className="flex min-h-screen flex-col">
      {isLocalDemo && (
        <aside aria-label="Local demo wallet role" className="border-b border-hairline bg-plate px-4 py-2 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 font-mono text-xs">
            <span className="text-graphite">Local demo wallet:</span>
            {DEMO_ROLES.map(([idx, label]) => (
              <button
                key={idx}
                type="button"
                aria-pressed={demoRole === idx}
                onClick={() => pickDemoRole(idx).catch((e) => setError(errorMessage(e)))}
                className={`min-h-11 rounded-[3px] px-2.5 transition-colors ${
                  demoRole === idx ? "bg-carbon text-plate" : "border border-hairline bg-canvas text-carbon hover:border-carbon"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </aside>
      )}

      <header className="border-b border-carbon bg-plate">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-4 sm:px-6">
          <a href="#/" className="flex min-h-11 items-baseline gap-3">
            <span className="font-display text-3xl font-medium tracking-tight text-carbon">SplitPress</span>
            <span className="hidden font-mono text-xs text-graphite sm:inline">{aevum.name}</span>
          </a>

          <div className="flex flex-wrap items-center gap-3">
            {account && !wrongChain && (
              <span className="hidden text-right font-mono text-xs leading-tight text-graphite md:block">
                {usd !== undefined ? fmtUsd(usd) : "..."} tUSD8
                <br />
                {gas !== undefined ? Number(formatEther(gas)).toFixed(3) : "..."} tQDAY
              </span>
            )}
            {!hasWallet ? (
              <a
                className={`${walletBtn} border border-carbon bg-plate text-carbon hover:bg-canvas`}
                href="https://metamask.io/download/"
                target="_blank"
                rel="noreferrer"
              >
                Install a wallet
              </a>
            ) : wrongChain ? (
              <button
                type="button"
                className={`${walletBtn} border border-amber bg-amber-wash text-amber hover:bg-[#f5dfa9]`}
                onClick={() => ensureChain().catch((e) => setError(errorMessage(e)))}
              >
                Switch to {aevum.name}
              </button>
            ) : account ? (
              <span className={`${walletBtn} border border-hairline bg-canvas font-mono text-carbon`} title={account}>
                {short(account)}
              </span>
            ) : (
              <button
                type="button"
                className={`${walletBtn} bg-carbon text-plate hover:bg-[#2a2d32]`}
                onClick={() => connect().catch((e) => setError(errorMessage(e)))}
              >
                Connect wallet
              </button>
            )}
          </div>
        </div>

        <nav aria-label="Main navigation" className="mx-auto max-w-6xl px-4 sm:px-6">
          <ul className="-mb-px flex flex-wrap gap-x-6 text-sm">
            {NAV.map(([path, label]) => (
              <li key={path}>
                <a
                  href={`#${path}`}
                  aria-current={isActive(path) ? "page" : undefined}
                  className={`inline-flex min-h-11 items-center border-b-2 transition-colors ${
                    isActive(path)
                      ? "border-signal font-medium text-carbon"
                      : "border-transparent text-graphite hover:border-hairline hover:text-carbon"
                  }`}
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 px-4 py-10 sm:px-6">
        {!contractsConfigured && (
          <Notice tone="warn">
            Contract addresses are not set. Copy <code>.env.example</code> to <code>.env.local</code> and fill{" "}
            <code>VITE_STUDIOS_ADDRESS</code> and <code>VITE_PRESS_ADDRESS</code> from{" "}
            <code>contracts/deployments/aevum.json</code>.
          </Notice>
        )}
        {account && !wrongChain && gas === 0n && (
          <Notice tone="info">
            This wallet has zero tQDAY for gas.{" "}
            <a className="underline underline-offset-4" href={FAUCET_URL} target="_blank" rel="noreferrer">
              Request test tokens from the QDay faucet
            </a>
            .
          </Notice>
        )}
        {error && <Notice tone="bad">{error}</Notice>}
        <Page route={route} />
      </main>

      <footer className="border-t border-hairline bg-plate">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 font-mono text-xs text-graphite sm:px-6">
          <p>
            {aevum.name} (chain {aevum.id}). Test tokens only, no real value. MIT licensed.
          </p>
          <div className="flex flex-wrap gap-4">
            <a href={FAUCET_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-carbon">
              Faucet
            </a>
            <a href={EXPLORER_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-carbon">
              Explorer
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
