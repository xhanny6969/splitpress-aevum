import { useEffect, useState } from "react";
import { isAddress, type Address, type Hash } from "viem";
import { pressAbi } from "../abi";
import { PRESS_ADDRESS, contractsConfigured } from "../config";
import { useBuyerPortfolio } from "../data";
import { errorMessage, fmtDate, fmtDuration, fmtSku, fmtUsd, short } from "../lib";
import {
  Button,
  EmptyPlate,
  Field,
  Keycard,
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

export default function Licenses() {
  const { account, connect, write } = useWallet();
  const { purchases, ownedBalances, loading, error, reload } = useBuyerPortfolio(account);
  const [nowTs, setNowTs] = useState(() => Math.floor(Date.now() / 1000));
  const [busyId, setBusyId] = useState<string>();
  const [confirmRefundId, setConfirmRefundId] = useState<string>();
  const [txError, setTxError] = useState<string>();
  const [lastTx, setLastTx] = useState<{ label: string; hash: Hash }>();

  // Transfer sealed ERC-1155 license state
  const [transferSku, setTransferSku] = useState<string>();
  const [recipientInput, setRecipientInput] = useState("");
  const [qtyInput, setQtyInput] = useState("1");

  useEffect(() => {
    setConfirmRefundId(undefined);
    setTransferSku(undefined);
    setTxError(undefined);
    setLastTx(undefined);
  }, [account]);

  useEffect(() => {
    const id = setInterval(() => setNowTs(Math.floor(Date.now() / 1000)), 15_000);
    return () => clearInterval(id);
  }, []);

  async function handleRefund(purchaseId: bigint) {
    setTxError(undefined);
    setLastTx(undefined);
    setBusyId(`refund:${purchaseId}`);
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "refundTrial",
        args: [purchaseId],
      });
      setConfirmRefundId(undefined);
      setLastTx({ label: `Refunded purchase #${purchaseId} (100% tUSD8 returned)`, hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusyId(undefined);
    }
  }

  async function handleSettle(purchaseId: bigint) {
    setTxError(undefined);
    setLastTx(undefined);
    setBusyId(`settle:${purchaseId}`);
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "settlePurchase",
        args: [purchaseId],
      });
      setLastTx({ label: `Sealed license #${purchaseId} & released collaborator splits`, hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusyId(undefined);
    }
  }

  async function handleTransfer(skuId: bigint, maxUnlocked: bigint) {
    if (!account) return;
    setTxError(undefined);
    setLastTx(undefined);
    const to = recipientInput.trim();
    if (!isAddress(to)) {
      setTxError("Enter a valid 0x recipient address before transferring.");
      return;
    }
    let qty: bigint;
    try {
      qty = BigInt(qtyInput.trim() || "1");
      if (qty < 1n || qty > maxUnlocked) throw new Error();
    } catch {
      setTxError(`Quantity must be between 1 and ${String(maxUnlocked)} transferable unit(s).`);
      return;
    }

    setBusyId(`transfer:${skuId}`);
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "safeTransferFrom",
        args: [account, to as Address, skuId, qty, "0x"],
      });
      setTransferSku(undefined);
      setRecipientInput("");
      setQtyInput("1");
      setLastTx({ label: `Transferred ${String(qty)} unit(s) of ${fmtSku(skuId)}`, hash });
    } catch (e) {
      setTxError(errorMessage(e));
    } finally {
      setBusyId(undefined);
    }
  }

  return (
    <div className="space-y-8">
      <PageTitle
        kicker="ERC-1155 LICENSE KEYCARDS"
        title="My licenses & trial escrows"
        right={<LinkButton href="#/">Browse catalog</LinkButton>}
      >
        <p>
          Active trial keycards are transfer-locked and backed 1:1 in <span className="font-mono text-carbon">tUSD8</span>{" "}
          trial reserve. Burn within the trial window for a full refund, or seal to unlock secondary ERC-1155 transfers.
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
        <EmptyPlate title="Contracts not configured" action={<LinkButton href="#/">Return to catalog</LinkButton>}>
          Configure SplitPress addresses in app/.env.local to inspect wallet keycards.
        </EmptyPlate>
      ) : !account ? (
        <EmptyPlate
          title="Connect a wallet to view licenses"
          action={
            <Button variant="signal" onClick={() => connect().catch((e) => setTxError(errorMessage(e)))}>
              Connect wallet
            </Button>
          }
        >
          Your minted ERC-1155 keycards, active trial countdowns, and transferrable balances load directly from QDay Aevum.
        </EmptyPlate>
      ) : loading ? (
        <Loading>Loading your ERC-1155 purchases and license inventory...</Loading>
      ) : error ? (
        <Notice tone="bad">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Could not load licenses: {error}</span>
            <Button variant="secondary" onClick={reload}>
              Retry
            </Button>
          </div>
        </Notice>
      ) : purchases.length === 0 && ownedBalances.length === 0 ? (
        <EmptyPlate
          title="No licenses held by this wallet yet"
          action={
            <LinkButton href="#/" variant="signal">
              Mint a license from catalog
            </LinkButton>
          }
        >
          Mint any catalog release with 1-signature EIP-3009 or ERC-20 checkout to receive an on-chain ERC-1155 keycard.
        </EmptyPlate>
      ) : (
        <div className="space-y-10">
          {purchases.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-2xl text-carbon">Purchase history & trial actions</h2>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {purchases.map((p) => {
                  const inTrial = p.status === 1;
                  const refunded = p.status === 3;
                  const heldEntry = ownedBalances.find((b) => b.skuId === p.skuId);
                  const stillHeld = Boolean(heldEntry && heldEntry.balance > 0n);
                  const remaining = Number(p.trialEndsAt) - nowTs;
                  const canRefund = inTrial && remaining > 0;
                  const confirming = confirmRefundId === String(p.purchaseId);

                  return (
                    <Keycard
                      key={String(p.purchaseId)}
                      serial={`${fmtSku(p.skuId)} // PURCHASE #${p.purchaseId}`}
                      badge={
                        <div className="flex flex-wrap gap-1.5">
                          <Tag tone={refunded || (!inTrial && !stillHeld) ? "neutral" : inTrial ? "warn" : "verified"}>
                            {refunded
                              ? "REFUNDED (BURNED)"
                              : inTrial
                              ? "IN TRIAL (LOCKED)"
                              : stillHeld
                              ? "SEALED & TRANSFERABLE"
                              : "SETTLED (TRANSFERRED)"}
                          </Tag>
                          <Tag tone="carbon">{p.paidViaAuth ? "EIP-3009" : "ERC-20 BUY"}</Tag>
                        </div>
                      }
                      footer={
                        inTrial ? (
                          <div className="space-y-3">
                            <div className="flex flex-wrap gap-2">
                              {canRefund && !confirming && (
                                <Button
                                  variant="danger"
                                  disabled={Boolean(busyId)}
                                  onClick={() => setConfirmRefundId(String(p.purchaseId))}
                                >
                                  Return & refund 100% tUSD8
                                </Button>
                              )}
                              <Button
                                variant="primary"
                                disabled={Boolean(busyId)}
                                onClick={() => handleSettle(p.purchaseId)}
                              >
                                {busyId === `settle:${p.purchaseId}`
                                  ? "Settling..."
                                  : canRefund
                                  ? "Seal license & release splits"
                                  : "Settle expired trial & unlock"}
                              </Button>
                            </div>
                            {canRefund && confirming && (
                              <div className="rounded-[2px] border border-signal bg-signal-wash p-3 text-xs text-[#8a1c07]">
                                <p className="font-medium">
                                  Confirm burning ERC-1155 keycard #{String(p.purchaseId)} to refund {fmtUsd(p.paidAmount)}{" "}
                                  tUSD8?
                                </p>
                                <div className="mt-2 flex flex-wrap gap-2">
                                  <Button
                                    variant="signal"
                                    disabled={Boolean(busyId)}
                                    onClick={() => handleRefund(p.purchaseId)}
                                  >
                                    {busyId === `refund:${p.purchaseId}` ? "Burning & refunding..." : "Confirm burn & refund"}
                                  </Button>
                                  <Button variant="secondary" onClick={() => setConfirmRefundId(undefined)}>
                                    Keep license
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-graphite">
                            <span>{refunded ? "License burned and tUSD8 refunded" : "Settled and splits credited"}</span>
                            <a
                              href={`#/release/${p.skuId}`}
                              className="font-mono text-carbon underline underline-offset-4"
                            >
                              View SKU details
                            </a>
                          </div>
                        )
                      }
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h3 className="text-xl text-carbon">{p.release.title}</h3>
                          <span className="font-mono text-base font-medium text-carbon">
                            {fmtUsd(p.paidAmount)} tUSD8
                          </span>
                        </div>
                        <dl className="grid grid-cols-2 gap-3 border-y border-hairline py-2.5 font-mono text-xs">
                          <div>
                            <dt className="text-graphite">Minted at</dt>
                            <dd className="text-carbon">{fmtDate(p.boughtAt)}</dd>
                          </div>
                          <div>
                            <dt className="text-graphite">Trial window</dt>
                            <dd className="text-carbon">
                              {!inTrial
                                ? refunded
                                  ? "Refunded"
                                  : "Settled"
                                : remaining > 0
                                ? `${fmtDuration(remaining)} left`
                                : "Window ended (ready to settle)"}
                            </dd>
                          </div>
                        </dl>
                        {!refunded && p.release.artifactUri && (
                          <div className="font-mono text-xs">
                            <p className="text-graphite">Artifact delivery URI</p>
                            <p className="mt-0.5 break-all text-carbon">{p.release.artifactUri}</p>
                            <p className="mt-1 break-all text-graphite">Digest: {p.release.contentHash}</p>
                          </div>
                        )}
                      </div>
                    </Keycard>
                  );
                })}
              </div>
            </section>
          )}

          {ownedBalances.length > 0 && (
            <Plate kicker="ON-CHAIN ERC-1155 BALANCES" title="Held & transferable license inventory" headingLevel="h2">
              <div className="space-y-4">
                {ownedBalances.map((b) => {
                  const openTransfer = transferSku === String(b.skuId);
                  return (
                    <div key={String(b.skuId)} className="border-b border-hairline pb-4 last:border-b-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs text-graphite">
                            {fmtSku(b.skuId)} // {b.release.versionTag}
                          </p>
                          <p className="font-display text-lg font-medium text-carbon">{b.release.title}</p>
                          <p className="mt-1 font-mono text-xs text-graphite">
                            Total held: <strong className="text-carbon">{String(b.balance)}</strong> | Locked in trial:{" "}
                            <strong className="text-amber">{String(b.locked)}</strong> | Transferable:{" "}
                            <strong className="text-forest">{String(b.unlocked)}</strong>
                          </p>
                        </div>
                        {b.unlocked > 0n ? (
                          <Button
                            variant="secondary"
                            onClick={() => setTransferSku(openTransfer ? undefined : String(b.skuId))}
                          >
                            {openTransfer ? "Cancel transfer" : "Transfer sealed license"}
                          </Button>
                        ) : (
                          <Tag tone="warn">SEAL FIRST TO TRANSFER</Tag>
                        )}
                      </div>

                      {openTransfer && b.unlocked > 0n && (
                        <div className="mt-4 grid grid-cols-1 gap-3 border border-hairline bg-canvas p-4 sm:grid-cols-12">
                          <div className="sm:col-span-6">
                            <Field label="Recipient wallet address">
                              <input
                                type="text"
                                value={recipientInput}
                                onChange={(e) => setRecipientInput(e.target.value)}
                                placeholder="0x..."
                                className={`${inputCls} font-mono text-sm`}
                              />
                            </Field>
                          </div>
                          <div className="sm:col-span-3">
                            <Field label={`Quantity (max ${String(b.unlocked)})`}>
                              <input
                                type="number"
                                min={1}
                                max={Number(b.unlocked)}
                                value={qtyInput}
                                onChange={(e) => setQtyInput(e.target.value)}
                                className={`${inputCls} font-mono text-sm`}
                              />
                            </Field>
                          </div>
                          <div className="flex items-end sm:col-span-3">
                            <Button
                              variant="primary"
                              disabled={Boolean(busyId)}
                              onClick={() => handleTransfer(b.skuId, b.unlocked)}
                              className="w-full"
                            >
                              {busyId === `transfer:${b.skuId}` ? "Sending..." : `Send to ${short(recipientInput) || "wallet"}`}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Plate>
          )}
        </div>
      )}
    </div>
  );
}
