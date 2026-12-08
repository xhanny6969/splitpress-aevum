import { useEffect, useState, type FormEvent } from "react";
import { formatUnits, isAddress, type Address, type Hash } from "viem";
import { pressAbi, studiosAbi } from "../abi";
import { PRESS_ADDRESS, STUDIOS_ADDRESS, contractsConfigured } from "../config";
import { useStudioDesk, type ReleaseItem } from "../data";
import { errorMessage, fmtDuration, fmtSku, fmtUsd, parseUsd, short } from "../lib";
import {
  AddressLink,
  Button,
  EmptyPlate,
  Field,
  LinkButton,
  Loading,
  Notice,
  PageTitle,
  Plate,
  Tag,
  TxLink,
  inputCls,
} from "../ui";
import { useWallet } from "../wallet";

function ReleaseConfigRow({
  release,
  busy,
  onSave,
}: {
  release: ReleaseItem;
  busy: boolean;
  onSave: (skuId: bigint, active: boolean, newPriceStr: string) => void;
}) {
  const [priceStr, setPriceStr] = useState(() => formatUnits(release.price, 6));
  const [active, setActive] = useState(release.active);

  useEffect(() => {
    setPriceStr(formatUnits(release.price, 6));
    setActive(release.active);
  }, [release.price, release.active]);

  return (
    <div className="flex flex-col gap-3 border-b border-hairline pb-4 last:border-b-0 last:pb-0 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs text-graphite">{fmtSku(release.skuId)}</span>
          <Tag tone={release.active ? "verified" : "neutral"}>{release.active ? "ACTIVE" : "UNLISTED"}</Tag>
        </div>
        <a href={`#/release/${release.skuId}`} className="mt-1 block font-display text-xl text-carbon underline underline-offset-4">
          {release.title}
        </a>
        <p className="mt-1 font-mono text-xs text-graphite">
          Mints: {release.activeSupply}{release.maxSupply > 0 ? ` / ${release.maxSupply}` : " (open)"} | Settled:{" "}
          {fmtUsd(release.totalSettled)} tUSD8
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="block space-y-1">
          <span className="block font-mono text-xs text-graphite">Price (tUSD8)</span>
          <input
            type="number"
            min="0.000001"
            step="0.000001"
            value={priceStr}
            onChange={(e) => setPriceStr(e.target.value)}
            className={`${inputCls} w-36 font-mono text-sm`}
          />
        </label>
        <label className="flex min-h-11 items-center gap-2 border border-hairline bg-canvas px-3 text-xs font-medium text-carbon">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="h-4 w-4 accent-carbon"
          />
          <span>Listed active</span>
        </label>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => onSave(release.skuId, active, priceStr)}
        >
          Update release
        </Button>
      </div>
    </div>
  );
}

export default function Desk() {
  const { account, connect, write } = useWallet();
  const { studio, published, claimable, totalEarned, activeTrials, stats, studioOwner, loading, error, reload } =
    useStudioDesk(account);

  const [nowTs, setNowTs] = useState(() => Math.floor(Date.now() / 1000));
  const [busy, setBusy] = useState<string>();
  const [txError, setTxError] = useState<string>();
  const [lastTx, setLastTx] = useState<{ label: string; hash: Hash }>();

  // Operator controls
  const [targetStudio, setTargetStudio] = useState("");
  const [newCapStr, setNewCapStr] = useState("");

  useEffect(() => {
    setTxError(undefined);
    setLastTx(undefined);
  }, [account]);

  useEffect(() => {
    const id = setInterval(() => setNowTs(Math.floor(Date.now() / 1000)), 15_000);
    return () => clearInterval(id);
  }, []);

  const isPressOwner = Boolean(account && stats?.owner && account.toLowerCase() === stats.owner.toLowerCase());
  const isRegistryOwner = Boolean(account && studioOwner && account.toLowerCase() === studioOwner.toLowerCase());

  async function handleClaim() {
    setTxError(undefined);
    setLastTx(undefined);
    setBusy("claim");
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "claimEarnings",
        args: [],
      });
      setLastTx({ label: `Claimed ${fmtUsd(claimable)} tUSD8 collaborator payout`, hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function handleConfigureRelease(skuId: bigint, active: boolean, priceStr: string) {
    setTxError(undefined);
    setLastTx(undefined);
    let priceWei: bigint;
    try {
      priceWei = parseUsd(priceStr);
      if (priceWei <= 0n) throw new Error();
    } catch {
      setTxError("Release price must be greater than zero.");
      return;
    }
    setBusy(`cfg:${skuId}`);
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "configureRelease",
        args: [skuId, active, priceWei],
      });
      setLastTx({ label: `Updated ${fmtSku(skuId)} pricing and listing status`, hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function handleSettleExpired(purchaseId: bigint) {
    setTxError(undefined);
    setLastTx(undefined);
    setBusy(`settle:${purchaseId}`);
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "settlePurchase",
        args: [purchaseId],
      });
      setLastTx({ label: `Settled expired purchase #${purchaseId} and distributed splits`, hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function handleVerifyAction(fn: "verifyStudio" | "revokeStudio") {
    setTxError(undefined);
    setLastTx(undefined);
    const addr = targetStudio.trim();
    if (!isAddress(addr)) {
      setTxError("Enter a valid 0x studio wallet address.");
      return;
    }
    setBusy(fn);
    try {
      const hash = await write({
        address: STUDIOS_ADDRESS,
        abi: studiosAbi,
        functionName: fn,
        args: [addr as Address],
      });
      setLastTx({
        label: fn === "verifyStudio" ? `Verified studio ${short(addr)}` : `Revoked verification for ${short(addr)}`,
        hash,
      });
      setTargetStudio("");
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function handleCapSubmit(e: FormEvent) {
    e.preventDefault();
    setTxError(undefined);
    setLastTx(undefined);
    let capWei: bigint;
    try {
      capWei = parseUsd(newCapStr);
      if (capWei <= 0n) throw new Error();
    } catch {
      setTxError("Enter a positive tUSD8 price cap.");
      return;
    }
    setBusy("cap");
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "setMaxReleasePrice",
        args: [capWei],
      });
      setLastTx({ label: `Updated max release price cap to ${fmtUsd(capWei)} tUSD8`, hash });
      setNewCapStr("");
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  async function handleTogglePause() {
    if (!stats) return;
    setTxError(undefined);
    setLastTx(undefined);
    setBusy("pause");
    try {
      const fn = stats.paused ? "unpause" : "pause";
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: fn,
        args: [],
      });
      setLastTx({ label: stats.paused ? "Protocol unpaused" : "Protocol paused (refunds & claims remain open)", hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="space-y-8">
      <PageTitle
        kicker="COLLABORATOR LEDGER & OPERATOR CONTROLS"
        title="Studio & earnings desk"
        right={<LinkButton href="#/publish" variant="signal">Publish a release</LinkButton>}
      >
        <p>
          Pull settled <span className="font-mono text-carbon">tUSD8</span> collaborator shares, adjust prices or listing
          status on published releases, settle expired trial windows, and inspect live safety controls.
        </p>
      </PageTitle>

      {txError && <Notice tone="bad">{txError}</Notice>}
      {lastTx && (
        <Notice tone="ok">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{lastTx.label}</span>
            <TxLink hash={lastTx.hash} />
          </div>
        </Notice>
      )}

      {!contractsConfigured ? (
        <EmptyPlate title="Contracts not configured" action={<LinkButton href="#/">Back to catalog</LinkButton>}>
          Configure SplitPress addresses in app/.env.local to view collaborator earnings and safety controls.
        </EmptyPlate>
      ) : loading ? (
        <Loading>Loading studio ledger, settled collaborator balances, and safety parameters...</Loading>
      ) : error ? (
        <Notice tone="bad">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Could not load desk: {error}</span>
            <Button variant="secondary" onClick={reload}>
              Retry
            </Button>
          </div>
        </Notice>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Collaborator Earnings (works for co-authors even if they never published a release!) */}
          <Plate
            kicker="PULL-PAYMENT SPLITS"
            title="Collaborator earnings"
            right={
              account && studio.registeredAt > 0n ? (
                <Tag tone={studio.verified ? "verified" : "warn"}>
                  {studio.name} ({studio.verified ? "VERIFIED" : "UNVERIFIED"})
                </Tag>
              ) : undefined
            }
          >
            {!account ? (
              <EmptyPlate
                title="Connect a wallet to inspect earnings"
                action={
                  <Button variant="signal" onClick={() => connect().catch((e) => setTxError(errorMessage(e)))}>
                    Connect wallet
                  </Button>
                }
              >
                Any studio lead or co-author wallet credited on a settled release can withdraw tUSD8 directly from here.
              </EmptyPlate>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-6">
                <dl className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                  <div>
                    <dt className="font-mono text-xs text-graphite">Claimable balance now</dt>
                    <dd className="mt-1 font-mono text-3xl font-medium text-carbon">{fmtUsd(claimable)} tUSD8</dd>
                  </div>
                  <div>
                    <dt className="font-mono text-xs text-graphite">Lifetime settled splits</dt>
                    <dd className="mt-1 font-mono text-3xl font-medium text-carbon">{fmtUsd(totalEarned)} tUSD8</dd>
                  </div>
                </dl>

                <div className="space-y-2">
                  <Button variant="signal" disabled={claimable === 0n || Boolean(busy)} onClick={handleClaim}>
                    {busy === "claim" ? "Claiming..." : `Claim ${fmtUsd(claimable)} tUSD8`}
                  </Button>
                  <p className="font-mono text-xs text-graphite">Pull-claim remains callable even during emergency pause.</p>
                </div>
              </div>
            )}
          </Plate>

          {/* Section 2: Publisher Release Manager */}
          <Plate kicker="PUBLISHER CATALOG" title="My published releases">
            {!account ? (
              <p className="text-sm text-graphite">Connect a publisher wallet to manage prices and active listing state.</p>
            ) : published.length === 0 ? (
              <EmptyPlate
                title="No releases published by this wallet"
                action={
                  <LinkButton href="#/publish" variant="primary">
                    Publish your first release
                  </LinkButton>
                }
              >
                If you are a co-author on someone else's release, your split payouts still accumulate in Collaborator earnings above.
              </EmptyPlate>
            ) : (
              <div className="space-y-4">
                {published.map((r) => (
                  <ReleaseConfigRow
                    key={String(r.skuId)}
                    release={r}
                    busy={Boolean(busy)}
                    onSave={handleConfigureRelease}
                  />
                ))}
              </div>
            )}
          </Plate>

          {/* Section 3: Pending Trial Settlement Queue */}
          <Plate kicker="TRIAL SETTLEMENT QUEUE" title="Active trial escrows">
            {activeTrials.length === 0 ? (
              <p className="font-mono text-xs text-graphite">No active refundable trials currently waiting in escrow.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-carbon font-mono text-xs text-graphite">
                      <th className="py-2 pr-3 font-medium">Purchase</th>
                      <th className="py-2 pr-3 font-medium">Release</th>
                      <th className="py-2 pr-3 font-medium">Buyer</th>
                      <th className="py-2 pr-3 font-medium">Escrow</th>
                      <th className="py-2 pr-3 font-medium">Trial status</th>
                      <th className="py-2 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {activeTrials.map((p) => {
                      const rem = Number(p.trialEndsAt) - nowTs;
                      const expired = rem <= 0;
                      return (
                        <tr key={String(p.purchaseId)}>
                          <td className="py-3 pr-3 font-mono text-xs text-carbon">#{String(p.purchaseId)}</td>
                          <td className="py-3 pr-3">
                            <a href={`#/release/${p.skuId}`} className="underline underline-offset-4">
                              {fmtSku(p.skuId)}: {p.release.title}
                            </a>
                          </td>
                          <td className="py-3 pr-3 font-mono text-xs">
                            <AddressLink address={p.buyer} />
                          </td>
                          <td className="py-3 pr-3 font-mono text-xs font-medium text-carbon">
                            {fmtUsd(p.paidAmount)} tUSD8
                          </td>
                          <td className="py-3 pr-3 font-mono text-xs">
                            {expired ? (
                              <Tag tone="verified">READY TO SETTLE</Tag>
                            ) : (
                              <span className="text-amber">{fmtDuration(rem)} left</span>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            {expired ? (
                              <Button
                                variant="primary"
                                disabled={Boolean(busy)}
                                onClick={() => handleSettleExpired(p.purchaseId)}
                              >
                                {busy === `settle:${p.purchaseId}` ? "Settling..." : "Settle expired trial"}
                              </Button>
                            ) : (
                              <span className="font-mono text-xs text-graphite">Buyer holds refund option</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Plate>

          {/* Section 4: Operator Safety Console */}
          {stats && (
            <Plate
              kicker="CIRCUIT BREAKER & VERIFICATION"
              title="Operator safety controls"
              right={
                <Tag tone={stats.paused ? "signal" : "verified"}>
                  {stats.paused ? "PAUSED (REFUNDS OPEN)" : "PROTOCOL ACTIVE"}
                </Tag>
              }
            >
              <dl className="grid grid-cols-1 gap-4 border-b border-hairline pb-5 sm:grid-cols-4 font-mono text-xs">
                <div>
                  <dt className="text-graphite">Operator owner</dt>
                  <dd className="mt-1 text-carbon">
                    <AddressLink address={stats.owner} />
                  </dd>
                </div>
                <div>
                  <dt className="text-graphite">Max release cap</dt>
                  <dd className="mt-1 text-base font-medium text-carbon">{fmtUsd(stats.maxReleasePrice)} tUSD8</dd>
                </div>
                <div>
                  <dt className="text-graphite">Total trial reserve</dt>
                  <dd className="mt-1 text-base font-medium text-carbon">{fmtUsd(stats.totalTrialReserve)} tUSD8</dd>
                </div>
                <div>
                  <dt className="text-graphite">Unclaimed collaborator pool</dt>
                  <dd className="mt-1 text-base font-medium text-carbon">{fmtUsd(stats.totalClaimable)} tUSD8</dd>
                </div>
              </dl>

              {isPressOwner || isRegistryOwner ? (
                <div className="mt-5 space-y-6">
                  {isRegistryOwner && (
                    <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
                      <div className="sm:col-span-6">
                        <Field label="Studio wallet to verify or revoke">
                          <input
                            type="text"
                            value={targetStudio}
                            onChange={(e) => setTargetStudio(e.target.value)}
                            placeholder="0x..."
                            className={`${inputCls} font-mono text-sm`}
                          />
                        </Field>
                      </div>
                      <div className="flex flex-wrap gap-2 sm:col-span-6">
                        <Button variant="primary" disabled={Boolean(busy)} onClick={() => handleVerifyAction("verifyStudio")}>
                          {busy === "verifyStudio" ? "Verifying..." : "Verify studio"}
                        </Button>
                        <Button variant="danger" disabled={Boolean(busy)} onClick={() => handleVerifyAction("revokeStudio")}>
                          {busy === "revokeStudio" ? "Revoking..." : "Revoke verification"}
                        </Button>
                      </div>
                    </div>
                  )}

                  {isPressOwner && (
                    <div className="grid grid-cols-1 items-end gap-4 border-t border-hairline pt-5 sm:grid-cols-12">
                      <form onSubmit={handleCapSubmit} className="flex flex-wrap items-end gap-3 sm:col-span-7">
                        <div className="min-w-[180px] flex-1">
                          <Field label="New max release price (tUSD8)">
                            <input
                              type="number"
                              min="1"
                              step="1"
                              value={newCapStr}
                              onChange={(e) => setNewCapStr(e.target.value)}
                              placeholder="2000"
                              className={`${inputCls} font-mono text-sm`}
                            />
                          </Field>
                        </div>
                        <Button type="submit" variant="secondary" disabled={Boolean(busy)}>
                          {busy === "cap" ? "Updating..." : "Update price cap"}
                        </Button>
                      </form>

                      <div className="flex justify-start sm:col-span-5 sm:justify-end">
                        <Button
                          variant={stats.paused ? "primary" : "danger"}
                          disabled={Boolean(busy)}
                          onClick={handleTogglePause}
                        >
                          {busy === "pause"
                            ? "Updating..."
                            : stats.paused
                            ? "Unpause protocol"
                            : "Pause new listings & purchases"}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-4 text-sm text-graphite">
                  Connected wallet is not the operator owner (<AddressLink address={stats.owner} />). Safety metrics are
                  shown in read-only audit mode.
                </p>
              )}
            </Plate>
          )}
        </div>
      )}
    </div>
  );
}
