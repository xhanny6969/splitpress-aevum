// Optional helper: registers + verifies the deployer wallet as a studio on QDay Aevum
// and publishes 2 releases (multi-party collaborator split + refundable trial)
// so judges opening the live Vercel URL immediately see live on-chain catalog items on chain 44005.
//
// Co-author shares must go to real wallets you control, otherwise the revenue would be
// credited to addresses nobody can claim from. Set COAUTHOR_A (and optionally COAUTHOR_B)
// in contracts/.env, or set SEED_SINGLE_AUTHOR=1 for a single-author seed.
// Run (CMD or PowerShell): npm.cmd run seed:aevum
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const signers = await ethers.getSigners();
  const deployer = signers[0];
  if (!deployer) throw new Error("No deployer: set PRIVATE_KEY in contracts/.env");

  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Missing ${file}. Run npm.cmd run deploy:aevum first.`);
  const { StudioRegistry, SplitPress } = JSON.parse(fs.readFileSync(file, "utf8"));

  const single = process.env.SEED_SINGLE_AUTHOR === "1";
  const coA = (process.env.COAUTHOR_A || signers[1]?.address || "").trim();
  const coB = (process.env.COAUTHOR_B || "").trim();

  if (!single) {
    if (!coA) {
      throw new Error(
        "COAUTHOR_A is not set. Put the public address of a second wallet you control in contracts/.env " +
          "(COAUTHOR_A=0x...) so co-author revenue can actually be claimed, or set SEED_SINGLE_AUTHOR=1."
      );
    }
    if (!ethers.isAddress(coA)) throw new Error("COAUTHOR_A is not a valid address.");
    if (coB && !ethers.isAddress(coB)) throw new Error("COAUTHOR_B is not a valid address.");
    const all = [deployer.address, coA, coB].filter(Boolean).map((a) => a.toLowerCase());
    if (new Set(all).size !== all.length) throw new Error("Deployer, COAUTHOR_A and COAUTHOR_B must be different wallets.");
  }

  const studioName = (process.env.STUDIO_NAME || "Kinetik Audio Lab").trim();
  const studios = await ethers.getContractAt("StudioRegistry", StudioRegistry);
  const press = await ethers.getContractAt("SplitPress", SplitPress);

  if (!(await studios.isRegistered(deployer.address))) {
    const rTx = await studios.registerStudio(studioName);
    console.log(`Registering studio "${studioName}" (${rTx.hash})...`);
    await rTx.wait();
  }
  if (!(await studios.isVerified(deployer.address))) {
    const vTx = await studios.verifyStudio(deployer.address);
    console.log(`Verifying studio ${deployer.address} (${vTx.hash})...`);
    await vTx.wait();
  }

  const count = await press.releaseCount();
  if (count === 0n) {
    let splits1;
    let splits2;
    if (single) {
      splits1 = [{ account: deployer.address, bps: 10000 }];
      splits2 = [{ account: deployer.address, bps: 10000 }];
    } else if (coB) {
      splits1 = [
        { account: deployer.address, bps: 6500 },
        { account: coA, bps: 2000 },
        { account: coB, bps: 1500 },
      ];
      splits2 = [
        { account: deployer.address, bps: 8000 },
        { account: coA, bps: 2000 },
      ];
    } else {
      splits1 = [
        { account: deployer.address, bps: 7500 },
        { account: coA, bps: 2500 },
      ];
      splits2 = [
        { account: deployer.address, bps: 8000 },
        { account: coA, bps: 2000 },
      ];
    }

    const tx1 = await press.createRelease(
      500_000n, // 0.50 tUSD8 (friendly for 1.0 tUSD8 web faucet drip)
      24 * 3600, // 24h refundable trial
      100,
      "Aevum Sub-Second Granular DSP Engine",
      "v2.1.0",
      "https://github.com/qday-io/aevum-starter-kit",
      ethers.keccak256(ethers.toUtf8Bytes("aevum-dsp-v2.1.0.tar.zst")),
      splits1
    );
    console.log(`Publishing SKU #1 (${tx1.hash})...`);
    await tx1.wait();

    const tx2 = await press.createRelease(
      250_000n, // 0.25 tUSD8 (friendly for 1.0 tUSD8 web faucet drip)
      3600, // 1h refundable trial
      0, // unlimited edition
      "Post-Quantum Telemetry Benchmark Corpus",
      "2026.12",
      "https://qday.io/build",
      ethers.keccak256(ethers.toUtf8Bytes("pq-corpus-2026-12.parquet")),
      splits2
    );
    console.log(`Publishing SKU #2 (${tx2.hash})...`);
    await tx2.wait();
  } else {
    const r1 = await press.getRelease(1);
    if (r1.publisher.toLowerCase() === deployer.address.toLowerCase() && r1.price > 1_000_000n) {
      const c1 = await press.configureRelease(1, true, 500_000n);
      console.log(`Repricing SKU #1 to 0.50 tUSD8 (${c1.hash})...`);
      await c1.wait();
    }
    if (count >= 2n) {
      const r2 = await press.getRelease(2);
      if (r2.publisher.toLowerCase() === deployer.address.toLowerCase() && r2.price > 1_000_000n) {
        const c2 = await press.configureRelease(2, true, 250_000n);
        console.log(`Repricing SKU #2 to 0.25 tUSD8 (${c2.hash})...`);
        await c2.wait();
      }
    }
  }

  console.log(`Seeded studio "${studioName}" on ${network.name}. Total releases: ${await press.releaseCount()}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exitCode = 1;
});
