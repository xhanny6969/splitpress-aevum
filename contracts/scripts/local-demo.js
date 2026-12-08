// Local demo: deploys MockUSD8 (EIP-3009) + StudioRegistry + SplitPress to a Hardhat node,
// funds demo accounts, seeds realistic catalog releases (with multi-party splits + unverified studio),
// and writes app/.env.localdemo for `npm.cmd run dev:local`.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers } = hre;
  const [operator, leadStudio, visualArtist, soundDesigner, buyer, rogueStudio] = await ethers.getSigners();
  const usd = (n) => ethers.parseUnits(String(n), 6);

  const token = await (await ethers.getContractFactory("MockUSD8")).deploy();
  await token.waitForDeployment();
  const studios = await (await ethers.getContractFactory("StudioRegistry")).deploy(operator.address);
  await studios.waitForDeployment();
  const press = await (await ethers.getContractFactory("SplitPress")).deploy(
    operator.address,
    await token.getAddress(),
    await studios.getAddress(),
    usd(2000)
  );
  await press.waitForDeployment();

  for (const acct of [leadStudio, visualArtist, soundDesigner, buyer, rogueStudio]) {
    await (await token.mint(acct.address, usd(2500))).wait();
  }

  // Verified studio #1: Kinetik Audio Lab (3-way collaborator split)
  await (await studios.connect(leadStudio).registerStudio("Kinetik Audio Lab")).wait();
  await (await studios.connect(operator).verifyStudio(leadStudio.address)).wait();

  await (
    await press.connect(leadStudio).createRelease(
      usd(36),
      24 * 3600, // 24-hour refundable trial
      50,
      "Aevum Sub-Second Granular DSP Engine",
      "v2.1.0",
      "https://dl.kinetik.studio/aevum-dsp-v2.1.0.tar.zst",
      ethers.keccak256(ethers.toUtf8Bytes("aevum-dsp-v2.1.0.tar.zst")),
      [
        { account: leadStudio.address, bps: 6000 },
        { account: visualArtist.address, bps: 2500 },
        { account: soundDesigner.address, bps: 1500 },
      ]
    )
  ).wait();

  await (
    await press.connect(leadStudio).createRelease(
      usd(18),
      2 * 3600, // 2-hour refundable trial
      0, // unlimited edition
      "Post-Quantum Telemetry Benchmark Corpus",
      "2026.12",
      "https://dl.kinetik.studio/pq-corpus-2026-12.parquet",
      ethers.keccak256(ethers.toUtf8Bytes("pq-corpus-2026-12.parquet")),
      [
        { account: leadStudio.address, bps: 7500 },
        { account: visualArtist.address, bps: 2500 },
      ]
    )
  ).wait();

  // Unverified studio #2: demonstrates buyer risk-gate warning
  await (await studios.connect(rogueStudio).registerStudio("Nightshift Unverified Lab")).wait();
  await (
    await press.connect(rogueStudio).createRelease(
      usd(12),
      3600,
      25,
      "Experimental Shader LUT Bundle (Unverified)",
      "v0.3-beta",
      "https://dl.nightshift.example/luts-v0.3.zip",
      ethers.keccak256(ethers.toUtf8Bytes("luts-v0.3.zip")),
      [{ account: rogueStudio.address, bps: 10000 }]
    )
  ).wait();

  const env = [
    "VITE_DEV_WALLET=1",
    "VITE_CHAIN_ID=31337",
    "VITE_CHAIN_NAME=Hardhat local",
    "VITE_RPC_URL=http://127.0.0.1:8545",
    "VITE_EXPLORER_URL=http://localhost",
    `VITE_TUSD8_ADDRESS=${await token.getAddress()}`,
    `VITE_STUDIOS_ADDRESS=${await studios.getAddress()}`,
    `VITE_PRESS_ADDRESS=${await press.getAddress()}`,
    "VITE_DEPLOY_BLOCK=0",
    "",
  ].join("\n");

  const target = path.join(__dirname, "..", "..", "app", ".env.localdemo");
  fs.writeFileSync(target, env, "utf8");

  const deployDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(deployDir, { recursive: true });
  fs.writeFileSync(
    path.join(deployDir, "localhost.json"),
    JSON.stringify(
      {
        chainId: 31337,
        tUSD8: await token.getAddress(),
        StudioRegistry: await studios.getAddress(),
        SplitPress: await press.getAddress(),
      },
      null,
      2
    )
  );

  console.log(env);
  console.log(`Wrote ${target}`);
  console.log(
    [
      `0 operator     ${operator.address}`,
      `1 leadStudio   ${leadStudio.address} (Kinetik Audio Lab, verified, 60% / 75%)`,
      `2 visualArtist ${visualArtist.address} (co-author, 25%)`,
      `3 soundDesign  ${soundDesigner.address} (co-author, 15%)`,
      `4 buyer        ${buyer.address} (2,500 tUSD8)`,
      `5 unverified   ${rogueStudio.address} (Nightshift Unverified Lab)`,
    ].join("\n")
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
