// Read-only preflight against the live official tUSD8 on QDay Aevum (no private key needed).
// Verifies the EIP-712 domain, the EIP-3009 entry points SplitPress relies on, and saves the
// evidence to deployments/tusd8-preflight.json so reviewers can check the claim themselves.
//
// Run (CMD or PowerShell): npm.cmd run check:tusd8
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const RPC_URL = process.env.AEVUM_RPC_URL || "https://rpc-test.qday.info";
const TOKEN = process.env.TUSD8_ADDRESS || "0x456569838f1d43009A91ebA4263147Afd7233483";
const EXPECTED_CHAIN_ID = 44005n;

const IMPL_SLOTS = {
  "EIP-1967": "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc",
  "zos (Circle FiatTokenProxy)": "0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3",
};

const SELECTORS = {
  "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)": null,
  "receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,bytes)": null,
  "authorizationState(address,bytes32)": null,
};
for (const sig of Object.keys(SELECTORS)) SELECTORS[sig] = ethers.id(sig).slice(2, 10);

const abi = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function version() view returns (string)",
  "function decimals() view returns (uint8)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function authorizationState(address,bytes32) view returns (bool)",
];

async function main() {
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const net = await provider.getNetwork();
  if (net.chainId !== EXPECTED_CHAIN_ID) {
    throw new Error(`Unexpected chainId ${net.chainId}, expected ${EXPECTED_CHAIN_ID}`);
  }
  const block = await provider.getBlockNumber();
  const token = new ethers.Contract(TOKEN, abi, provider);

  const [name, symbol, version, decimals, onChainSeparator] = await Promise.all([
    token.name(),
    token.symbol(),
    token.version(),
    token.decimals(),
    token.DOMAIN_SEPARATOR(),
  ]);
  await token.authorizationState(ethers.ZeroAddress, ethers.ZeroHash);

  const expectedSeparator = ethers.TypedDataEncoder.hashDomain({
    name: "tUSD8",
    version: "2",
    chainId: Number(EXPECTED_CHAIN_ID),
    verifyingContract: TOKEN,
  });
  const domainMatches = onChainSeparator.toLowerCase() === expectedSeparator.toLowerCase();

  let implementation = null;
  let implSlot = null;
  for (const [label, slot] of Object.entries(IMPL_SLOTS)) {
    const raw = await provider.getStorage(TOKEN, slot);
    const addr = "0x" + raw.slice(-40);
    if (addr !== "0x" + "0".repeat(40)) {
      implementation = ethers.getAddress(addr);
      implSlot = label;
      break;
    }
  }

  const codeAddress = implementation || TOKEN;
  const code = (await provider.getCode(codeAddress)).toLowerCase();
  const selectors = {};
  for (const [sig, sel] of Object.entries(SELECTORS)) selectors[sig] = { selector: "0x" + sel, present: code.includes(sel) };

  const result = {
    checkedAt: new Date().toISOString(),
    rpc: RPC_URL,
    chainId: Number(net.chainId),
    blockNumber: block,
    token: TOKEN,
    name,
    symbol,
    version,
    decimals: Number(decimals),
    domainSeparatorOnChain: onChainSeparator,
    domainSeparatorExpected: expectedSeparator,
    domainMatches,
    proxyImplementation: implementation,
    proxySlot: implSlot,
    selectors,
  };

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "tusd8-preflight.json"), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));

  const vrs = selectors["receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)"];
  const ok = domainMatches && vrs.present && Number(decimals) === 6;
  if (!ok) {
    console.error("\nPREFLIGHT FAILED: domain mismatch, missing (v,r,s) receiveWithAuthorization, or decimals != 6.");
    process.exitCode = 1;
  } else {
    console.log("\nPREFLIGHT OK: domain separator matches and the (v,r,s) EIP-3009 entry point exists.");
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
