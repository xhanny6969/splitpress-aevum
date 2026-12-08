import { useCallback, useEffect, useState } from "react";
import type { Address } from "viem";
import { erc20Abi, pressAbi, studiosAbi } from "./abi";
import { DEPLOY_BLOCK, PRESS_ADDRESS, STUDIOS_ADDRESS, TUSD8_ADDRESS, contractsConfigured } from "./config";
import { TX_EVENT, publicClient } from "./wallet";

export type Studio = {
  name: string;
  verified: boolean;
  registeredAt: bigint;
  updatedAt: bigint;
};

export type SplitItem = {
  account: Address;
  bps: number;
  studioName?: string;
};

export type ReleaseItem = {
  skuId: bigint;
  publisher: Address;
  price: bigint;
  trialWindow: bigint;
  maxSupply: number;
  activeSupply: number;
  createdAt: bigint;
  active: boolean;
  totalSettled: bigint;
  title: string;
  versionTag: string;
  artifactUri: string;
  contentHash: `0x${string}`;
  studio: Studio;
  splits: SplitItem[];
};

export type PurchaseItem = {
  purchaseId: bigint;
  skuId: bigint;
  buyer: Address;
  paidAmount: bigint;
  boughtAt: bigint;
  trialEndsAt: bigint;
  status: number; // 1 = InTrial, 2 = Settled, 3 = Refunded
  paidViaAuth: boolean;
  release: ReleaseItem;
};

export type OwnedSkuBalance = {
  skuId: bigint;
  balance: bigint;
  locked: bigint;
  unlocked: bigint;
  release: ReleaseItem;
};

export type ProtocolStats = {
  releaseCount: bigint;
  purchaseCount: bigint;
  totalTrialReserve: bigint;
  totalClaimable: bigint;
  maxReleasePrice: bigint;
  paused: boolean;
  owner: Address;
};

export type LicenseCheckResult = {
  holder: Address;
  skuId: bigint;
  hasLicense: boolean;
  balance: bigint;
  locked: bigint;
  unlocked: bigint;
  release: ReleaseItem;
  svgImageUri?: string;
};

export type AuditReceipt = { action: string; hash: string; blockNumber?: bigint };

export type ReceiptScanResult = {
  receipts: AuditReceipt[];
  oldestScanned: bigint;
  hasMore: boolean;
  error?: string;
};

const EMPTY_STUDIO: Studio = { name: "", verified: false, registeredAt: 0n, updatedAt: 0n };

export async function readStudio(addr: Address): Promise<Studio> {
  if (!contractsConfigured) return EMPTY_STUDIO;
  const res = (await publicClient.readContract({
    address: STUDIOS_ADDRESS,
    abi: studiosAbi,
    functionName: "getStudio",
    args: [addr],
  })) as Studio;
  return {
    name: res.name,
    verified: Boolean(res.verified),
    registeredAt: BigInt(res.registeredAt),
    updatedAt: BigInt(res.updatedAt),
  };
}

export async function readReleaseFull(skuId: bigint): Promise<ReleaseItem> {
  const [raw, rawSplits] = await Promise.all([
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "getRelease",
      args: [skuId],
    }) as Promise<{
      publisher: Address;
      price: bigint;
      trialWindow: bigint;
      maxSupply: number;
      activeSupply: number;
      createdAt: bigint;
      active: boolean;
      totalSettled: bigint;
      title: string;
      versionTag: string;
      artifactUri: string;
      contentHash: `0x${string}`;
    }>,
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "getSplits",
      args: [skuId],
    }) as Promise<readonly { account: Address; bps: number }[]>,
  ]);

  const uniqueAddrs = Array.from(new Set([raw.publisher, ...rawSplits.map((s) => s.account)]));
  const studioEntries = await Promise.all(uniqueAddrs.map(async (a) => [a.toLowerCase(), await readStudio(a)] as const));
  const studioMap = new Map<string, Studio>(studioEntries);

  const studio = studioMap.get(raw.publisher.toLowerCase()) || EMPTY_STUDIO;
  const splits: SplitItem[] = rawSplits.map((s) => ({
    account: s.account,
    bps: Number(s.bps),
    studioName: studioMap.get(s.account.toLowerCase())?.name || undefined,
  }));

  return {
    skuId,
    publisher: raw.publisher,
    price: BigInt(raw.price),
    trialWindow: BigInt(raw.trialWindow),
    maxSupply: Number(raw.maxSupply),
    activeSupply: Number(raw.activeSupply),
    createdAt: BigInt(raw.createdAt),
    active: Boolean(raw.active),
    totalSettled: BigInt(raw.totalSettled),
    title: raw.title,
    versionTag: raw.versionTag,
    artifactUri: raw.artifactUri,
    contentHash: raw.contentHash,
    studio,
    splits,
  };
}

export async function readProtocolStats(): Promise<ProtocolStats> {
  const [releaseCount, purchaseCount, totalTrialReserve, totalClaimable, maxReleasePrice, paused, owner] =
    await Promise.all([
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "releaseCount" }),
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "purchaseCount" }),
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "totalTrialReserve" }),
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "totalClaimable" }),
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "maxReleasePrice" }),
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "paused" }),
      publicClient.readContract({ address: PRESS_ADDRESS, abi: pressAbi, functionName: "owner" }),
    ]);
  return {
    releaseCount: releaseCount as bigint,
    purchaseCount: purchaseCount as bigint,
    totalTrialReserve: totalTrialReserve as bigint,
    totalClaimable: totalClaimable as bigint,
    maxReleasePrice: maxReleasePrice as bigint,
    paused: Boolean(paused),
    owner: owner as Address,
  };
}

export async function checkLicenseOnChain(holder: Address, skuId: bigint): Promise<LicenseCheckResult> {
  const [release, hasLicense, balance, locked, unlocked, tokenUri] = await Promise.all([
    readReleaseFull(skuId),
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "hasActiveLicense",
      args: [holder, skuId],
    }) as Promise<boolean>,
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "balanceOf",
      args: [holder, skuId],
    }) as Promise<bigint>,
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "lockedUnits",
      args: [holder, skuId],
    }) as Promise<bigint>,
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "unlockedBalanceOf",
      args: [holder, skuId],
    }) as Promise<bigint>,
    publicClient.readContract({
      address: PRESS_ADDRESS,
      abi: pressAbi,
      functionName: "uri",
      args: [skuId],
    }) as Promise<string>,
  ]);

  let svgImageUri: string | undefined;
  if (tokenUri.startsWith("data:application/json;base64,")) {
    try {
      const json = JSON.parse(atob(tokenUri.slice("data:application/json;base64,".length))) as { image?: string };
      svgImageUri = json.image;
    } catch {
      svgImageUri = undefined;
    }
  }

  return { holder, skuId, hasLicense, balance, locked, unlocked, release, svgImageUri };
}

/**
 * Reads on-chain lifecycle events for a release in <= 900-block chunks using indexed skuId
 * filters to stay inside QDay Aevum's eth_getLogs block-range cap without swallowing errors.
 */
export async function readReleaseReceipts(
  skuId: bigint,
  options?: { startBlock?: bigint; maxChunks?: number }
): Promise<ReceiptScanResult> {
  if (!contractsConfigured) return { receipts: [], oldestScanned: 0n, hasMore: false };
  const maxChunks = options?.maxChunks ?? 15;
  const chunkSize = 899n;
  try {
    const head = options?.startBlock !== undefined ? options.startBlock : await publicClient.getBlockNumber();
    const floor = DEPLOY_BLOCK > 0n ? DEPLOY_BLOCK : 0n;
    const out: AuditReceipt[] = [];
    let toBlock = head;
    let oldestScanned = head;
    let chunks = 0;

    while (toBlock >= floor && chunks < maxChunks) {
      const fromBlock = toBlock > floor + chunkSize ? toBlock - chunkSize : floor;
      const [created, bought, refunded, settled] = await Promise.all([
        publicClient.getContractEvents({
          address: PRESS_ADDRESS,
          abi: pressAbi,
          eventName: "ReleaseCreated",
          args: { skuId },
          fromBlock,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: PRESS_ADDRESS,
          abi: pressAbi,
          eventName: "LicensePurchased",
          args: { skuId },
          fromBlock,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: PRESS_ADDRESS,
          abi: pressAbi,
          eventName: "TrialRefunded",
          args: { skuId },
          fromBlock,
          toBlock,
        }),
        publicClient.getContractEvents({
          address: PRESS_ADDRESS,
          abi: pressAbi,
          eventName: "PurchaseSettled",
          args: { skuId },
          fromBlock,
          toBlock,
        }),
      ]);

      for (const log of created) {
        if (log.transactionHash) out.push({ action: "Release published on-chain", hash: log.transactionHash, blockNumber: log.blockNumber ?? undefined });
      }
      for (const log of bought) {
        if (log.transactionHash) {
          const paidViaAuth = Boolean((log.args as { paidViaAuth?: boolean }).paidViaAuth);
          out.push({
            action: paidViaAuth ? "License minted via EIP-3009" : "License minted via ERC-20 buy",
            hash: log.transactionHash,
            blockNumber: log.blockNumber ?? undefined,
          });
        }
      }
      for (const log of refunded) {
        if (log.transactionHash) out.push({ action: "Trial burned & 100% tUSD8 refunded", hash: log.transactionHash, blockNumber: log.blockNumber ?? undefined });
      }
      for (const log of settled) {
        if (log.transactionHash) out.push({ action: "License sealed & splits credited", hash: log.transactionHash, blockNumber: log.blockNumber ?? undefined });
      }

      oldestScanned = fromBlock;
      chunks += 1;
      if (fromBlock === 0n || fromBlock <= floor) break;
      toBlock = fromBlock - 1n;
    }

    const sorted = out.sort((a, b) => Number((b.blockNumber || 0n) - (a.blockNumber || 0n)));
    return { receipts: sorted, oldestScanned, hasMore: oldestScanned > floor };
  } catch (e) {
    return {
      receipts: [],
      oldestScanned: options?.startBlock ?? 0n,
      hasMore: false,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export function useCatalog(includeInactive = false) {
  const [releases, setReleases] = useState<ReleaseItem[]>([]);
  const [stats, setStats] = useState<ProtocolStats>();
  const [loading, setLoading] = useState(contractsConfigured);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!contractsConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const st = await readProtocolStats();
      setStats(st);
      const ids: bigint[] = [];
      for (let i = st.releaseCount; i >= 1n && ids.length < 200; i--) ids.push(i);
      const items = await Promise.all(ids.map(readReleaseFull));
      setReleases(includeInactive ? items : items.filter((r) => r.active));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [includeInactive]);

  useEffect(() => {
    reload();
    window.addEventListener(TX_EVENT, reload);
    return () => window.removeEventListener(TX_EVENT, reload);
  }, [reload]);

  return { releases, stats, loading, error, reload };
}

export function useBuyerPortfolio(account?: Address) {
  const [purchases, setPurchases] = useState<PurchaseItem[]>([]);
  const [ownedBalances, setOwnedBalances] = useState<OwnedSkuBalance[]>([]);
  const [loading, setLoading] = useState(Boolean(contractsConfigured && account));
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!contractsConfigured || !account) {
      setPurchases([]);
      setOwnedBalances([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const [purchaseIds, releaseCount] = await Promise.all([
        publicClient.readContract({
          address: PRESS_ADDRESS,
          abi: pressAbi,
          functionName: "getBuyerPurchases",
          args: [account],
        }) as Promise<readonly bigint[]>,
        publicClient.readContract({
          address: PRESS_ADDRESS,
          abi: pressAbi,
          functionName: "releaseCount",
        }) as Promise<bigint>,
      ]);

      const skuIds: bigint[] = [];
      for (let s = 1n; s <= releaseCount && skuIds.length < 200; s++) skuIds.push(s);

      const releaseMap = new Map<string, ReleaseItem>();
      await Promise.all(
        skuIds.map(async (s) => {
          releaseMap.set(String(s), await readReleaseFull(s));
        })
      );

      const orderedIds = [...purchaseIds].reverse();
      const pItems = await Promise.all(
        orderedIds.map(async (pid) => {
          const raw = (await publicClient.readContract({
            address: PRESS_ADDRESS,
            abi: pressAbi,
            functionName: "getPurchase",
            args: [pid],
          })) as {
            skuId: bigint;
            buyer: Address;
            paidAmount: bigint;
            boughtAt: bigint;
            trialEndsAt: bigint;
            status: number;
            paidViaAuth: boolean;
          };
          const rel = releaseMap.get(String(raw.skuId)) || (await readReleaseFull(raw.skuId));
          return {
            purchaseId: pid,
            skuId: raw.skuId,
            buyer: raw.buyer,
            paidAmount: raw.paidAmount,
            boughtAt: raw.boughtAt,
            trialEndsAt: raw.trialEndsAt,
            status: Number(raw.status),
            paidViaAuth: Boolean(raw.paidViaAuth),
            release: rel,
          };
        })
      );

      const balChecks = await Promise.all(
        skuIds.map(async (skuId) => {
          const [balance, locked, unlocked] = await Promise.all([
            publicClient.readContract({
              address: PRESS_ADDRESS,
              abi: pressAbi,
              functionName: "balanceOf",
              args: [account, skuId],
            }) as Promise<bigint>,
            publicClient.readContract({
              address: PRESS_ADDRESS,
              abi: pressAbi,
              functionName: "lockedUnits",
              args: [account, skuId],
            }) as Promise<bigint>,
            publicClient.readContract({
              address: PRESS_ADDRESS,
              abi: pressAbi,
              functionName: "unlockedBalanceOf",
              args: [account, skuId],
            }) as Promise<bigint>,
          ]);
          return {
            skuId,
            balance,
            locked,
            unlocked,
            release: releaseMap.get(String(skuId))!,
          };
        })
      );

      setPurchases(pItems);
      setOwnedBalances(balChecks.filter((b) => b.balance > 0n));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    reload();
    window.addEventListener(TX_EVENT, reload);
    return () => window.removeEventListener(TX_EVENT, reload);
  }, [reload]);

  return { purchases, ownedBalances, loading, error, reload };
}

export function useStudioDesk(account?: Address) {
  const [studio, setStudio] = useState<Studio>(EMPTY_STUDIO);
  const [published, setPublished] = useState<ReleaseItem[]>([]);
  const [claimable, setClaimable] = useState<bigint>(0n);
  const [totalEarned, setTotalEarned] = useState<bigint>(0n);
  const [activeTrials, setActiveTrials] = useState<PurchaseItem[]>([]);
  const [stats, setStats] = useState<ProtocolStats>();
  const [studioOwner, setStudioOwner] = useState<Address>();
  const [loading, setLoading] = useState(contractsConfigured);
  const [error, setError] = useState<string>();

  const reload = useCallback(async () => {
    if (!contractsConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const [st, regOwner] = await Promise.all([
        readProtocolStats(),
        publicClient.readContract({ address: STUDIOS_ADDRESS, abi: studiosAbi, functionName: "owner" }) as Promise<Address>,
      ]);
      setStats(st);
      setStudioOwner(regOwner);

      if (account) {
        const [stu, pubIds, clm, earned] = await Promise.all([
          readStudio(account),
          publicClient.readContract({
            address: PRESS_ADDRESS,
            abi: pressAbi,
            functionName: "getPublisherReleases",
            args: [account],
          }) as Promise<readonly bigint[]>,
          publicClient.readContract({
            address: PRESS_ADDRESS,
            abi: pressAbi,
            functionName: "claimable",
            args: [account],
          }) as Promise<bigint>,
          publicClient.readContract({
            address: PRESS_ADDRESS,
            abi: pressAbi,
            functionName: "totalEarned",
            args: [account],
          }) as Promise<bigint>,
        ]);
        setStudio(stu);
        setClaimable(clm);
        setTotalEarned(earned);
        const rels = await Promise.all([...pubIds].reverse().map(readReleaseFull));
        setPublished(rels);
      } else {
        setStudio(EMPTY_STUDIO);
        setClaimable(0n);
        setTotalEarned(0n);
        setPublished([]);
      }

      const recentPids: bigint[] = [];
      for (let p = st.purchaseCount; p >= 1n && recentPids.length < 200; p--) recentPids.push(p);
      const recentPurchases = await Promise.all(
        recentPids.map(async (pid) => {
          const raw = (await publicClient.readContract({
            address: PRESS_ADDRESS,
            abi: pressAbi,
            functionName: "getPurchase",
            args: [pid],
          })) as {
            skuId: bigint;
            buyer: Address;
            paidAmount: bigint;
            boughtAt: bigint;
            trialEndsAt: bigint;
            status: number;
            paidViaAuth: boolean;
          };
          if (Number(raw.status) !== 1) return null;
          const release = await readReleaseFull(raw.skuId);
          return {
            purchaseId: pid,
            skuId: raw.skuId,
            buyer: raw.buyer,
            paidAmount: raw.paidAmount,
            boughtAt: raw.boughtAt,
            trialEndsAt: raw.trialEndsAt,
            status: Number(raw.status),
            paidViaAuth: Boolean(raw.paidViaAuth),
            release,
          } as PurchaseItem;
        })
      );
      setActiveTrials(recentPurchases.filter((x): x is PurchaseItem => x !== null));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [account]);

  useEffect(() => {
    reload();
    window.addEventListener(TX_EVENT, reload);
    return () => window.removeEventListener(TX_EVENT, reload);
  }, [reload]);

  return { studio, published, claimable, totalEarned, activeTrials, stats, studioOwner, loading, error, reload };
}

export function useBalances(account?: Address) {
  const [usd, setUsd] = useState<bigint>();
  const [gas, setGas] = useState<bigint>();
  const reload = useCallback(async () => {
    if (!account) {
      setUsd(undefined);
      setGas(undefined);
      return;
    }
    try {
      const [u, g] = await Promise.all([
        publicClient.readContract({ address: TUSD8_ADDRESS, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
        publicClient.getBalance({ address: account }),
      ]);
      setUsd(u as bigint);
      setGas(g);
    } catch {
      /* retain previous balance snapshot on transient RPC timeout */
    }
  }, [account]);

  useEffect(() => {
    reload();
    window.addEventListener(TX_EVENT, reload);
    return () => window.removeEventListener(TX_EVENT, reload);
  }, [reload]);

  return { usd, gas, reload };
}
