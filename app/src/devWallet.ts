/**
 * Local-demo wallet. Loaded only by `npm.cmd run dev:local` (VITE_DEV_WALLET=1) against a
 * local Hardhat node whose accounts are unlocked (zero private keys in the browser).
 * Supports EIP-712 `eth_signTypedData_v4` natively via Hardhat RPC so 1-Signature EIP-3009
 * checkout works identically in local demo mode and in MetaMask/Rabby on QDay Aevum!
 */
type Listener = (x: unknown) => void;

export function installDevWallet(rpcUrl: string) {
  const listeners: Record<string, Listener[]> = {};
  let index = Number(localStorage.getItem("devwallet:index") || "4");
  let id = 0;

  async function call(method: string, params: unknown[] = []) {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    });
    const body = await res.json();
    if (body.error) throw Object.assign(new Error(body.error.message), { code: body.error.code, data: body.error.data });
    return body.result;
  }

  async function current() {
    const accounts = (await call("eth_accounts")) as string[];
    return accounts[index] || accounts[0];
  }

  const provider = {
    isDevWallet: true,
    async request({ method, params }: { method: string; params?: unknown[] }) {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [await current()];
      if (method === "wallet_switchEthereumChain" || method === "wallet_addEthereumChain") return null;
      if (method === "eth_signTypedData_v4" && Array.isArray(params)) {
        const [signer, payload] = params;
        const parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
        return call("eth_signTypedData_v4", [signer, parsed]);
      }
      return call(method, params);
    },
    on(event: string, fn: Listener) {
      (listeners[event] ||= []).push(fn);
    },
    removeListener(event: string, fn: Listener) {
      listeners[event] = (listeners[event] || []).filter((f) => f !== fn);
    },
  };

  (window as unknown as { ethereum: unknown }).ethereum = provider;
  (window as unknown as { devWallet: unknown }).devWallet = {
    async use(i: number) {
      index = i;
      localStorage.setItem("devwallet:index", String(i));
      const a = await current();
      (listeners.accountsChanged || []).forEach((f) => f([a]));
      return a;
    },
  };
}
