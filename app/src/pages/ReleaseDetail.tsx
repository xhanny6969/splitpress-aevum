import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Hash } from "viem";
import { erc20Abi, pressAbi } from "../abi";
import { PRESS_ADDRESS, TUSD8_ADDRESS, contractsConfigured } from "../config";
import { readReleaseFull, readReleaseReceipts, type AuditReceipt, type ReleaseItem } from "../data";
import { errorMessage, fmtBps, fmtDate, fmtDuration, fmtSku, fmtUsd, getTxs, saveTx, short } from "../lib";
import {
  AddressLink,
  Button,
  EmptyPlate,
  LinkButton,
  Loading,
  Notice,
  PageTitle,
  Plate,
  SplitMeter,
  Tag,
  TxLink,
} from "../ui";
import { TX_EVENT, publicClient, useWallet } from "../wallet";

const ZERO_ADDR = "0x0000000000000000000000000000000000000000";

function computeSplitPayouts(price: bigint, bpsList: number[]): bigint[] {
  if (bpsList.length === 0) return [];
  const out = new Array<bigint>(bpsList.length).fill(0n);
  let distributed = 0n;
  for (let i = 1; i < bpsList.length; i++) {
    const cut = (price * BigInt(bpsList[i])) / 10_000n;
    out[i] = cut;
    distributed += cut;
  }
  out[0] = price - distributed;
  return out;
}

export default function ReleaseDetail({ skuId }: { skuId: bigint }) {
  const { account, write, signReceiveAuthorization } = useWallet();
  const [release, setRelease] = useState<ReleaseItem | null>(null);
  const [receipts, setReceipts] = useState<AuditReceipt[]>([]);
  const [receiptError, setReceiptError] = useState<string>();
  const [oldestBlock, setOldestBlock] = useState<bigint>(0n);
  const [hasMoreReceipts, setHasMoreReceipts] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [allowance, setAllowance] = useState<bigint>(0n);
  const [ownedQty, setOwnedQty] = useState<bigint>(0n);
  const [loading, setLoading] = useState(contractsConfigured);
  const [error, setError] = useState<string>();

  const [tab, setTab] = useState<"eip3009" | "erc20">("eip3009");
  const [acceptUnverified, setAcceptUnverified] = useState(false);
  const [busy, setBusy] = useState<string>();
  const [txError, setTxError] = useState<string>();
  const [mintTx, setMintTx] = useState<Hash>();
  const [mintNote, setMintNote] = useState<string>();
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState<string>();
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!contractsConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const [rel, recScan] = await Promise.all([readReleaseFull(skuId), readReleaseReceipts(skuId)]);
      if (rel.publisher.toLowerCase() === ZERO_ADDR) {
        setRelease(null);
      } else {
        setRelease(rel);
      }
      setReceipts(recScan.receipts);
      setReceiptError(recScan.error);
      setOldestBlock(recScan.oldestScanned);
      setHasMoreReceipts(recScan.hasMore);

      if (account) {
        const [alw, bal] = await Promise.all([
          publicClient.readContract({
            address: TUSD8_ADDRESS,
            abi: erc20Abi,
            functionName: "allowance",
            args: [account, PRESS_ADDRESS],
          }) as Promise<bigint>,
          publicClient.readContract({
            address: PRESS_ADDRESS,
            abi: pressAbi,
            functionName: "balanceOf",
            args: [account, skuId],
          }) as Promise<bigint>,
        ]);
        setAllowance(alw);
        setOwnedQty(bal);
      } else {
        setAllowance(0n);
        setOwnedQty(0n);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [skuId, account]);

  useEffect(() => {
    setAcceptUnverified(false);
    setTxError(undefined);
    setMintTx(undefined);
    setMintNote(undefined);
    setQrOpen(false);
    setQrUrl(undefined);
    setCopied(false);
  }, [skuId, account]);

  useEffect(() => {
    load();
    window.addEventListener(TX_EVENT, load);
    return () => window.removeEventListener(TX_EVENT, load);
  }, [load]);

  useEffect(() => {
    if (!qrOpen) return;
    QRCode.toDataURL(window.location.href, { width: 200, margin: 1 })
      .then(setQrUrl)
      .catch(() => setQrUrl(undefined));
  }, [qrOpen, skuId]);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setTxError("Copy the URL directly from your browser address bar.");
    }
  }

  async function handleLoadOlderReceipts() {
    if (!hasMoreReceipts || oldestBlock === 0n) return;
    setLoadingOlder(true);
    try {
      const older = await readReleaseReceipts(skuId, { startBlock: oldestBlock - 1n, maxChunks: 15 });
      setReceipts((prev) => {
        const seen = new Set(prev.map((x) => `${x.action}-${x.hash}`));
        const next = [...prev];
        for (const item of older.receipts) {
          if (!seen.has(`${item.action}-${item.hash}`)) next.push(item);
        }
        return next;
      });
      setOldestBlock(older.oldestScanned);
      setHasMoreReceipts(older.hasMore);
      if (older.error) setReceiptError(older.error);
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleBuyWithAuth() {
    if (!release) return;
    setTxError(undefined);
    setMintTx(undefined);
    setMintNote(undefined);
    setBusy("Checking live release price...");
    let signed: Awaited<ReturnType<typeof signReceiveAuthorization>> | undefined;
    try {
      const fresh = await readReleaseFull(skuId);
      if (fresh.price !== release.price) {
        setRelease(fresh);
        setTxError(`Release price changed on-chain to ${fmtUsd(fresh.price)} tUSD8. Review the updated price and sign again.`);
        return;
      }
      setBusy("Waiting for EIP-3009 signature...");
      signed = await signReceiveAuthorization({
        skuId,
        price: fresh.price,
        acceptUnverifiedStudio: acceptUnverified,
      });
      setBusy("Minting ERC-1155 license in 1 transaction...");
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "buyWithAuthorization",
        args: [
          skuId,
          signed.buyer,
          fresh.price,
          acceptUnverified,
          0n,
          signed.validBefore,
          signed.clientSalt,
          signed.signature,
        ],
      });
      saveTx(`sku:${skuId}`, "EIP-3009 mint", hash);
      setMintTx(hash);
    } catch (e) {
      const msg = errorMessage(e);
      if (signed && msg.toLowerCase().includes("already been used")) {
        try {
          const [used, active] = await Promise.all([
            publicClient.readContract({
              address: TUSD8_ADDRESS,
              abi: erc20Abi,
              functionName: "authorizationState",
              args: [signed.buyer, signed.authNonce],
            }) as Promise<boolean>,
            publicClient.readContract({
              address: PRESS_ADDRESS,
              abi: pressAbi,
              functionName: "hasActiveLicense",
              args: [signed.buyer, skuId],
            }) as Promise<boolean>,
          ]);
          if (used && active) {
            setMintNote("Your signed EIP-3009 authorization was already relayed and your ERC-1155 license is active.");
            window.dispatchEvent(new Event(TX_EVENT));
            return;
          }
        } catch {
          /* fall through to original error */
        }
      }
      setTxError(msg);
    } finally {
      setBusy(undefined);
    }
  }

  async function handleApprove() {
    if (!release) return;
    setTxError(undefined);
    setBusy("Approving exact tUSD8 amount...");
    try {
      const hash = await write({
        address: TUSD8_ADDRESS,
        abi: erc20Abi,
        functionName: "approve",
        args: [PRESS_ADDRESS, release.price],
      });
      saveTx(`sku:${skuId}`, "ERC-20 approve", hash);
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function handleClassicBuy() {
    if (!release) return;
    setTxError(undefined);
    setMintTx(undefined);
    setBusy("Purchasing ERC-1155 license...");
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "buy",
        args: [skuId, release.price, acceptUnverified],
      });
      saveTx(`sku:${skuId}`, "ERC-20 mint", hash);
      setMintTx(hash);
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  if (!contractsConfigured) {
    return (
      <EmptyPlate title="Contracts not configured" action={<LinkButton href="#/">Back to catalog</LinkButton>}>
        Set VITE_STUDIOS_ADDRESS and VITE_PRESS_ADDRESS to inspect release specifications.
      </EmptyPlate>
    );
  }

  if (loading) {
    return <Loading>Loading release specification {fmtSku(skuId)}...</Loading>;
  }

  if (error) {
    return (
      <Notice tone="bad">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>Could not load release: {error}</span>
          <Button variant="secondary" onClick={load}>
            Retry
          </Button>
        </div>
      </Notice>
    );
  }

  if (!release) {
    return (
      <EmptyPlate title={`Release ${fmtSku(skuId)} not found`} action={<LinkButton href="#/">Return to catalog</LinkButton>}>
        No release has been published at this SKU index yet.
      </EmptyPlate>
    );
  }

  const isPublisher = Boolean(account && account.toLowerCase() === release.publisher.toLowerCase());
  const soldOut = release.maxSupply > 0 && release.activeSupply >= release.maxSupply;
  const needsRiskAck = !release.studio.verified;
  const riskSatisfied = !needsRiskAck || acceptUnverified;
  const payouts = computeSplitPayouts(
    release.price,
    release.splits.map((s) => s.bps)
  );
  const localTxs = getTxs(`sku:${skuId}`);
  const mergedHashes = new Set(receipts.map((r) => r.hash));
  const combinedReceipts = [
    ...localTxs.filter((l) => !mergedHashes.has(l.hash)).map((l) => ({ action: l.action, hash: l.hash })),
    ...receipts,
  ];

  return (
    <div className="space-y-8">
      <div>
        <a href="#/" className="inline-flex min-h-11 items-center font-mono text-xs text-graphite underline underline-offset-4 hover:text-carbon">
          &lt;- Back to catalog
        </a>
      </div>

      <PageTitle
        kicker={`${fmtSku(release.skuId)} // EDITION ${release.versionTag} // ${fmtDate(release.createdAt)}`}
        title={release.title}
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Tag tone={release.studio.verified ? "verified" : "warn"}>
              {release.studio.verified ? "VERIFIED STUDIO" : "UNVERIFIED STUDIO"}
            </Tag>
            {!release.active && <Tag tone="neutral">UNLISTED</Tag>}
            {soldOut && <Tag tone="signal">SOLD OUT</Tag>}
            {ownedQty > 0n && <Tag tone="verified">YOU HOLD {String(ownedQty)} LICENSE</Tag>}
          </div>
        }
      >
        <p>
          Published by{" "}
          <strong className="font-medium text-carbon">
            {release.studio.name || "Unnamed studio"}
          </strong>{" "}
          (<AddressLink address={release.publisher} />)
        </p>
      </PageTitle>

      {!release.studio.verified && (
        <Notice tone="warn">
          <strong>Unverified studio notice:</strong> this wallet registered a display name but has not been verified by
          the registry operator. SplitPress blocks checkout on-chain unless you explicitly tick risk confirmation below.
        </Notice>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left 7 columns: Artifact Specs, Split Ledger, QR & Receipts */}
        <div className="space-y-6 lg:col-span-7">
          <Plate kicker="ARTIFACT & LICENSE SPEC" title="Edition specification" headingLevel="h2">
            <dl className="grid grid-cols-1 gap-4 border-b border-hairline pb-5 sm:grid-cols-3">
              <div>
                <dt className="font-mono text-xs text-graphite">Price per copy</dt>
                <dd className="mt-1 font-mono text-2xl font-medium text-carbon">{fmtUsd(release.price)} tUSD8</dd>
              </div>
              <div>
                <dt className="font-mono text-xs text-graphite">Refundable trial</dt>
                <dd className="mt-1 font-mono text-lg font-medium text-carbon">
                  {release.trialWindow === 0n ? "Instant settle (0s)" : fmtDuration(Number(release.trialWindow))}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-xs text-graphite">Edition mints</dt>
                <dd className="mt-1 font-mono text-lg font-medium text-carbon">
                  {release.maxSupply === 0 ? `${release.activeSupply} minted (open)` : `${release.activeSupply} / ${release.maxSupply}`}
                </dd>
              </div>
            </dl>

            <dl className="mt-4 space-y-3 font-mono text-xs">
              <div>
                <dt className="text-graphite">Artifact delivery URI</dt>
                <dd className="mt-0.5 break-all text-carbon">
                  {ownedQty > 0n || isPublisher ? (
                    release.artifactUri ? (
                      release.artifactUri.startsWith("http") ? (
                        <a href={release.artifactUri} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                          {release.artifactUri}
                        </a>
                      ) : (
                        release.artifactUri
                      )
                    ) : (
                      "None provided"
                    )
                  ) : (
                    <span className="font-sans text-graphite">
                      Unlocks in My licenses after minting. Off-chain hosts gate downloads via{" "}
                      <code className="font-mono text-carbon">hasActiveLicense(wallet, skuId)</code>.
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-graphite">Content digest (bytes32)</dt>
                <dd className="mt-0.5 break-all text-carbon">{release.contentHash}</dd>
              </div>
              <div>
                <dt className="text-graphite">Cumulative settled payout</dt>
                <dd className="mt-0.5 text-carbon">{fmtUsd(release.totalSettled)} tUSD8</dd>
              </div>
            </dl>
          </Plate>

          <Plate kicker="REVENUE ROUTING" title="On-chain collaborator splits" headingLevel="h2">
            <SplitMeter splits={release.splits} />
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[460px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-carbon font-mono text-xs text-graphite">
                    <th className="py-2 pr-3 font-medium">Role</th>
                    <th className="py-2 pr-3 font-medium">Collaborator</th>
                    <th className="py-2 pr-3 font-medium">Share</th>
                    <th className="py-2 text-right font-medium">Per copy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {release.splits.map((s, idx) => (
                    <tr key={s.account}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-graphite">
                        {idx === 0 ? "Lead (remainder)" : `Co-author #${idx + 1}`}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">
                        {s.studioName && <span className="mr-2 font-sans font-medium text-carbon">{s.studioName}</span>}
                        <AddressLink address={s.account} />
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs text-carbon">{fmtBps(s.bps)}</td>
                      <td className="py-2.5 text-right font-mono text-xs font-medium text-carbon">
                        {fmtUsd(payouts[idx] ?? 0n)} tUSD8
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Plate>

          <Plate kicker="SHARE & RECEIPTS" title="Checkout link and on-chain trail" headingLevel="h2">
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" onClick={handleCopyLink}>
                {copied ? "Link copied" : "Copy release link"}
              </Button>
              <Button variant="secondary" onClick={() => setQrOpen((v) => !v)}>
                {qrOpen ? "Hide checkout QR" : "Show checkout QR"}
              </Button>
            </div>

            {qrOpen && qrUrl && (
              <div className="mt-4 inline-block border border-carbon bg-white p-3">
                <img
                  src={qrUrl}
                  width={200}
                  height={200}
                  alt={`QR code linking to SplitPress ${fmtSku(release.skuId)}`}
                />
              </div>
            )}

            <div className="mt-5 space-y-3 border-t border-hairline pt-4">
              {receiptError && <Notice tone="warn">Could not scan on-chain logs: {receiptError}</Notice>}
              {combinedReceipts.length === 0 ? (
                <p className="font-mono text-xs text-graphite">
                  No lifecycle events found down to block {String(oldestBlock)}.
                </p>
              ) : (
                <ul className="space-y-2">
                  {combinedReceipts.map((r) => (
                    <li key={`${r.action}-${r.hash}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-carbon">{r.action}</span>
                      <TxLink hash={r.hash} />
                    </li>
                  ))}
                </ul>
              )}
              {hasMoreReceipts && (
                <Button variant="secondary" disabled={loadingOlder} onClick={handleLoadOlderReceipts}>
                  {loadingOlder ? "Scanning older blocks..." : `Load older blocks (before #${String(oldestBlock)})`}
                </Button>
              )}
            </div>
          </Plate>
        </div>

        {/* Right 5 columns: Dual-Mode Checkout Plate */}
        <div className="lg:col-span-5">
          <Plate kicker="TUSD8 CHECKOUT" title="Mint ERC-1155 license" headingLevel="h2">
            {!release.active ? (
              <Notice tone="warn">This release is currently unlisted by its publisher.</Notice>
            ) : soldOut ? (
              <Notice tone="warn">All copies of this limited edition have been minted.</Notice>
            ) : isPublisher ? (
              <Notice tone="info">
                Connected wallet is the release publisher. Switch to a buyer wallet to test checkout, trial refund, or sealing.
              </Notice>
            ) : (
              <div className="space-y-5">
                {needsRiskAck && (
                  <label
                    id="unverified-risk-hint"
                    className="flex min-h-11 items-start gap-3 rounded-[2px] border border-amber bg-amber-wash p-3 text-sm text-amber"
                  >
                    <input
                      type="checkbox"
                      checked={acceptUnverified}
                      onChange={(e) => setAcceptUnverified(e.target.checked)}
                      className="mt-1 h-4 w-4 shrink-0 accent-carbon"
                    />
                    <span>I understand this studio is unverified and explicitly accept checkout risk.</span>
                  </label>
                )}

                <div
                  role="tablist"
                  aria-label="Checkout payment method"
                  onKeyDown={(e) => {
                    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                      e.preventDefault();
                      setTab((prev) => (prev === "eip3009" ? "erc20" : "eip3009"));
                    }
                  }}
                  className="grid grid-cols-2 border border-carbon"
                >
                  <button
                    id="tab-eip3009"
                    type="button"
                    role="tab"
                    aria-selected={tab === "eip3009"}
                    aria-controls="panel-eip3009"
                    onClick={() => setTab("eip3009")}
                    className={`min-h-11 px-3 py-2 text-xs font-medium ${
                      tab === "eip3009" ? "bg-carbon text-plate" : "bg-plate text-carbon hover:bg-canvas"
                    }`}
                  >
                    EIP-3009 (No Approve)
                  </button>
                  <button
                    id="tab-erc20"
                    type="button"
                    role="tab"
                    aria-selected={tab === "erc20"}
                    aria-controls="panel-erc20"
                    onClick={() => setTab("erc20")}
                    className={`min-h-11 border-l border-carbon px-3 py-2 text-xs font-medium ${
                      tab === "erc20" ? "bg-carbon text-plate" : "bg-plate text-carbon hover:bg-canvas"
                    }`}
                  >
                    Classic ERC-20 (2 steps)
                  </button>
                </div>

                {tab === "eip3009" ? (
                  <div id="panel-eip3009" role="tabpanel" aria-labelledby="tab-eip3009" className="space-y-4">
                    <p className="text-sm text-graphite">
                      Signs 1 EIP-712 <span className="font-mono text-carbon">ReceiveWithAuthorization</span> scoped to{" "}
                      <span className="font-mono text-carbon">{fmtSku(release.skuId)}</span> and mints in 1 transaction
                      with zero ERC-20 approve and zero lingering allowance. Third-party relayers can also submit signed
                      payloads gaslessly.
                    </p>
                    <button
                      type="button"
                      disabled={Boolean(busy) || !riskSatisfied}
                      aria-describedby={!riskSatisfied ? "unverified-risk-hint" : undefined}
                      onClick={handleBuyWithAuth}
                      className="inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded-[3px] border border-signal bg-signal px-4 text-sm font-medium text-plate transition-colors hover:bg-[#9e2e0c] active:translate-y-[1px] disabled:translate-y-0 disabled:opacity-45"
                    >
                      {busy || `Sign EIP-3009 & mint (${fmtUsd(release.price)} tUSD8)`}
                    </button>
                  </div>
                ) : (
                  <div id="panel-erc20" role="tabpanel" aria-labelledby="tab-erc20" className="space-y-4">
                    <p className="text-sm text-graphite">
                      Standard ERC-20 flow for wallets without typed-data signing: approve exact{" "}
                      <span className="font-mono text-carbon">{fmtUsd(release.price)} tUSD8</span>, then call{" "}
                      <span className="font-mono text-carbon">buy()</span>.
                    </p>
                    {allowance < release.price ? (
                      <Button
                        variant="primary"
                        disabled={Boolean(busy) || !riskSatisfied}
                        onClick={handleApprove}
                        className="w-full"
                      >
                        {busy || `Step 1: Approve ${fmtUsd(release.price)} tUSD8`}
                      </Button>
                    ) : (
                      <Button
                        variant="signal"
                        disabled={Boolean(busy) || !riskSatisfied}
                        onClick={handleClassicBuy}
                        className="w-full"
                      >
                        {busy || `Step 2: Buy license (${fmtUsd(release.price)} tUSD8)`}
                      </Button>
                    )}
                  </div>
                )}

                {txError && <Notice tone="bad">{txError}</Notice>}

                {(mintTx || mintNote) && (
                  <Notice tone="ok">
                    <div className="space-y-3">
                      <p className="font-medium">
                        {mintNote ||
                          `ERC-1155 license minted (${release.trialWindow > 0n ? "inside refundable trial" : "settled immediately"}).`}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {mintTx ? <TxLink hash={mintTx} label="Mint receipt" /> : <span />}
                        <LinkButton href="#/licenses" variant="primary">
                          Open license keycard
                        </LinkButton>
                      </div>
                    </div>
                  </Notice>
                )}
              </div>
            )}
          </Plate>
        </div>
      </div>
    </div>
  );
}
