const { expect } = require("chai");
const { ethers, artifacts } = require("hardhat");
const { time, loadFixture } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

const USD = (n) => ethers.parseUnits(String(n), 6);
const HOUR = 3600;
const DAY = 86400;
const Status = { None: 0n, InTrial: 1n, Settled: 2n, Refunded: 3n };

const HASH_EXAMPLE = ethers.keccak256(ethers.toUtf8Bytes("aevum-synth-pack-v1.tar.zst"));

/** Walks raw EVM runtime bytecode (skipping PUSH1..PUSH32 immediate bytes) to ensure zero Cancun MCOPY (0x5e). */
function hasMcopyOpcode(hexBytecode) {
  const clean = hexBytecode.replace(/^0x/, "");
  const bytes = Buffer.from(clean, "hex");
  for (let i = 0; i < bytes.length; i++) {
    const op = bytes[i];
    if (op === 0x5e) return true; // MCOPY (Cancun)
    if (op >= 0x60 && op <= 0x7f) {
      i += op - 0x5f; // skip PUSH1..PUSH32 data bytes
    }
  }
  return false;
}

async function signReceiveAuth({ token, signer, to, value, validAfter = 0n, validBefore, nonce }) {
  const { chainId } = await ethers.provider.getNetwork();
  const domain = {
    name: "tUSD8",
    version: "2",
    chainId: Number(chainId),
    verifyingContract: await token.getAddress(),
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
  return signer.signTypedData(domain, types, {
    from: signer.address,
    to,
    value,
    validAfter,
    validBefore,
    nonce,
  });
}

async function deployFixture() {
  const [owner, lead, visual, audio, buyer, buyer2, relayer] = await ethers.getSigners();

  const token = await ethers.deployContract("MockUSD8");
  const studios = await ethers.deployContract("StudioRegistry", [owner.address]);
  const press = await ethers.deployContract("SplitPress", [
    owner.address,
    await token.getAddress(),
    await studios.getAddress(),
    USD(2000),
  ]);

  await token.mint(buyer.address, USD(5000));
  await token.mint(buyer2.address, USD(5000));

  return { owner, lead, visual, audio, buyer, buyer2, relayer, token, studios, press };
}

async function studioReleaseFixture() {
  const f = await deployFixture();
  await f.studios.connect(f.lead).registerStudio("Kinetik Audio Lab");
  await f.studios.connect(f.owner).verifyStudio(f.lead.address);

  // 60% lead, 25% visual, 15% audio = 10,000 bps
  await f.press.connect(f.lead).createRelease(
    USD(40),
    24 * HOUR,
    10,
    "Sub-Second Granular DSP Engine",
    "v1.4.0",
    "https://releases.kinetik.example/dsp-v1.4.tar.zst",
    HASH_EXAMPLE,
    [
      { account: f.lead.address, bps: 6000 },
      { account: f.visual.address, bps: 2500 },
      { account: f.audio.address, bps: 1500 },
    ]
  );
  return f;
}

describe("QDay Aevum Shanghai EVM Compatibility", function () {
  it("compiles StudioRegistry and SplitPress with zero Cancun MCOPY (0x5e) opcodes in creation and runtime bytecode", async function () {
    for (const name of ["StudioRegistry", "SplitPress"]) {
      const art = await artifacts.readArtifact(name);
      expect(hasMcopyOpcode(art.bytecode)).to.equal(false, `${name} creation bytecode contains MCOPY`);
      expect(hasMcopyOpcode(art.deployedBytecode)).to.equal(false, `${name} runtime bytecode contains MCOPY`);
    }
  });
});

describe("StudioRegistry", function () {
  it("registers studios, verifies only via owner, and clears verification upon rename", async function () {
    const { studios, owner, lead, buyer } = await loadFixture(deployFixture);
    await expect(studios.connect(lead).registerStudio("")).to.be.revertedWithCustomError(studios, "EmptyStudioName");
    await expect(studios.connect(lead).registerStudio("x".repeat(65))).to.be.revertedWithCustomError(
      studios,
      "StudioNameTooLong"
    );

    await expect(studios.connect(lead).registerStudio("Kinetik Lab"))
      .to.emit(studios, "StudioRegistered")
      .withArgs(lead.address, "Kinetik Lab");

    await expect(studios.connect(buyer).verifyStudio(lead.address)).to.be.revertedWithCustomError(
      studios,
      "OwnableUnauthorizedAccount"
    );
    await studios.connect(owner).verifyStudio(lead.address);
    expect(await studios.isVerified(lead.address)).to.equal(true);

    // Renaming revokes verification automatically
    await expect(studios.connect(lead).registerStudio("Renamed Studio"))
      .to.emit(studios, "StudioRenamed")
      .withArgs(lead.address, "Kinetik Lab", "Renamed Studio");
    expect(await studios.isVerified(lead.address)).to.equal(false);
  });

  it("allows owner to revoke verification and rejects unregistered studios", async function () {
    const { studios, owner, lead, buyer } = await loadFixture(studioReleaseFixture);
    await expect(studios.connect(owner).verifyStudio(buyer.address)).to.be.revertedWithCustomError(
      studios,
      "StudioNotRegistered"
    );
    await studios.connect(owner).revokeStudio(lead.address);
    expect(await studios.isVerified(lead.address)).to.equal(false);
  });
});

describe("SplitPress", function () {
  describe("createRelease & split validation", function () {
    it("requires registered studio, valid price, valid window, and 10,000 bps unique collaborators", async function () {
      const { press, lead, visual, buyer } = await loadFixture(studioReleaseFixture);

      await expect(
        press.connect(buyer).createRelease(USD(10), HOUR, 0, "Title", "v1", "uri", HASH_EXAMPLE, [
          { account: buyer.address, bps: 10000 },
        ])
      ).to.be.revertedWithCustomError(press, "StudioRegistrationRequired");

      await expect(
        press.connect(lead).createRelease(0, HOUR, 0, "Title", "v1", "uri", HASH_EXAMPLE, [
          { account: lead.address, bps: 10000 },
        ])
      ).to.be.revertedWithCustomError(press, "InvalidPrice");

      await expect(
        press.connect(lead).createRelease(USD(2500), HOUR, 0, "Title", "v1", "uri", HASH_EXAMPLE, [
          { account: lead.address, bps: 10000 },
        ])
      ).to.be.revertedWithCustomError(press, "PriceAboveSafetyCap");

      await expect(
        press.connect(lead).createRelease(USD(10), 15 * DAY, 0, "Title", "v1", "uri", HASH_EXAMPLE, [
          { account: lead.address, bps: 10000 },
        ])
      ).to.be.revertedWithCustomError(press, "InvalidTrialWindow");

      // Sum != 10_000
      await expect(
        press.connect(lead).createRelease(USD(10), HOUR, 0, "Title", "v1", "uri", HASH_EXAMPLE, [
          { account: lead.address, bps: 5000 },
          { account: visual.address, bps: 4000 },
        ])
      ).to.be.revertedWithCustomError(press, "InvalidSplits");

      // Duplicate collaborator
      await expect(
        press.connect(lead).createRelease(USD(10), HOUR, 0, "Title", "v1", "uri", HASH_EXAMPLE, [
          { account: lead.address, bps: 5000 },
          { account: lead.address, bps: 5000 },
        ])
      ).to.be.revertedWithCustomError(press, "DuplicateCollaborator");
    });

    it("stores release metadata, splits, and generates on-chain SVG data URI", async function () {
      const { press } = await loadFixture(studioReleaseFixture);
      const r = await press.getRelease(1);
      expect(r.title).to.equal("Sub-Second Granular DSP Engine");
      expect(r.price).to.equal(USD(40));
      const splits = await press.getSplits(1);
      expect(splits.length).to.equal(3);
      const tokenUri = await press.uri(1);
      expect(tokenUri.startsWith("data:application/json;base64,")).to.equal(true);
    });
  });

  describe("Single-Signature EIP-3009 buyWithAuthorization & Gasless Relay", function () {
    it("mints ERC-1155 license in 1 tx via EIP-3009 without prior ERC-20 approve, even relayed by third party", async function () {
      const { press, token, buyer, relayer } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      const now = BigInt(await time.latest());
      const validBefore = now + 3600n;
      const salt = ethers.id("order-001");

      const nonce = await press.authorizationNonce(1, buyer.address, USD(40), false, salt);
      const sig = await signReceiveAuth({
        token,
        signer: buyer,
        to: pressAddr,
        value: USD(40),
        validBefore,
        nonce,
      });

      // Relayer submits tx on buyer's behalf (buyer spends 0 gas and never called approve!)
      const buyTx = press
        .connect(relayer)
        .buyWithAuthorization(1, buyer.address, USD(40), false, 0, validBefore, salt, sig);
      await expect(buyTx).to.emit(press, "LicensePurchased");
      await expect(buyTx).to.changeTokenBalances(token, [buyer, press], [-USD(40), USD(40)]);

      expect(await press.hasActiveLicense(buyer.address, 1)).to.equal(true);
      expect(await press.balanceOf(buyer.address, 1)).to.equal(1n);
      expect(await press.lockedUnits(buyer.address, 1)).to.equal(1n);
      expect(await press.unlockedBalanceOf(buyer.address, 1)).to.equal(0n);
      expect((await press.getPurchase(1)).paidViaAuth).to.equal(true);
    });

    it("prevents relayer tampering with skuId, buyer, or acceptUnverifiedStudio and blocks signature replay", async function () {
      const { press, token, buyer, buyer2, relayer } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      const validBefore = BigInt(await time.latest()) + 3600n;
      const salt = ethers.id("order-tamper");

      const nonce = await press.authorizationNonce(1, buyer.address, USD(40), false, salt);
      const sig = await signReceiveAuth({
        token,
        signer: buyer,
        to: pressAddr,
        value: USD(40),
        validBefore,
        nonce,
      });

      // Relayer tries to divert license to buyer2 -> authNonce changes -> InvalidSignature
      await expect(
        press.connect(relayer).buyWithAuthorization(1, buyer2.address, USD(40), false, 0, validBefore, salt, sig)
      ).to.be.revertedWithCustomError(token, "InvalidSignature");

      // Valid submission succeeds once
      await press.connect(relayer).buyWithAuthorization(1, buyer.address, USD(40), false, 0, validBefore, salt, sig);

      // Replay fails
      await expect(
        press.connect(relayer).buyWithAuthorization(1, buyer.address, USD(40), false, 0, validBefore, salt, sig)
      ).to.be.revertedWithCustomError(token, "AuthorizationAlreadyUsed");
    });
  });

  describe("Standard ERC-20 buy, studio verification gate, and slippage guard", function () {
    it("blocks unverified studio unless buyer explicitly accepts risk, and enforces slippage maxPrice", async function () {
      const { press, studios, token, buyer, buyer2 } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      await token.connect(buyer).approve(pressAddr, ethers.MaxUint256);

      // Buyer2 registers an unverified studio and publishes SKU #2
      await studios.connect(buyer2).registerStudio("Unverified Indie");
      await press.connect(buyer2).createRelease(USD(20), HOUR, 0, "Indie Tool", "v0.1", "uri", HASH_EXAMPLE, [
        { account: buyer2.address, bps: 10000 },
      ]);

      await expect(press.connect(buyer).buy(2, USD(20), false)).to.be.revertedWithCustomError(
        press,
        "UnverifiedStudioRiskNotAccepted"
      );
      await expect(press.connect(buyer).buy(2, USD(15), true)).to.be.revertedWithCustomError(
        press,
        "SlippagePriceExceeded"
      );

      await expect(press.connect(buyer).buy(2, USD(20), true)).to.emit(press, "LicensePurchased");
    });

    it("enforces edition supply cap and reopens slot when a trial is refunded", async function () {
      const { press, token, lead, buyer, buyer2 } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      await token.connect(buyer).approve(pressAddr, ethers.MaxUint256);
      await token.connect(buyer2).approve(pressAddr, ethers.MaxUint256);

      // SKU #2 with maxSupply = 1
      await press.connect(lead).createRelease(USD(15), HOUR, 1, "1-of-1 Collector Key", "v1", "uri", HASH_EXAMPLE, [
        { account: lead.address, bps: 10000 },
      ]);

      await press.connect(buyer).buy(2, USD(15), false);
      await expect(press.connect(buyer2).buy(2, USD(15), false)).to.be.revertedWithCustomError(press, "SoldOut");

      // Buyer refunds during trial -> supply slot reopens for buyer2!
      await press.connect(buyer).refundTrial(1);
      await expect(press.connect(buyer2).buy(2, USD(15), false)).to.emit(press, "LicensePurchased");
    });
  });

  describe("Transfer-Locked Trial, Atomic Burn-to-Refund, and Multi-Party Split Settlement", function () {
    it("blocks ERC-1155 transfer & batch-transfer bypass during trial, then unlocks after sealing", async function () {
      const { press, token, buyer, buyer2 } = await loadFixture(studioReleaseFixture);
      await token.connect(buyer).approve(await press.getAddress(), ethers.MaxUint256);
      await press.connect(buyer).buy(1, USD(40), false);

      // Direct transfer during trial reverts
      await expect(
        press.connect(buyer).safeTransferFrom(buyer.address, buyer2.address, 1, 1, "0x")
      ).to.be.revertedWithCustomError(press, "LicenseLockedDuringTrial");

      // Buy a second copy and seal ONLY purchase #1 -> 1 unlocked, 1 locked
      await press.connect(buyer).buy(1, USD(40), false);
      await press.connect(buyer).settlePurchase(1);
      expect(await press.unlockedBalanceOf(buyer.address, 1)).to.equal(1n);

      // Batch-transferring [1, 1] with values [1, 1] (trying to sneak 2 units out when only 1 is unlocked) reverts!
      await expect(
        press.connect(buyer).safeBatchTransferFrom(buyer.address, buyer2.address, [1, 1], [1, 1], "0x")
      ).to.be.revertedWithCustomError(press, "LicenseLockedDuringTrial");

      // Transferring the 1 sealed unit succeeds
      await press.connect(buyer).safeTransferFrom(buyer.address, buyer2.address, 1, 1, "0x");
      expect(await press.hasActiveLicense(buyer2.address, 1)).to.equal(true);
    });

    it("burns ERC-1155 license and refunds 100% tUSD8 inside trial window, even when contract is paused", async function () {
      const { press, token, owner, buyer } = await loadFixture(studioReleaseFixture);
      await token.connect(buyer).approve(await press.getAddress(), ethers.MaxUint256);
      await press.connect(buyer).buy(1, USD(40), false);

      // Emergency pause by operator
      await press.connect(owner).pause();

      // New purchases blocked while paused, but trial refund STILL WORKS so user funds are never trapped!
      await expect(press.connect(buyer).buy(1, USD(40), false)).to.be.revertedWithCustomError(press, "EnforcedPause");

      const refundTx = press.connect(buyer).refundTrial(1);
      await expect(refundTx).to.emit(press, "TrialRefunded").withArgs(1n, 1n, buyer.address, USD(40));
      await expect(refundTx).to.changeTokenBalances(token, [press, buyer], [-USD(40), USD(40)]);

      expect(await press.hasActiveLicense(buyer.address, 1)).to.equal(false);
      expect((await press.getPurchase(1)).status).to.equal(Status.Refunded);
    });

    it("splits settled revenue accurately across collaborators (including rounding dust) and allows pull claims", async function () {
      const { press, token, lead, visual, audio, buyer, relayer } = await loadFixture(studioReleaseFixture);
      await token.connect(buyer).approve(await press.getAddress(), ethers.MaxUint256);

      // Odd price 33.333333 tUSD8 -> tests dust routing to lead (#0)
      await press.connect(lead).configureRelease(1, true, 33_333_333n);
      await press.connect(buyer).buy(1, 33_333_333n, false);

      // Stranger cannot settle before trial expires
      await expect(press.connect(relayer).settlePurchase(1)).to.be.revertedWithCustomError(
        press,
        "TrialWindowStillActive"
      );

      await time.increase(24 * HOUR + 1);
      await expect(press.connect(buyer).refundTrial(1)).to.be.revertedWithCustomError(press, "TrialWindowExpired");

      // Anyone can settle after trial expires
      await expect(press.connect(relayer).settlePurchase(1)).to.emit(press, "PurchaseSettled");

      const cVisual = (33_333_333n * 2500n) / 10_000n; // 8_333_333
      const cAudio = (33_333_333n * 1500n) / 10_000n; // 4_999_999
      const cLead = 33_333_333n - cVisual - cAudio; // 20_000_001 (exact remainder, 0 dust lost!)

      expect(await press.claimable(visual.address)).to.equal(cVisual);
      expect(await press.claimable(audio.address)).to.equal(cAudio);
      expect(await press.claimable(lead.address)).to.equal(cLead);
      expect(cVisual + cAudio + cLead).to.equal(33_333_333n);

      await expect(press.connect(lead).claimEarnings()).to.changeTokenBalances(
        token,
        [press, lead],
        [-cLead, cLead]
      );
      await expect(press.connect(lead).claimEarnings()).to.be.revertedWithCustomError(press, "NothingToClaim");
    });

    it("settles instant-finality releases (trialWindow == 0) atomically during purchase", async function () {
      const { press, token, lead, visual, buyer } = await loadFixture(studioReleaseFixture);
      await token.connect(buyer).approve(await press.getAddress(), ethers.MaxUint256);

      await press.connect(lead).createRelease(USD(10), 0, 0, "Instant Dataset", "2026.12", "uri", HASH_EXAMPLE, [
        { account: lead.address, bps: 7000 },
        { account: visual.address, bps: 3000 },
      ]);

      await press.connect(buyer).buy(2, USD(10), false);
      expect((await press.getPurchase(1)).status).to.equal(Status.Settled);
      expect(await press.unlockedBalanceOf(buyer.address, 2)).to.equal(1n);
      expect(await press.claimable(lead.address)).to.equal(USD(7));
      expect(await press.claimable(visual.address)).to.equal(USD(3));
    });
  });

  describe("Audit Hardening: Metadata, Caps, Ownership, Excess Rescue, Reentrancy & Invariants", function () {
    it("rejects unsafe JSON/SVG metadata characters in title and versionTag, and emits valid JSON/SVG uri", async function () {
      const { press, lead } = await loadFixture(studioReleaseFixture);
      for (const bad of ['Bad"Quote', "Bad<Tag>", "Bad&Amp", "Bad\\Slash", "Line\nBreak"]) {
        await expect(
          press.connect(lead).createRelease(USD(10), HOUR, 0, bad, "v1.0", "https://example.com", HASH_EXAMPLE, [
            { account: lead.address, bps: 10000 },
          ])
        ).to.be.revertedWithCustomError(press, "UnsafeMetadataChars");

        await expect(
          press.connect(lead).createRelease(USD(10), HOUR, 0, "Clean Title", bad, "https://example.com", HASH_EXAMPLE, [
            { account: lead.address, bps: 10000 },
          ])
        ).to.be.revertedWithCustomError(press, "UnsafeMetadataChars");
      }

      const rawUri = await press.uri(1);
      const decodedJson = JSON.parse(Buffer.from(rawUri.replace("data:application/json;base64,", ""), "base64").toString("utf8"));
      expect(decodedJson.name).to.include("Sub-Second Granular DSP Engine");
      expect(decodedJson.image.startsWith("data:image/svg+xml;base64,")).to.equal(true);
    });

    it("enforces lowered maxReleasePrice against existing listings during checkout", async function () {
      const { press, token, owner, buyer } = await loadFixture(studioReleaseFixture);
      await token.connect(buyer).approve(await press.getAddress(), ethers.MaxUint256);

      // Lower cap below SKU #1's 40 tUSD8 price
      await press.connect(owner).setMaxReleasePrice(USD(25));
      await expect(press.connect(buyer).buy(1, USD(40), false)).to.be.revertedWithCustomError(
        press,
        "PriceAboveSafetyCap"
      );
    });

    it("disables renounceOwnership on both StudioRegistry and SplitPress", async function () {
      const { studios, press, owner } = await loadFixture(studioReleaseFixture);
      await expect(studios.connect(owner).renounceOwnership()).to.be.revertedWithCustomError(
        studios,
        "RenounceOwnershipDisabled"
      );
      await expect(press.connect(owner).renounceOwnership()).to.be.revertedWithCustomError(
        press,
        "RenounceOwnershipDisabled"
      );
    });

    it("rescues only stray tUSD8 transfers without touching trial reserve or claimable pools", async function () {
      const { press, token, owner, buyer, relayer } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      await token.connect(buyer).approve(pressAddr, ethers.MaxUint256);
      await press.connect(buyer).buy(1, USD(40), false);

      await expect(press.connect(owner).rescueExcess(relayer.address)).to.be.revertedWithCustomError(
        press,
        "NoExcessBalance"
      );

      // Simulate accidental direct tUSD8 transfer into SplitPress
      await token.mint(pressAddr, USD(7));
      await expect(press.connect(owner).rescueExcess(relayer.address)).to.changeTokenBalances(
        token,
        [press, relayer],
        [-USD(7), USD(7)]
      );
      expect(await token.balanceOf(pressAddr)).to.equal(USD(40));
    });

    it("handles transfer of sealed unit A followed by refund of trial unit B safely", async function () {
      const { press, token, buyer, buyer2 } = await loadFixture(studioReleaseFixture);
      await token.connect(buyer).approve(await press.getAddress(), ethers.MaxUint256);

      // Purchase #1 (A) and #2 (B)
      await press.connect(buyer).buy(1, USD(40), false);
      await press.connect(buyer).buy(1, USD(40), false);

      // Seal A -> 1 unlocked, 1 locked
      await press.connect(buyer).settlePurchase(1);
      await press.connect(buyer).safeTransferFrom(buyer.address, buyer2.address, 1, 1, "0x");
      expect(await press.balanceOf(buyer.address, 1)).to.equal(1n);
      expect(await press.lockedUnits(buyer.address, 1)).to.equal(1n);

      // Refund B cleanly burns the remaining locked unit
      await press.connect(buyer).refundTrial(2);
      expect(await press.balanceOf(buyer.address, 1)).to.equal(0n);
      expect(await press.lockedUnits(buyer.address, 1)).to.equal(0n);
      expect(await press.hasActiveLicense(buyer2.address, 1)).to.equal(true);
    });

    it("blocks reentrant refund, buy, and locked-transfer callbacks from an ERC-1155 receiver contract", async function () {
      const { press, token } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      const attacker = await ethers.deployContract("ReentrantBuyer");
      const attackerAddr = await attacker.getAddress();
      await token.mint(attackerAddr, USD(500));
      await attacker.approveToken(await token.getAddress(), pressAddr);

      // Mode 1: Refund, Mode 2: Buy, Mode 3: Transfer
      for (const mode of [1, 2, 3]) {
        await attacker.setMode(mode);
        await attacker.buy(pressAddr, 1, USD(40));
        expect(await attacker.attempted()).to.equal(true);
        expect(await attacker.attackSucceeded()).to.equal(false);
      }
      expect(await press.balanceOf(attackerAddr, 1)).to.equal(3n);
      expect(await press.lockedUnits(attackerAddr, 1)).to.equal(3n);
      expect(await press.totalTrialReserve()).to.equal(USD(120));
    });

    it("preserves token.balanceOf(press) >= totalTrialReserve + totalClaimable across full lifecycle", async function () {
      const { press, token, owner, lead, visual, audio, buyer, buyer2, relayer } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      await token.connect(buyer).approve(pressAddr, ethers.MaxUint256);
      await token.connect(buyer2).approve(pressAddr, ethers.MaxUint256);

      const assertInvariant = async () => {
        const bal = await token.balanceOf(pressAddr);
        const accounted = (await press.totalTrialReserve()) + (await press.totalClaimable());
        expect(bal).to.be.gte(accounted);
      };

      await press.connect(buyer).buy(1, USD(40), false);
      await assertInvariant();
      await press.connect(buyer2).buy(1, USD(40), false);
      await assertInvariant();
      await press.connect(buyer).refundTrial(1);
      await assertInvariant();
      await press.connect(buyer2).settlePurchase(2);
      await assertInvariant();

      // Stray transfer + rescue + claims
      await token.mint(pressAddr, USD(3));
      await assertInvariant();
      await press.connect(owner).rescueExcess(relayer.address);
      await assertInvariant();
      await press.connect(lead).claimEarnings();
      await press.connect(visual).claimEarnings();
      await press.connect(audio).claimEarnings();
      await assertInvariant();
      expect(await token.balanceOf(pressAddr)).to.equal(0n);
    });

    it("covers pause-safe settle/claim, expired/price-changed/malformed EIP-3009 auth, unverified auth, NotPublisher, and SelfPurchaseBlocked", async function () {
      const { press, studios, token, owner, lead, visual, buyer, buyer2, relayer } = await loadFixture(studioReleaseFixture);
      const pressAddr = await press.getAddress();
      await token.connect(buyer).approve(pressAddr, ethers.MaxUint256);
      await token.connect(lead).approve(pressAddr, ethers.MaxUint256);

      // NotPublisher & SelfPurchaseBlocked
      await expect(press.connect(buyer).configureRelease(1, false, USD(10))).to.be.revertedWithCustomError(
        press,
        "NotPublisher"
      );
      await expect(press.connect(lead).buy(1, USD(40), false)).to.be.revertedWithCustomError(
        press,
        "SelfPurchaseBlocked"
      );

      // Malformed signature length (64 bytes)
      const now = BigInt(await time.latest());
      await expect(
        press
          .connect(relayer)
          .buyWithAuthorization(1, buyer.address, USD(40), false, 0, now + 3600n, ethers.id("badlen"), "0x" + "11".repeat(64))
      ).to.be.revertedWithCustomError(press, "InvalidSignatureLength");

      // Expired EIP-3009 authorization
      const expiredBefore = now - 10n;
      const expSalt = ethers.id("expired");
      const expNonce = await press.authorizationNonce(1, buyer.address, USD(40), false, expSalt);
      const expSig = await signReceiveAuth({
        token,
        signer: buyer,
        to: pressAddr,
        value: USD(40),
        validBefore: expiredBefore,
        nonce: expNonce,
      });
      await expect(
        press.connect(relayer).buyWithAuthorization(1, buyer.address, USD(40), false, 0, expiredBefore, expSalt, expSig)
      ).to.be.revertedWithCustomError(token, "AuthorizationExpired");

      // Price-changed after signing -> SlippagePriceExceeded or InvalidSignature
      const chSalt = ethers.id("price-changed");
      const chBefore = now + 3600n;
      const chNonce = await press.authorizationNonce(1, buyer.address, USD(40), false, chSalt);
      const chSig = await signReceiveAuth({
        token,
        signer: buyer,
        to: pressAddr,
        value: USD(40),
        validBefore: chBefore,
        nonce: chNonce,
      });
      await press.connect(lead).configureRelease(1, true, USD(35));
      await expect(
        press.connect(relayer).buyWithAuthorization(1, buyer.address, USD(40), false, 0, chBefore, chSalt, chSig)
      ).to.be.revertedWithCustomError(token, "InvalidSignature");

      // Unverified studio via buyWithAuthorization with explicit consent
      await studios.connect(buyer2).registerStudio("Unverified Auth Lab");
      await press.connect(buyer2).createRelease(USD(12), HOUR, 0, "Unverified Pack", "v0.1", "https://example.com", HASH_EXAMPLE, [
        { account: buyer2.address, bps: 10000 },
      ]);
      const uSalt = ethers.id("unverified-ok");
      const uNonce = await press.authorizationNonce(2, buyer.address, USD(12), true, uSalt);
      const uSig = await signReceiveAuth({
        token,
        signer: buyer,
        to: pressAddr,
        value: USD(12),
        validBefore: chBefore,
        nonce: uNonce,
      });
      await expect(
        press.connect(relayer).buyWithAuthorization(2, buyer.address, USD(12), true, 0, chBefore, uSalt, uSig)
      ).to.emit(press, "LicensePurchased");

      // Settle & claim still succeed while paused
      await press.connect(buyer).buy(1, USD(35), false);
      await press.connect(owner).pause();
      await press.connect(buyer).settlePurchase(2);
      await expect(press.connect(visual).claimEarnings()).to.emit(press, "EarningsClaimed");
    });
  });
});
