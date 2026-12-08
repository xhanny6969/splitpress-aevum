import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { isAddress, parseEventLogs, type Address, type Hash } from "viem";
import { pressAbi, studiosAbi } from "../abi";
import { PRESS_ADDRESS, STUDIOS_ADDRESS, contractsConfigured } from "../config";
import { readProtocolStats, readStudio, type Studio } from "../data";
import { errorMessage, fmtUsd, hashLabelToBytes32, parseUsd, sha256FileToBytes32 } from "../lib";
import {
  Button,
  EmptyPlate,
  Field,
  LinkButton,
  Loading,
  Notice,
  PageTitle,
  Plate,
  SplitMeter,
  Tag,
  TxLink,
  inputCls,
} from "../ui";
import { TX_EVENT, publicClient, useWallet } from "../wallet";

type DraftSplit = {
  id: number;
  account: string;
  pct: string;
};

const TRIAL_OPTIONS = [
  ["0", "Instant settlement (0 seconds, no refund window)"],
  ["1800", "30 minutes refundable trial"],
  ["3600", "1 hour refundable trial"],
  ["86400", "24 hours refundable trial"],
  ["259200", "3 days refundable trial"],
  ["604800", "7 days refundable trial"],
  ["1209600", "14 days refundable trial (max)"],
] as const;

export default function Publish() {
  const { account, connect, write } = useWallet();
  const [studio, setStudio] = useState<Studio>();
  const [maxPrice, setMaxPrice] = useState<bigint>();
  const [loading, setLoading] = useState(contractsConfigured);
  const [loadError, setLoadError] = useState<string>();

  // Studio registration form
  const [studioName, setStudioName] = useState("");
  const [studioBusy, setStudioBusy] = useState(false);
  const [studioError, setStudioError] = useState<string>();
  const [studioTx, setStudioTx] = useState<Hash>();

  // Release creation form
  const [title, setTitle] = useState("");
  const [versionTag, setVersionTag] = useState("v1.0.0");
  const [priceStr, setPriceStr] = useState("5.00");
  const [trialSecs, setTrialSecs] = useState("86400");
  const [maxSupplyStr, setMaxSupplyStr] = useState("0");
  const [artifactUri, setArtifactUri] = useState("");
  const [hashSeed, setHashSeed] = useState("");
  const [hashSource, setHashSource] = useState<"label" | "file">("label");
  const [splits, setSplits] = useState<DraftSplit[]>([{ id: 1, account: account || "", pct: "100" }]);
  const [nextRowId, setNextRowId] = useState(2);

  const [releaseBusy, setReleaseBusy] = useState(false);
  const [releaseError, setReleaseError] = useState<string>();
  const [createdInfo, setCreatedInfo] = useState<{ skuId?: bigint; hash: Hash }>();

  const load = useCallback(async () => {
    if (!contractsConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(undefined);
    try {
      const stats = await readProtocolStats();
      setMaxPrice(stats.maxReleasePrice);
      if (account) {
        const s = await readStudio(account);
        setStudio(s);
        setStudioName(s.name || "");
      } else {
        setStudio(undefined);
        setStudioName("");
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    setStudioError(undefined);
    setStudioTx(undefined);
    setReleaseError(undefined);
    setCreatedInfo(undefined);
    if (account) {
      setSplits([{ id: 1, account, pct: "100" }]);
      setNextRowId(2);
    }
  }, [account]);

  useEffect(() => {
    load();
    window.addEventListener(TX_EVENT, load);
    return () => window.removeEventListener(TX_EVENT, load);
  }, [load]);

  const computedDigest = hashLabelToBytes32(hashSeed || `${title}:${versionTag}`);

  const parsedBps = splits.map((row) => Math.round((Number(row.pct) || 0) * 100));
  const totalBps = parsedBps.reduce((a, b) => a + b, 0);
  const splitMeterPreview = splits
    .map((r, i) => ({ account: r.account.trim(), bps: parsedBps[i] }))
    .filter((x) => isAddress(x.account) && x.bps > 0)
    .map((x) => ({ account: x.account as Address, bps: x.bps }));

  async function handleFileHash(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const digest = await sha256FileToBytes32(file);
      setHashSeed(digest);
      setHashSource("file");
    } catch {
      setReleaseError("Could not hash the selected file in this browser.");
    }
  }

  function addRow() {
    if (splits.length >= 8) return;
    setSplits([...splits, { id: nextRowId, account: "", pct: "0" }]);
    setNextRowId((n) => n + 1);
  }

  function removeRow(id: number) {
    if (splits.length <= 1) return;
    setSplits(splits.filter((r) => r.id !== id));
  }

  function splitEvenly() {
    const count = splits.length;
    const base = Math.floor(10_000 / count);
    const rem = 10_000 - base * count;
    setSplits(
      splits.map((row, idx) => ({
        ...row,
        pct: ((base + (idx === 0 ? rem : 0)) / 100).toFixed(2),
      }))
    );
  }

  async function handleStudioSubmit(e: FormEvent) {
    e.preventDefault();
    setStudioError(undefined);
    setStudioTx(undefined);
    const trimmed = studioName.trim();
    if (!trimmed || trimmed.length > 64) {
      setStudioError("Studio name must be between 1 and 64 characters.");
      return;
    }
    setStudioBusy(true);
    try {
      const hash = await write({
        address: STUDIOS_ADDRESS,
        abi: studiosAbi,
        functionName: "registerStudio",
        args: [trimmed],
      });
      setStudioTx(hash);
    } catch (err) {
      setStudioError(errorMessage(err));
    } finally {
      setStudioBusy(false);
    }
  }

  async function handlePublishSubmit(e: FormEvent) {
    e.preventDefault();
    setReleaseError(undefined);
    setCreatedInfo(undefined);

    const t = title.trim();
    const v = versionTag.trim();
    const u = artifactUri.trim();
    if (t.length === 0 || t.length > 80) {
      setReleaseError("Release title must be 1 to 80 characters.");
      return;
    }
    if (v.length === 0 || v.length > 24) {
      setReleaseError("Version tag must be 1 to 24 characters.");
      return;
    }
    if (u.length > 200) {
      setReleaseError("Artifact URI must be 200 characters or shorter.");
      return;
    }

    let priceWei: bigint;
    try {
      priceWei = parseUsd(priceStr);
      if (priceWei <= 0n) throw new Error();
    } catch {
      setReleaseError("Enter a positive tUSD8 price.");
      return;
    }
    if (maxPrice && priceWei > maxPrice) {
      setReleaseError(`Price exceeds the operator safety cap (${fmtUsd(maxPrice)} tUSD8).`);
      return;
    }

    const supplyNum = Number(maxSupplyStr || "0");
    if (!Number.isInteger(supplyNum) || supplyNum < 0) {
      setReleaseError("Edition supply cap must be 0 (unlimited) or a positive whole number.");
      return;
    }

    const seen = new Set<string>();
    const onChainSplits: { account: Address; bps: number }[] = [];
    for (let i = 0; i < splits.length; i++) {
      const addr = splits[i].account.trim();
      const bps = parsedBps[i];
      if (!isAddress(addr)) {
        setReleaseError(`Collaborator #${i + 1} needs a valid 0x wallet address.`);
        return;
      }
      if (bps <= 0) {
        setReleaseError(`Collaborator #${i + 1} share must be greater than 0%.`);
        return;
      }
      if (seen.has(addr.toLowerCase())) {
        setReleaseError(`Duplicate wallet address detected (${addr}). Combine shares on one row.`);
        return;
      }
      seen.add(addr.toLowerCase());
      onChainSplits.push({ account: addr as Address, bps });
    }
    if (totalBps !== 10_000) {
      setReleaseError(`Collaborator shares currently total ${(totalBps / 100).toFixed(2)}% (${totalBps} bps). Must equal exactly 100.00% (10,000 bps).`);
      return;
    }

    setReleaseBusy(true);
    try {
      const hash = await write({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "createRelease",
        args: [
          priceWei,
          BigInt(trialSecs),
          supplyNum,
          t,
          v,
          u,
          computedDigest,
          onChainSplits,
        ],
      });
      const receipt = await publicClient.getTransactionReceipt({ hash });
      const createdLogs = parseEventLogs({
        abi: pressAbi,
        logs: receipt.logs,
        eventName: "ReleaseCreated",
      });
      const skuId = createdLogs[0]?.args?.skuId as bigint | undefined;
      setCreatedInfo({ skuId, hash });
    } catch (err) {
      setReleaseError(errorMessage(err));
    } finally {
      setReleaseBusy(false);
    }
  }

  const registered = Boolean(studio && studio.registeredAt > 0n);

  return (
    <div className="space-y-8">
      <PageTitle
        kicker="STUDIO REGISTRY & RELEASE PRESS"
        title="Publish a release"
        right={<LinkButton href="#/desk">Studio & earnings</LinkButton>}
      >
        <p>
          Register a publisher name on <span className="font-mono text-carbon">StudioRegistry</span>, define up to 8
          collaborator split shares totaling 100.00%, and mint an ERC-1155 license catalog entry on QDay Aevum.
        </p>
      </PageTitle>

      {!contractsConfigured ? (
        <EmptyPlate title="Contracts not configured" action={<LinkButton href="#/">Back to catalog</LinkButton>}>
          Deploy SplitPress or configure app/.env.local before publishing releases.
        </EmptyPlate>
      ) : !account ? (
        <EmptyPlate
          title="Connect your publisher wallet"
          action={
            <Button variant="signal" onClick={() => connect().catch((e) => setStudioError(errorMessage(e)))}>
              Connect wallet
            </Button>
          }
        >
          Studio registration and release publication sign transactions directly from your connected wallet.
        </EmptyPlate>
      ) : loading ? (
        <Loading>Checking studio registration and protocol parameters...</Loading>
      ) : loadError ? (
        <Notice tone="bad">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Could not load publisher state: {loadError}</span>
            <Button variant="secondary" onClick={load}>
              Retry
            </Button>
          </div>
        </Notice>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Studio Profile */}
          <Plate
            kicker="STEP 01 // PUBLISHER IDENTITY"
            title="Studio profile"
            right={
              <Tag tone={studio?.verified ? "verified" : registered ? "warn" : "neutral"}>
                {studio?.verified ? "VERIFIED STUDIO" : registered ? "REGISTERED (UNVERIFIED)" : "NOT REGISTERED"}
              </Tag>
            }
          >
            {studio?.verified && (
              <div className="mb-4">
                <Notice tone="info">
                  Renaming a verified studio automatically clears verification until the operator re-verifies your new display name.
                </Notice>
              </div>
            )}

            <form onSubmit={handleStudioSubmit} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <Field label="Studio display name" hint="Up to 64 characters stored in StudioRegistry.">
                  <input
                    type="text"
                    maxLength={64}
                    value={studioName}
                    onChange={(e) => setStudioName(e.target.value)}
                    placeholder="e.g. Kinetik Audio Lab"
                    className={inputCls}
                  />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Button type="submit" variant="primary" disabled={studioBusy} className="w-full">
                  {studioBusy ? "Saving studio..." : registered ? "Rename studio" : "Register studio"}
                </Button>
              </div>
            </form>

            {studioError && (
              <div className="mt-4">
                <Notice tone="bad">{studioError}</Notice>
              </div>
            )}
            {studioTx && (
              <div className="mt-4">
                <Notice tone="ok">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>Studio profile updated on-chain.</span>
                    <TxLink hash={studioTx} />
                  </div>
                </Notice>
              </div>
            )}
          </Plate>

          {/* Section 2: Release & Collaborator Split Sheet */}
          <Plate
            kicker="STEP 02 // ERC-1155 EDITION & SPLIT TABLE"
            title="New release specification"
            right={maxPrice ? <span className="font-mono text-xs text-graphite">Cap: {fmtUsd(maxPrice)} tUSD8</span> : undefined}
          >
            {!registered && (
              <div className="mb-5">
                <Notice tone="warn">
                  Register a studio profile in Step 01 before publishing your first release.
                </Notice>
              </div>
            )}

            <form onSubmit={handlePublishSubmit} className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-8">
                  <Field label="Release title" hint="1 to 80 characters. Rendered inside the on-chain SVG keycard.">
                    <input
                      type="text"
                      maxLength={80}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Aevum Neural Foley Pack"
                      className={inputCls}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-4">
                  <Field label="Version / edition tag" hint="Up to 24 characters.">
                    <input
                      type="text"
                      maxLength={24}
                      value={versionTag}
                      onChange={(e) => setVersionTag(e.target.value)}
                      placeholder="v1.0.0"
                      className={`${inputCls} font-mono text-sm`}
                    />
                  </Field>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="License price (tUSD8)" hint={maxPrice ? `Max ${fmtUsd(maxPrice)} tUSD8` : undefined}>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={priceStr}
                    onChange={(e) => setPriceStr(e.target.value)}
                    className={`${inputCls} font-mono text-sm`}
                  />
                </Field>

                <Field label="Refundable trial window">
                  <select
                    value={trialSecs}
                    onChange={(e) => setTrialSecs(e.target.value)}
                    className={inputCls}
                  >
                    {TRIAL_OPTIONS.map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Max edition supply" hint="0 for unlimited copies.">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={maxSupplyStr}
                    onChange={(e) => setMaxSupplyStr(e.target.value)}
                    className={`${inputCls} font-mono text-sm`}
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Artifact URL" hint="Repository, tarball, or IPFS pointer (max 200 chars).">
                  <input
                    type="text"
                    maxLength={200}
                    value={artifactUri}
                    onChange={(e) => setArtifactUri(e.target.value)}
                    placeholder="https://github.com/..."
                    className={`${inputCls} font-mono text-sm`}
                  />
                </Field>
                <Field
                  label="Content digest (32-byte 0x hex, file SHA-256, or release label)"
                  hint={`${hashSource === "file" ? "SHA-256 of local file" : "Keccak-256 of release label"}: ${computedDigest.slice(0, 18)}...`}
                >
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={hashSeed}
                      onChange={(e) => {
                        setHashSeed(e.target.value);
                        setHashSource("label");
                      }}
                      placeholder="Paste 0x... digest or type release label"
                      className={`${inputCls} font-mono text-sm`}
                    />
                    <input
                      type="file"
                      aria-label="Compute local SHA-256 from file (stays in browser)"
                      onChange={handleFileHash}
                      className="block w-full font-mono text-xs text-graphite file:mr-3 file:min-h-11 file:rounded-[2px] file:border file:border-carbon file:bg-canvas file:px-3 file:text-xs file:font-medium file:text-carbon"
                    />
                  </div>
                </Field>
              </div>

              {/* Collaborator Split Editor */}
              <div className="space-y-4 border-t border-carbon pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xl text-carbon">Collaborator split sheet (1 to 8 wallets)</h3>
                    <p className="text-xs text-graphite">
                      Total must equal exactly 100.00% (10,000 bps). Wallet #1 receives any integer division remainder.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={splitEvenly}>
                      Split evenly
                    </Button>
                    <Button variant="secondary" disabled={splits.length >= 8} onClick={addRow}>
                      Add collaborator
                    </Button>
                  </div>
                </div>

                <div className="space-y-3">
                  {splits.map((row, idx) => (
                    <div key={row.id} className="grid grid-cols-1 items-end gap-3 border border-hairline bg-canvas p-3 sm:grid-cols-12">
                      <div className="sm:col-span-7">
                        <Field label={`Wallet #${idx + 1}${idx === 0 ? " (Lead)" : ""}`}>
                          <input
                            type="text"
                            value={row.account}
                            onChange={(e) =>
                              setSplits(splits.map((s) => (s.id === row.id ? { ...s, account: e.target.value } : s)))
                            }
                            placeholder="0x..."
                            className={`${inputCls} font-mono text-sm`}
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-3">
                        <Field label="Share (%)">
                          <input
                            type="number"
                            min="0.01"
                            max="100"
                            step="0.01"
                            value={row.pct}
                            onChange={(e) =>
                              setSplits(splits.map((s) => (s.id === row.id ? { ...s, pct: e.target.value } : s)))
                            }
                            className={`${inputCls} font-mono text-sm`}
                          />
                        </Field>
                      </div>
                      <div className="sm:col-span-2">
                        <Button
                          variant="secondary"
                          disabled={splits.length <= 1}
                          onClick={() => removeRow(row.id)}
                          className="w-full"
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="rounded-[2px] border border-hairline bg-plate p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                    <span className="text-graphite">Live split distribution preview</span>
                    <span className={totalBps === 10_000 ? "font-medium text-forest" : "font-medium text-[#8a1c07]"}>
                      Total: {(totalBps / 100).toFixed(2)}% ({totalBps} / 10,000 bps)
                    </span>
                  </div>
                  <SplitMeter splits={splitMeterPreview} />
                </div>
              </div>

              {releaseError && <Notice tone="bad">{releaseError}</Notice>}

              {createdInfo && (
                <Notice tone="ok">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span>
                      Release published{createdInfo.skuId ? ` as SKU-${String(createdInfo.skuId).padStart(4, "0")}` : ""}.{" "}
                      <TxLink hash={createdInfo.hash} />
                    </span>
                    {createdInfo.skuId && (
                      <LinkButton href={`#/release/${createdInfo.skuId}`} variant="primary">
                        Inspect published release
                      </LinkButton>
                    )}
                  </div>
                </Notice>
              )}

              <Button type="submit" variant="signal" disabled={releaseBusy || !registered}>
                {releaseBusy ? "Publishing on-chain..." : "Publish release on-chain"}
              </Button>
            </form>
          </Plate>
        </div>
      )}
    </div>
  );
}
