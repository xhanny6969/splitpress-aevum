import { BaseError, ContractFunctionRevertedError, formatUnits, keccak256, parseUnits, toHex } from "viem";
import { PRESS_ADDRESS, TUSD8_DECIMALS, aevum } from "./config";

export const fmtUsd = (v: bigint) =>
  Number(formatUnits(v, TUSD8_DECIMALS)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });

export const parseUsd = (s: string) => parseUnits(s.trim() || "0", TUSD8_DECIMALS);

export const short = (a?: string) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : "");

export const fmtSku = (id: bigint | number) => `SKU-${String(id).padStart(4, "0")}`;

export const fmtBps = (bps: number) => `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;

export const fmtDate = (ts: bigint | number) => {
  const n = Number(ts);
  if (!n) return "Not set";
  return new Date(n * 1000).toLocaleString();
};

export const fmtDuration = (secs: number) => {
  if (secs <= 0) return "Ended";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
};

export function randomSaltHex(): `0x${string}` {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

export function hashLabelToBytes32(input: string): `0x${string}` {
  const trimmed = input.trim();
  if (/^0x[0-9a-fA-F]{64}$/.test(trimmed)) return trimmed as `0x${string}`;
  return keccak256(toHex(trimmed || "splitpress-release"));
}

export async function sha256FileToBytes32(file: File): Promise<`0x${string}`> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return toHex(new Uint8Array(digest));
}

export function errorMessage(err: unknown): string {
  if (err instanceof BaseError) {
    const revert = err.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName;
      const friendly: Record<string, string> = {
        StudioRegistrationRequired: "Register your studio profile first before publishing a release.",
        InvalidPrice: "Price must be greater than zero.",
        PriceAboveSafetyCap: "Price exceeds the operator per-release safety cap.",
        InvalidTrialWindow: "Trial window must be 14 days or shorter.",
        InvalidTextLength: "Check title (1-80 chars), version (1-24 chars), and artifact URL (max 200 chars).",
        InvalidSplits: "Collaborator splits must contain 1 to 8 valid wallets summing to exactly 100% (10,000 bps).",
        DuplicateCollaborator: "Each collaborator wallet may appear only once in the split table.",
        ReleaseInactive: "This release is currently unlisted by its publisher.",
        NotPublisher: "Only the release publisher can change this setting.",
        SoldOut: "All edition copies of this release are currently claimed.",
        SelfPurchaseBlocked: "Publishers cannot buy their own release.",
        SlippagePriceExceeded: "The release price moved above your maximum authorized price.",
        UnverifiedStudioRiskNotAccepted: "This studio is not verified yet. Confirm the unverified-studio checkbox first.",
        InvalidPurchaseStatus: "This purchase is no longer in an active refundable trial.",
        NotBuyer: "Only the original license buyer can refund this trial.",
        TrialWindowExpired: "The refundable trial window has ended. The license is ready to settle.",
        TrialWindowStillActive: "Only the buyer can seal early before the trial window ends.",
        LicenseLockedDuringTrial: "Licenses inside a refundable trial are transfer-locked. Seal the license first to transfer it.",
        NothingToClaim: "You have no settled collaborator revenue waiting to claim.",
        EnforcedPause: "New listings and purchases are paused by the operator. Refunds and claims still work.",
        EmptyStudioName: "Studio name cannot be empty.",
        StudioNameTooLong: "Studio name must be 64 characters or fewer.",
        StudioNotRegistered: "That wallet has not registered a studio profile yet.",
        OwnableUnauthorizedAccount: "Only the contract operator can run this action.",
        AuthorizationExpired: "The EIP-3009 payment signature expired. Sign again to continue.",
        AuthorizationAlreadyUsed: "This payment authorization has already been used.",
        InvalidSignature: "The EIP-3009 payment signature did not match the buyer wallet or current release price.",
        InvalidSignatureLength: "Malformed 65-byte EIP-3009 signature.",
        UnsafeMetadataChars: "Title and version tag cannot contain quotes, angle brackets, ampersands, backslashes, or control characters.",
        RenounceOwnershipDisabled: "Renouncing contract ownership is disabled for safety.",
        NoExcessBalance: "No excess stray tUSD8 balance is available to rescue.",
        InvalidRecipient: "Recipient address cannot be the zero address.",
      };
      if (name && friendly[name]) return friendly[name];
      if (name) return name;
    }
    const raw = (err.shortMessage || err.message || "").toLowerCase();
    if (raw.includes("authorization is used")) return "This payment authorization has already been used.";
    if (raw.includes("authorization is expired")) return "The EIP-3009 payment signature expired. Sign again to continue.";
    if (raw.includes("authorization is not yet valid")) return "The EIP-3009 payment signature is not yet valid.";
    if (raw.includes("invalid signature")) return "The EIP-3009 payment signature did not match the buyer wallet or current release price.";
    if (raw.includes("transfer amount exceeds balance")) return "Insufficient tUSD8 balance in the connected wallet.";
    if (raw.includes("account is blacklisted")) return "This wallet is restricted by the stablecoin contract.";
    return err.shortMessage || err.message;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

const txScope = () => `splitpress:txs:${aevum.id}:${PRESS_ADDRESS.toLowerCase()}`;

export function saveTx(key: string, action: string, hash: string) {
  try {
    const all = JSON.parse(localStorage.getItem(txScope()) || "{}");
    all[key] = [...(all[key] || []), { action, hash, at: Date.now() }];
    localStorage.setItem(txScope(), JSON.stringify(all));
  } catch {
    /* ignore storage quota */
  }
}

export function getTxs(key: string): { action: string; hash: string; at: number }[] {
  try {
    return JSON.parse(localStorage.getItem(txScope()) || "{}")[key] || [];
  } catch {
    return [];
  }
}
