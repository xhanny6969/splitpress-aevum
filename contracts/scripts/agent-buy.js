// Agent-ready scoped checkout for SplitPress (a deterministic policy script, not an LLM).
// It enforces a spend cap and a verified-studio policy, signs one EIP-3009 ReceiveWithAuthorization
// off-chain (no ERC-20 approve, no lingering allowance), and lets a SEPARATE relayer wallet submit the
// transaction so the buyer wallet pays zero gas. Then it checks on-chain ownership.
//
// Run on local Hardhat demo: npm.cmd run agent:local
// Run on QDay Aevum testnet: npm.cmd run agent:aevum
//   needs AGENT_PRIVATE_KEY (buyer, must not be the publisher) in contracts/.env,
//   and optionally RELAYER_PRIVATE_KEY (otherwise the deployer wallet relays, or the buyer self-submits).
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const signers = await ethers.getSigners();

  let agentWallet;
  let relayer;
  if (network.name === "localhost") {
    agentWallet = signers[4];
    relayer = signers[6] || signers[0];
  } else {
    // aevum: accounts are [PRIVATE_KEY, AGENT_PRIVATE_KEY, RELAYER_PRIVATE_KEY] with missing ones dropped
    if (!process.env.AGENT_PRIVATE_KEY) {
      throw new Error("Set AGENT_PRIVATE_KEY (a buyer wallet different from the publisher) in contracts/.env");
    }
    const hasDeployer = Boolean(process.env.PRIVATE_KEY);
    agentWallet = signers[hasDeployer ? 1 : 0];
    if (process.env.RELAYER_PRIVATE_KEY) {
      relayer = signers[signers.length - 1];
    } else {
      relayer = hasDeployer ? signers[0] : agentWallet;
    }
  }
  if (!agentWallet) throw new Error("No agent wallet configured.");

  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}. Deploy first.`);
  const { tUSD8, StudioRegistry, SplitPress } = JSON.parse(fs.readFileSync(file, "utf8"));

  const skuId = BigInt(process.env.AGENT_SKU_ID || "1");
  const maxBudgetWhole = process.env.AGENT_MAX_TUSD8 || "50";
  const maxBudget = ethers.parseUnits(maxBudgetWhole, 6);

  const token = await ethers.getContractAt("ITUSD8", tUSD8);
  const studios = await ethers.getContractAt("StudioRegistry", StudioRegistry);
  const press = await ethers.getContractAt("SplitPress", SplitPress);

  const rel = await press.getRelease(skuId);
  if (!rel.active || rel.publisher === ethers.ZeroAddress) {
    throw new Error(`SKU #${skuId} is inactive or does not exist.`);
  }
  if (rel.publisher.toLowerCase() === agentWallet.address.toLowerCase()) {
    throw new Error("The agent wallet is the publisher of this SKU (SelfPurchaseBlocked). Set AGENT_PRIVATE_KEY to a different wallet.");
  }

  const verified = await studios.isVerified(rel.publisher);
  console.log(`[Agent Policy Check] SKU #${skuId}: "${rel.title}" (${rel.versionTag})`);
  console.log(`  Price:           ${ethers.formatUnits(rel.price, 6)} tUSD8 (budget cap: ${maxBudgetWhole} tUSD8)`);
  console.log(`  Publisher:       ${rel.publisher} (verified=${verified})`);
  console.log(`  Buyer (signer):  ${agentWallet.address}`);
  console.log(`  Relayer (gas):   ${relayer.address}${relayer.address === agentWallet.address ? " (self-submit)" : " (separate wallet)"}`);

  if (!verified) {
    throw new Error("Agent policy rejected purchase: publisher studio is not verified.");
  }
  if (rel.price > maxBudget) {
    throw new Error("Agent policy rejected purchase: price exceeds AGENT_MAX_TUSD8 spend cap.");
  }

  const bal = await token.balanceOf(agentWallet.address);
  if (bal < rel.price) {
    throw new Error(`Insufficient tUSD8 (${ethers.formatUnits(bal, 6)}). Claim from https://faucet.qday.info/en`);
  }

  // Re-read the release right before signing so a price change cannot slip past the policy check.
  const fresh = await press.getRelease(skuId);
  if (fresh.price !== rel.price || !fresh.active) {
    throw new Error("Release changed while checking policy. Run the agent again.");
  }

  const { chainId } = await ethers.provider.getNetwork();
  const latestBlock = await ethers.provider.getBlock("latest");
  const wallNow = BigInt(Math.floor(Date.now() / 1000));
  const baseTs = latestBlock && BigInt(latestBlock.timestamp) > wallNow ? BigInt(latestBlock.timestamp) : wallNow;
  const validBefore = baseTs + 1800n; // 30-min session expiry
  const clientSalt = "0x" + crypto.randomBytes(32).toString("hex");
  const authNonce = await press.authorizationNonce(skuId, agentWallet.address, rel.price, false, clientSalt);

  if (await token.authorizationState(agentWallet.address, authNonce)) {
    throw new Error("Authorization nonce already used. Run the agent again.");
  }

  const domain = {
    name: "tUSD8",
    version: "2",
    chainId: Number(chainId),
    verifyingContract: tUSD8,
  };
  const types = {
    ReceiveWithAuthorization: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" },
      { name: "nonce", type: "bytes32" },
    ],
  };

  console.log(`[EIP-3009 Sign] Signing single-use ReceiveWithAuthorization (nonce ${authNonce.slice(0, 14)}...)`);
  const signature = await agentWallet.signTypedData(domain, types, {
    from: agentWallet.address,
    to: SplitPress,
    value: rel.price,
    validAfter: 0n,
    validBefore,
    nonce: authNonce,
  });

  const tx = await press
    .connect(relayer)
    .buyWithAuthorization(skuId, agentWallet.address, maxBudget, false, 0, validBefore, clientSalt, signature);
  console.log(`[Broadcast] tx: ${tx.hash}`);
  const receipt = await tx.wait();

  const active = await press.hasActiveLicense(agentWallet.address, skuId);
  console.log(`[Verified] Block ${receipt.blockNumber} | ERC-1155 active license=${active} | Content digest (bytes32): ${rel.contentHash}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
