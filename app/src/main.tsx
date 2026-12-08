import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { WalletProvider } from "./wallet";
import { RPC_URL } from "./config";

if (import.meta.env.DEV && import.meta.env.VITE_DEV_WALLET === "1") {
  const { installDevWallet } = await import("./devWallet");
  installDevWallet(RPC_URL);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </StrictMode>
);
