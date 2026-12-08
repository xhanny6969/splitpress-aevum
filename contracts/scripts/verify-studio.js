// Marks a registered studio as verified (StudioRegistry owner only).
// Works in both Command Prompt and PowerShell:
//   node scripts/verify-studio.js 0xStudioAddress
// Or via .env (STUDIO_TO_VERIFY=0x...):
//   npm.cmd run verify-studio:aevum
const fs = require("fs");
const path = require("path");

if (!process.env.HARDHAT_NETWORK) {
  process.env.HARDHAT_NETWORK = "aevum";
}

const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const cliArg = process.argv.find((a) => /^0x[a-fA-F0-9]{40}$/.test(a));
  const studio = cliArg || process.env.STUDIO_TO_VERIFY;
  if (!studio || !ethers.isAddress(studio)) {
    throw new Error("Pass studio address: node scripts/verify-studio.js 0x... (or set STUDIO_TO_VERIFY in .env)");
  }

  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}. Run npm.cmd run deploy:aevum first.`);
  const { StudioRegistry } = JSON.parse(fs.readFileSync(file, "utf8"));

  const studios = await ethers.getContractAt("StudioRegistry", StudioRegistry);
  if (!(await studios.isRegistered(studio))) {
    throw new Error("Studio has not registered a name yet. Register first on #/publish.");
  }
  const tx = await studios.verifyStudio(studio);
  console.log(`verifyStudio tx: ${tx.hash}`);
  await tx.wait();
  console.log(`Verified studio ${studio} on ${network.name}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
