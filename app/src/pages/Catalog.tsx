import { useState, type FormEvent } from "react";
import { isAddress, type Address } from "viem";
import { EXPLORER_URL, PRESS_ADDRESS, STUDIOS_ADDRESS, TUSD8_ADDRESS, contractsConfigured } from "../config";
import { checkLicenseOnChain, useCatalog, type LicenseCheckResult } from "../data";
import { errorMessage, fmtDuration, fmtSku, fmtUsd, short } from "../lib";
import {
  AddressLink,
  Button,
  EmptyPlate,
  Field,
  Keycard,
  LinkButton,
  Loading,
  Notice,
  Plate,
  SplitMeter,
  Tag,
  inputCls,
} from "../ui";
import { useWallet } from "../wallet";

const SAFETY_CONTROLS = [
  [
    "Studio verification & rename lock",
    "StudioRegistry",
    "Verified publisher names sit on-chain. Renaming a verified studio automatically revokes its badge to stop bait-and-switch impersonation.",
  ],
  [
    "Transfer-locked refundable trial",
    "SplitPress._update",
    "Purchased ERC-1155 licenses stay transfer-locked during the trial window, blocking double-spend transfers before refunding.",
  ],
  [
    "Pause-safe refunds & claims",
    "refundTrial / claimEarnings",
    "Owner pause freezes new listings and checkouts only. Buyers can still refund active trials and collaborators can claim settled earnings.",
  ],
  [
    "EIP-3009 nonce binding",
    "authorizationNonce",
    "1-signature authorization hashes chainId, contract, skuId, buyer, price, risk consent, and a unique salt so relayers cannot divert licenses.",
  ],
  [
    "Zero-dust basis-point splits",
    "_distributeSplits",
    "1 to 8 collaborator shares must equal 10,000 bps. Integer division remainders route to lead collaborator #0 so zero wei is stranded.",
  ],
] as const;

export default function Catalog() {
  const { account } = useWallet();
  const [showInactive, setShowInactive] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const { releases, stats, loading, error, reload } = useCatalog(showInactive);

  // On-Chain ERC-1155 License Verifier state
  const [holderInput, setHolderInput] = useState("");
  const [skuInput, setSkuInput] = useState("1");
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string>();
  const [checkResult, setCheckResult] = useState<LicenseCheckResult | null>(null);

  const visibleReleases = verifiedOnly ? releases.filter((r) => r.studio.verified) : releases;

  async function handleVerifySubmit(e: FormEvent) {
    e.preventDefault();
    setCheckError(undefined);
    setCheckResult(null);

    if (!contractsConfigured) {
      setCheckError("Deploy or configure contract addresses first to query live ERC-1155 balances.");
      return;
    }

    const rawAddr = (holderInput.trim() || account || "").trim();
    if (!rawAddr || !isAddress(rawAddr)) {
      setCheckError("Enter a valid 0x wallet address (or connect a wallet first).");
      return;
    }

    let parsedSku: bigint;
    try {
      parsedSku = BigInt(skuInput.trim() || "0");
      if (parsedSku < 1n) throw new Error("SKU ID must be at least 1.");
    } catch {
      setCheckError("Enter a positive numeric release SKU ID (e.g. 1).");
      return;
    }

    setChecking(true);
    try {
      const res = await checkLicenseOnChain(rawAddr as Address, parsedSku);
      if (res.release.publisher === "0x0000000000000000000000000000000000000000") {
        setCheckError(`Release SKU-${String(parsedSku).padStart(4, "0")} does not exist on-chain yet.`);
      } else {
        setCheckResult(res);
      }
    } catch (err) {
      setCheckError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-10">
      {/* Section 1: Asymmetric Hero + Interactive License Verifier (RHYTHM 3) */}
      <section className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <p className="font-mono text-xs uppercase tracking-wider text-graphite">
            QDay Aevum tUSD8 // ERC-1155 Licensing & Collaborator Splits
          </p>
          <h1 className="text-4xl leading-[1.08] text-carbon sm:text-5xl">
            Refundable digital licenses with on-chain collaborator splits.
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-graphite sm:text-lg">
            Publish software, datasets, or creative packs on QDay Aevum. Buyers pay in{" "}
            <span className="font-mono text-carbon">tUSD8</span> with one EIP-3009 signature, evaluate inside a
            transfer-locked trial window, burn for an instant 100% refund if unhappy, or seal ownership to settle
            co-author splits cleanly.
          </p>

          <div className="flex flex-wrap gap-3">
            <LinkButton href="#/publish" variant="signal">
              Publish a release
            </LinkButton>
            <LinkButton href="#/licenses" variant="secondary">
              Inspect my licenses
            </LinkButton>
          </div>

          <dl className="grid grid-cols-1 border border-carbon bg-plate sm:grid-cols-3">
            <div className="border-b border-hairline p-4 sm:border-b-0 sm:border-r">
              <dt className="font-mono text-xs text-graphite">Releases on-chain</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-carbon">
                {stats ? String(stats.releaseCount) : contractsConfigured ? "..." : "Not set"}
              </dd>
            </div>
            <div className="border-b border-hairline p-4 sm:border-b-0 sm:border-r">
              <dt className="font-mono text-xs text-graphite">Purchases recorded</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-carbon">
                {stats ? String(stats.purchaseCount) : contractsConfigured ? "..." : "Not set"}
              </dd>
            </div>
            <div className="p-4">
              <dt className="font-mono text-xs text-graphite">Trial reserve escrow</dt>
              <dd className="mt-1 font-mono text-2xl font-medium text-carbon">
                {stats ? `${fmtUsd(stats.totalTrialReserve)} tUSD8` : contractsConfigured ? "..." : "Not set"}
              </dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-5">
          <Plate kicker="LIVE CONTRACT CHECK" title="Verify an ERC-1155 license" headingLevel="h2">
            <form onSubmit={handleVerifySubmit} className="space-y-4">
              <Field
                label="Holder wallet address"
                hint="Inspect any buyer or autonomous agent wallet on-chain."
              >
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={holderInput}
                    onChange={(e) => setHolderInput(e.target.value)}
                    placeholder={account || "0x..."}
                    className={`${inputCls} font-mono text-sm`}
                    aria-label="Holder wallet address"
                  />
                  {account && (
                    <Button
                      variant="secondary"
                      onClick={() => setHolderInput(account)}
                      className="sm:w-auto"
                    >
                      Use my wallet
                    </Button>
                  )}
                </div>
              </Field>

              <Field label="Release SKU ID">
                {releases.length > 0 ? (
                  <select
                    value={skuInput}
                    onChange={(e) => setSkuInput(e.target.value)}
                    className={`${inputCls} font-mono text-sm`}
                  >
                    {releases.map((r) => (
                      <option key={String(r.skuId)} value={String(r.skuId)}>
                        {fmtSku(r.skuId)} : {r.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={skuInput}
                    onChange={(e) => setSkuInput(e.target.value)}
                    className={`${inputCls} font-mono text-sm`}
                  />
                )}
              </Field>

              <Button type="submit" variant="primary" disabled={checking} className="w-full">
                {checking ? "Querying contract..." : "Check license on-chain"}
              </Button>
            </form>

            {checkError && (
              <div className="mt-4">
                <Notice tone="bad">{checkError}</Notice>
              </div>
            )}

            {checkResult && (
              <div className="mt-5">
                <Keycard
                  serial={`${fmtSku(checkResult.skuId)} // VERIFIER`}
                  minted
                  badge={
                    <Tag tone={checkResult.hasLicense ? "verified" : "neutral"}>
                      {checkResult.hasLicense ? "ACTIVE LICENSE" : "NO LICENSE HELD"}
                    </Tag>
                  }
                >
                  <p className="font-display text-lg font-medium text-carbon">{checkResult.release.title}</p>
                  <p className="mt-1 font-mono text-xs text-graphite">
                    Holder: {short(checkResult.holder)} | Edition {checkResult.release.versionTag}
                  </p>
                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-hairline pt-3 font-mono text-xs">
                    <div>
                      <dt className="text-graphite">Total</dt>
                      <dd className="font-medium text-carbon">{String(checkResult.balance)}</dd>
                    </div>
                    <div>
                      <dt className="text-graphite">Locked trial</dt>
                      <dd className="font-medium text-amber">{String(checkResult.locked)}</dd>
                    </div>
                    <div>
                      <dt className="text-graphite">Transferable</dt>
                      <dd className="font-medium text-forest">{String(checkResult.unlocked)}</dd>
                    </div>
                  </dl>
                  {checkResult.svgImageUri && (
                    <div className="mt-4 border border-hairline bg-canvas p-2">
                      <img
                        src={checkResult.svgImageUri}
                        width={420}
                        height={260}
                        alt={`On-chain SVG keycard for ${checkResult.release.title}`}
                        className="h-auto w-full rounded-[2px]"
                      />
                    </div>
                  )}
                </Keycard>
              </div>
            )}
          </Plate>
        </div>
      </section>

      {/* Section 2: Active Release Spec Grid */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-carbon pb-4">
          <div>
            <p className="font-mono text-xs text-graphite">ON-CHAIN ARCHIVE</p>
            <h2 className="text-3xl text-carbon">Catalog releases</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={!verifiedOnly ? "primary" : "secondary"}
              onClick={() => setVerifiedOnly(false)}
            >
              All releases
            </Button>
            <Button
              variant={verifiedOnly ? "primary" : "secondary"}
              onClick={() => setVerifiedOnly(true)}
            >
              Verified studios only
            </Button>
            <Button
              variant={showInactive ? "primary" : "secondary"}
              onClick={() => setShowInactive((v) => !v)}
            >
              {showInactive ? "Showing unlisted" : "Include unlisted"}
            </Button>
          </div>
        </div>

        {loading ? (
          <Loading>Reading release specifications and split tables from QDay Aevum...</Loading>
        ) : error ? (
          <Notice tone="bad">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Could not load catalog: {error}</span>
              <Button variant="secondary" onClick={reload}>
                Retry catalog load
              </Button>
            </div>
          </Notice>
        ) : visibleReleases.length === 0 ? (
          <EmptyPlate
            title={contractsConfigured ? "No matching releases on-chain yet" : "Contract addresses not configured"}
            action={
              <LinkButton href="#/publish" variant="signal">
                Register studio & publish release
              </LinkButton>
            }
          >
            {contractsConfigured
              ? "Try switching off the verified filter or publish the first release from your connected studio wallet."
              : "Run deployment or set VITE_STUDIOS_ADDRESS and VITE_PRESS_ADDRESS in app/.env.local to load live catalog plates."}
          </EmptyPlate>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {visibleReleases.map((r) => {
              const soldOut = r.maxSupply > 0 && r.activeSupply >= r.maxSupply;
              return (
                <Plate
                  key={String(r.skuId)}
                  kicker={`${fmtSku(r.skuId)} // ${r.versionTag}`}
                  title={r.title}
                  headingLevel="h3"
                  right={
                    <div className="flex flex-wrap gap-1.5">
                      <Tag tone={r.studio.verified ? "verified" : "warn"}>
                        {r.studio.verified ? "VERIFIED STUDIO" : "UNVERIFIED STUDIO"}
                      </Tag>
                      {!r.active && <Tag tone="neutral">UNLISTED</Tag>}
                      {soldOut && <Tag tone="signal">SOLD OUT</Tag>}
                    </div>
                  }
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                      <span className="text-graphite">
                        Studio:{" "}
                        <strong className="font-medium text-carbon">
                          {r.studio.name || short(r.publisher)}
                        </strong>{" "}
                        (<AddressLink address={r.publisher} />)
                      </span>
                      <span className="font-mono text-xl font-medium text-carbon">
                        {fmtUsd(r.price)} tUSD8
                      </span>
                    </div>

                    <dl className="grid grid-cols-3 gap-3 border-y border-hairline py-3 font-mono text-xs">
                      <div>
                        <dt className="text-graphite">Trial window</dt>
                        <dd className="mt-0.5 font-medium text-carbon">
                          {r.trialWindow === 0n ? "Instant settle" : fmtDuration(Number(r.trialWindow))}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-graphite">Edition supply</dt>
                        <dd className="mt-0.5 font-medium text-carbon">
                          {r.maxSupply === 0 ? `${r.activeSupply} / Open` : `${r.activeSupply} / ${r.maxSupply}`}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-graphite">Settled</dt>
                        <dd className="mt-0.5 font-medium text-carbon">{fmtUsd(r.totalSettled)} tUSD8</dd>
                      </div>
                    </dl>

                    <div>
                      <p className="mb-2 font-mono text-xs text-graphite">
                        Revenue split ({r.splits.length} collaborator{r.splits.length === 1 ? "" : "s"})
                      </p>
                      <SplitMeter splits={r.splits} compact />
                    </div>

                    <div className="pt-1">
                      <LinkButton
                        href={`#/release/${r.skuId}`}
                        variant={soldOut || !r.active ? "secondary" : "primary"}
                        className="w-full sm:w-auto"
                      >
                        Inspect release & checkout
                      </LinkButton>
                    </div>
                  </div>
                </Plate>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Full-bleed Carbon Protocol Lifecycle Strip (RHYTHM 3 variation) */}
      <section className="rounded-[2px] bg-carbon p-6 text-plate sm:p-8">
        <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3 border-b border-hairline/30 pb-4">
          <div>
            <p className="font-mono text-xs text-hairline">PROTOCOL MECHANICS</p>
            <h2 className="text-3xl text-plate">How SplitPress settles ownership and risk</h2>
          </div>
          <span className="font-mono text-xs text-hairline">ERC-1155 + EIP-3009 + Pull Splits</span>
        </div>
        <ol className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-4">
          <li className="border-t border-hairline/30 pt-3">
            <p className="font-mono text-xs text-hairline">01 // EIP-3009 CHECKOUT</p>
            <p className="mt-2 font-medium text-plate">1-signature payment, zero approval</p>
            <p className="mt-1 text-sm text-hairline">
              Buyers and AI agents sign ReceiveWithAuthorization scoped to the exact SKU, price, and salt without leaving dangling ERC-20 allowances.
            </p>
          </li>
          <li className="border-t border-hairline/30 pt-3">
            <p className="font-mono text-xs text-hairline">02 // LOCKED KEYCARD</p>
            <p className="mt-2 font-medium text-plate">Transfer-locked trial NFT</p>
            <p className="mt-1 text-sm text-hairline">
              SplitPress mints the ERC-1155 keycard immediately while keeping tUSD8 in trial reserve and blocking transfers until the trial clears.
            </p>
          </li>
          <li className="border-t border-hairline/30 pt-3">
            <p className="font-mono text-xs text-hairline">03 // BURN OR SEAL</p>
            <p className="mt-2 font-medium text-plate">100% burn-to-refund guarantee</p>
            <p className="mt-1 text-sm text-hairline">
              Returning inside the trial burns the ERC-1155 token and refunds full tUSD8 atomically. Sealing early or waiting past expiry unlocks transfers.
            </p>
          </li>
          <li className="border-t border-hairline/30 pt-3">
            <p className="font-mono text-xs text-hairline">04 // PULL LEDGER</p>
            <p className="mt-2 font-medium text-plate">Zero-dust collaborator payouts</p>
            <p className="mt-1 text-sm text-hairline">
              Settled proceeds credit up to 8 co-authors on-chain by basis points. Anyone can trigger expiry settlement; authors withdraw on demand.
            </p>
          </li>
        </ol>
      </section>

      {/* Section 4: Safety, Trust & Controls Specification Table */}
      <Plate
        kicker="INVARIANTS & DEPLOYMENT"
        title="On-chain safety controls and contract addresses"
        right={
          <span className="font-mono text-xs text-graphite">
            Per-release safety cap:{" "}
            {stats ? `${fmtUsd(stats.maxReleasePrice)} tUSD8` : "Configured on deploy"}
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-carbon font-mono text-xs text-graphite">
                <th className="py-2 pr-4 font-medium">Guardrail</th>
                <th className="py-2 pr-4 font-medium">Contract module</th>
                <th className="py-2 font-medium">Guaranteed behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {SAFETY_CONTROLS.map(([name, mod, desc]) => (
                <tr key={name}>
                  <td className="py-3 pr-4 font-medium text-carbon">{name}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-graphite">{mod}</td>
                  <td className="py-3 text-graphite">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex flex-wrap gap-4 border-t border-hairline pt-4 font-mono text-xs text-graphite">
          <span>
            tUSD8: <AddressLink address={TUSD8_ADDRESS} label={TUSD8_ADDRESS} />
          </span>
          {STUDIOS_ADDRESS && (
            <span>
              StudioRegistry: <AddressLink address={STUDIOS_ADDRESS} label={STUDIOS_ADDRESS} />
            </span>
          )}
          {PRESS_ADDRESS && (
            <span>
              SplitPress: <AddressLink address={PRESS_ADDRESS} label={PRESS_ADDRESS} />
            </span>
          )}
          <a
            href={EXPLORER_URL}
            target="_blank"
            rel="noreferrer"
            className="text-carbon underline decoration-hairline underline-offset-4 hover:decoration-carbon"
          >
            Open QDay Aevum Explorer
          </a>
        </div>
      </Plate>
    </div>
  );
}
