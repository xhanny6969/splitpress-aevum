import { defineChain, type Address } from "viem";

const env = import.meta.env;

export const RPC_URL: string = env.VITE_RPC_URL || "https://rpc-test.qday.info";
export const EXPLORER_URL: string = (env.VITE_EXPLORER_URL || "https://explorer-test.qday.info").replace(/\/$/, "");

export const aevum = defineChain({
  id: Number(env.VITE_CHAIN_ID || 44005),
  name: env.VITE_CHAIN_NAME || "QDay Aevum Testnet",
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: "Aevum Explorer", url: EXPLORER_URL } },
  testnet: true,
});

export const TUSD8_ADDRESS = (env.VITE_TUSD8_ADDRESS || "0x456569838f1d43009A91ebA4263147Afd7233483") as Address;
export const STUDIOS_ADDRESS = (env.VITE_STUDIOS_ADDRESS || "") as Address;
export const PRESS_ADDRESS = (env.VITE_PRESS_ADDRESS || "") as Address;
export const DEPLOY_BLOCK = BigInt(env.VITE_DEPLOY_BLOCK || "0");
export const TUSD8_DECIMALS = 6;

export const contractsConfigured = Boolean(STUDIOS_ADDRESS && PRESS_ADDRESS);

export const FAUCET_URL = "https://faucet.qday.info/en";

export const txUrl = (hash: string) => `${EXPLORER_URL}/tx/${hash}`;
export const addressUrl = (addr: string) => `${EXPLORER_URL}/address/${addr}`;
