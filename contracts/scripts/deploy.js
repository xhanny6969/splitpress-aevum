// Deploys StudioRegistry + SplitPress to QDay Aevum testnet (Chain ID 44005, Shanghai EVM).
// Run (CMD or PowerShell): npm.cmd run deploy:aevum   (needs PRIVATE_KEY in contracts/.env)
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer: set PRIVATE_KEY in contracts/.env (testnet-only wallet).");

  const token = process.env.TUSD8_ADDRESS || "0x456569838f1d43009A91ebA4263147Afd7233483";
  const maxWhole = BigInt(process.env.MAX_RELEASE_TUSD8 || "2000");
  const maxPrice = maxWhole * 10n ** 6n; // tUSD8 has 6 decimals
  const rpcUrl = process.env.AEVUM_RPC_URL || "https://rpc-test.qday.info";
  const explorerUrl = (process.env.AEVUM_EXPLORER_URL || "https://explorer-test.qday.info").replace(/\/$/, "");

  const bal = await ethers.provider.getBalance(deployer.address);
  const blockNum = await ethers.provider.getBlockNumber();
  console.log(`Network: ${network.name} (chainId ${network.config.chainId}, block ${blockNum})`);
  console.log(`Deployer: ${deployer.address}  balance: ${ethers.formatEther(bal)} tQDAY`);
  if (bal === 0n) throw new Error("Deployer has no tQDAY for gas. Use https://faucet.qday.info/en");

  const Studios = await ethers.getContractFactory("StudioRegistry");
  const studios = await Studios.deploy(deployer.address);
  await studios.waitForDeployment();
  const studiosAddr = await studios.getAddress();
  const studiosTx = studios.deploymentTransaction()?.hash || "";
  console.log(`StudioRegistry: ${studiosAddr} (${explorerUrl}/address/${studiosAddr})`);

  const Press = await ethers.getContractFactory("SplitPress");
  const press = await Press.deploy(deployer.address, token, studiosAddr, maxPrice);
  await press.waitForDeployment();
  const pressAddr = await press.getAddress();
  const pressTx = press.deploymentTransaction()?.hash || "";
  console.log(`SplitPress:     ${pressAddr} (${explorerUrl}/address/${pressAddr})`);

  const deployBlock = await ethers.provider.getBlockNumber();
  const out = {
    chainId: Number(network.config.chainId),
    deployBlock,
    deployedAt: new Date().toISOString(),
    deployer: deployer.address,
    tUSD8: token,
    StudioRegistry: studiosAddr,
    StudioRegistryTx: studiosTx,
    SplitPress: pressAddr,
    SplitPressTx: pressTx,
    maxReleasePrice: maxPrice.toString(),
  };

  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2));
  console.log(`Saved deployments/${network.name}.json`);

  if (network.name === "aevum") {
    const appEnvPath = path.join(__dirname, "..", "..", "app", ".env.local");
    const appEnv = [
      `VITE_STUDIOS_ADDRESS=${studiosAddr}`,
      `VITE_PRESS_ADDRESS=${pressAddr}`,
      `VITE_DEPLOY_BLOCK=${blockNum}`,
      `VITE_TUSD8_ADDRESS=${token}`,
      `VITE_RPC_URL=${rpcUrl}`,
      `VITE_EXPLORER_URL=${explorerUrl}`,
      "",
    ].join("\n");
    fs.writeFileSync(appEnvPath, appEnv, "utf8");
    console.log(`Auto-wrote ${appEnvPath}`);

    const readmePath = path.join(__dirname, "..", "..", "README.md");
    if (fs.existsSync(readmePath)) {
      let readme = fs.readFileSync(readmePath, "utf8");
      readme = readme
        .replace(/`<add StudioRegistry address>`/g, `[\`${studiosAddr}\`](${explorerUrl}/address/${studiosAddr})`)
        .replace(/`<add SplitPress address>`/g, `[\`${pressAddr}\`](${explorerUrl}/address/${pressAddr})`);
      fs.writeFileSync(readmePath, readme, "utf8");
      console.log(`Auto-updated contract links in ${readmePath}`);
    }
  }

  console.log("\nVercel environment variables (for Root Directory = app):");
  console.log(`VITE_STUDIOS_ADDRESS=${studiosAddr}`);
  console.log(`VITE_PRESS_ADDRESS=${pressAddr}`);
  console.log(`VITE_DEPLOY_BLOCK=${blockNum}`);
  console.log(`VITE_TUSD8_ADDRESS=${token}`);
  console.log(`VITE_RPC_URL=${rpcUrl}`);
  console.log(`VITE_EXPLORER_URL=${explorerUrl}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
