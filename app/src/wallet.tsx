import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  hashDomain,
  http,
  type Abi,
  type Address,
  type EIP1193Provider,
  type Hash,
  type Hex,
  type WalletClient,
} from "viem";
import { erc20Abi, pressAbi } from "./abi";
import { PRESS_ADDRESS, TUSD8_ADDRESS, aevum } from "./config";
import { randomSaltHex } from "./lib";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export const publicClient = createPublicClient({ chain: aevum, transport: http() });

/** Dispatched on window after every confirmed transaction so views refresh immediately. */
export const TX_EVENT = "splitpress:tx";

type WriteArgs = {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
};

export type SignedAuthorization = {
  buyer: Address;
  validBefore: bigint;
  clientSalt: Hex;
  authNonce: Hex;
  signature: Hex;
};

type SignAuthParams = {
  skuId: bigint;
  price: bigint;
  acceptUnverifiedStudio: boolean;
  validSeconds?: number;
};

type WalletState = {
  account?: Address;
  chainId?: number;
  hasWallet: boolean;
  connect: () => Promise<Address>;
  ensureChain: () => Promise<void>;
  /** Simulate first to decode custom Solidity errors cleanly, broadcast, and wait for receipt. */
  write: (args: WriteArgs) => Promise<Hash>;
  /** Sign an EIP-3009 ReceiveWithAuthorization bound to (chainId, SplitPress, skuId, buyer, price, riskFlag). */
  signReceiveAuthorization: (params: SignAuthParams) => Promise<SignedAuthorization>;
};

const WalletCtx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Address>();
  const [chainId, setChainId] = useState<number>();
  const provider = typeof window !== "undefined" ? window.ethereum : undefined;

  const walletClient: WalletClient | undefined = useMemo(
    () => (provider ? createWalletClient({ chain: aevum, transport: custom(provider) }) : undefined),
    [provider]
  );

  useEffect(() => {
    if (!provider) return;
    provider
      .request({ method: "eth_accounts" })
      .then((a) => setAccount((a as Address[])[0]))
      .catch(() => undefined);
    provider
      .request({ method: "eth_chainId" })
      .then((c) => setChainId(Number(c)))
      .catch(() => undefined);
    const onAccounts = (a: unknown) => setAccount((a as Address[])[0]);
    const onChain = (c: unknown) => setChainId(Number(c));
    provider.on?.("accountsChanged", onAccounts);
    provider.on?.("chainChanged", onChain);
    return () => {
      provider.removeListener?.("accountsChanged", onAccounts);
      provider.removeListener?.("chainChanged", onChain);
    };
  }, [provider]);

  const ensureChain = useCallback(async () => {
    if (!walletClient) throw new Error("No browser wallet detected. Install MetaMask or another EIP-1193 wallet.");
    const current = await walletClient.getChainId();
    if (current === aevum.id) return;
    try {
      await walletClient.switchChain({ id: aevum.id });
    } catch (err: unknown) {
      const e = err as { code?: number; cause?: { code?: number }; message?: string };
      const code = e?.code ?? e?.cause?.code;
      const msg = (e?.message || "").toLowerCase();
      if (code === 4902 || msg.includes("unrecognized chain")) {
        await walletClient.addChain({ chain: aevum });
        await walletClient.switchChain({ id: aevum.id });
      } else {
        throw err;
      }
    }
    setChainId(aevum.id);
  }, [walletClient]);

  const connect = useCallback(async () => {
    if (!walletClient) throw new Error("No browser wallet detected. Install MetaMask or another EIP-1193 wallet.");
    const [addr] = await walletClient.requestAddresses();
    setAccount(addr);
    await ensureChain();
    return addr;
  }, [walletClient, ensureChain]);

  const write = useCallback(
    async ({ address, abi, functionName, args }: WriteArgs) => {
      if (!walletClient) throw new Error("No browser wallet detected.");
      let acct = account;
      if (!acct) {
        [acct] = await walletClient.requestAddresses();
        setAccount(acct);
      }
      await ensureChain();
      const { request } = await publicClient.simulateContract({
        account: acct,
        address,
        abi,
        functionName,
        args,
      } as never);
      const hash = await walletClient.writeContract({ ...(request as object), account: acct, chain: aevum } as never);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error(`Transaction reverted: ${hash}`);
      window.dispatchEvent(new Event(TX_EVENT));
      return hash;
    },
    [walletClient, account, ensureChain]
  );

  const signReceiveAuthorization = useCallback(
    async ({ skuId, price, acceptUnverifiedStudio, validSeconds = 1800 }: SignAuthParams): Promise<SignedAuthorization> => {
      if (!walletClient) throw new Error("No browser wallet detected.");
      let acct = account;
      if (!acct) {
        [acct] = await walletClient.requestAddresses();
        setAccount(acct);
      }
      await ensureChain();

      const latestBlock = await publicClient.getBlock();
      const wallNow = BigInt(Math.floor(Date.now() / 1000));
      const baseTs = latestBlock.timestamp > wallNow ? latestBlock.timestamp : wallNow;
      const validBefore = baseTs + BigInt(validSeconds);
      const clientSalt = randomSaltHex();

      const authNonce = (await publicClient.readContract({
        address: PRESS_ADDRESS,
        abi: pressAbi,
        functionName: "authorizationNonce",
        args: [skuId, acct, price, acceptUnverifiedStudio, clientSalt],
      })) as Hex;

      const domain = {
        name: "tUSD8",
        version: "2",
        chainId: aevum.id,
        verifyingContract: TUSD8_ADDRESS,
      } as const;

      const expectedSep = hashDomain({
        domain: {
          name: domain.name,
          version: domain.version,
          chainId: BigInt(domain.chainId),
          verifyingContract: domain.verifyingContract,
        },
        types: {
          EIP712Domain: [
            { name: "name", type: "string" },
            { name: "version", type: "string" },
            { name: "chainId", type: "uint256" },
            { name: "verifyingContract", type: "address" },
          ],
        },
      });
      const onChainSep = (await publicClient.readContract({
        address: TUSD8_ADDRESS,
        abi: erc20Abi,
        functionName: "DOMAIN_SEPARATOR",
      })) as Hex;
      if (onChainSep.toLowerCase() !== expectedSep.toLowerCase()) {
        throw new Error("tUSD8 EIP-712 DOMAIN_SEPARATOR does not match configured chain or token address.");
      }

      const signature = await walletClient.signTypedData({
        account: acct,
        domain,
        types: {
          ReceiveWithAuthorization: [
            { name: "from", type: "address" },
            { name: "to", type: "address" },
            { name: "value", type: "uint256" },
            { name: "validAfter", type: "uint256" },
            { name: "validBefore", type: "uint256" },
            { name: "nonce", type: "bytes32" },
          ],
        },
        primaryType: "ReceiveWithAuthorization",
        message: {
          from: acct,
          to: PRESS_ADDRESS,
          value: price,
          validAfter: 0n,
          validBefore,
          nonce: authNonce,
        },
      });

      return { buyer: acct, validBefore, clientSalt, authNonce, signature };
    },
    [walletClient, account, ensureChain]
  );

  return (
    <WalletCtx.Provider
      value={{ account, chainId, hasWallet: Boolean(provider), connect, ensureChain, write, signReceiveAuthorization }}
    >
      {children}
    </WalletCtx.Provider>
  );
}

export function useWallet() {
  const ctx = useContext(WalletCtx);
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider");
  return ctx;
}
