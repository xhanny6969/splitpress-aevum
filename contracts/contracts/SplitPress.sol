// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

import {ITUSD8} from "./interfaces/ITUSD8.sol";
import {StudioRegistry} from "./StudioRegistry.sol";

/// @title SplitPress
/// @notice Refundable ERC-1155 digital ownership licenses, multi-party collaborator revenue splits,
/// and native EIP-3009 single-signature tUSD8 checkout on QDay Aevum.
contract SplitPress is ERC1155, Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Strings for uint256;

    enum PurchaseStatus {
        None,
        InTrial,
        Settled,
        Refunded
    }

    struct Split {
        address account;
        uint16 bps; // out of 10_000
    }

    struct Release {
        address publisher;
        uint256 price; // tUSD8 (6 decimals)
        uint64 trialWindow; // 0 .. 14 days
        uint32 maxSupply; // 0 = unlimited edition
        uint32 activeSupply; // minted minus refunded
        uint64 createdAt;
        bool active;
        uint256 totalSettled;
        string title;
        string versionTag;
        string artifactUri;
        bytes32 contentHash;
    }

    struct Purchase {
        uint256 skuId;
        address buyer;
        uint256 paidAmount;
        uint64 boughtAt;
        uint64 trialEndsAt;
        PurchaseStatus status;
        bool paidViaAuth;
    }

    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint256 public constant MAX_COLLABORATORS = 8;
    uint64 public constant MAX_TRIAL_WINDOW = 14 days;
    uint256 public constant MAX_TITLE_LENGTH = 80;
    uint256 public constant MAX_VERSION_LENGTH = 24;
    uint256 public constant MAX_URI_LENGTH = 200;

    ITUSD8 public immutable token;
    StudioRegistry public immutable studios;

    uint256 public maxReleasePrice;
    uint256 public releaseCount;
    uint256 public purchaseCount;

    uint256 public totalTrialReserve;
    uint256 public totalClaimable;

    mapping(uint256 => Release) private _releases;
    mapping(uint256 => Split[]) private _splits;
    mapping(uint256 => Purchase) private _purchases;

    mapping(address => uint256[]) private _buyerPurchases;
    mapping(uint256 => uint256[]) private _releasePurchases;
    mapping(address => uint256[]) private _publisherReleases;

    /// @notice Units of (account, skuId) currently locked in an active refundable trial.
    mapping(address => mapping(uint256 => uint256)) public lockedUnits;

    /// @notice Pull-payment tUSD8 balances credited to collaborators upon settlement.
    mapping(address => uint256) public claimable;
    mapping(address => uint256) public totalEarned;

    event ReleaseCreated(
        uint256 indexed skuId,
        address indexed publisher,
        uint256 price,
        uint64 trialWindow,
        uint32 maxSupply,
        string title,
        string versionTag
    );
    event ReleaseStatusUpdated(uint256 indexed skuId, bool active, uint256 price);
    event LicensePurchased(
        uint256 indexed purchaseId,
        uint256 indexed skuId,
        address indexed buyer,
        uint256 amount,
        uint64 trialEndsAt,
        bool paidViaAuth,
        bool studioVerified
    );
    event TrialRefunded(uint256 indexed purchaseId, uint256 indexed skuId, address indexed buyer, uint256 amount);
    event PurchaseSettled(uint256 indexed purchaseId, uint256 indexed skuId, address indexed triggeredBy, uint256 amount);
    event SplitCredited(uint256 indexed purchaseId, uint256 indexed skuId, address indexed collaborator, uint256 amount);
    event EarningsClaimed(address indexed collaborator, uint256 amount);
    event MaxReleasePriceUpdated(uint256 oldMax, uint256 newMax);

    error StudioRegistrationRequired();
    error InvalidPrice();
    error PriceAboveSafetyCap();
    error InvalidTrialWindow();
    error InvalidTextLength();
    error InvalidSplits();
    error DuplicateCollaborator();
    error ReleaseInactive();
    error NotPublisher();
    error SoldOut();
    error SelfPurchaseBlocked();
    error SlippagePriceExceeded();
    error UnverifiedStudioRiskNotAccepted();
    error InvalidPurchaseStatus();
    error NotBuyer();
    error TrialWindowExpired();
    error TrialWindowStillActive();
    error LicenseLockedDuringTrial();
    error NothingToClaim();
    error InvalidSignatureLength();
    error UnsafeMetadataChars();
    error RenounceOwnershipDisabled();
    error NoExcessBalance();
    error InvalidRecipient();

    event ExcessRescued(address indexed to, uint256 amount);

    constructor(address initialOwner, ITUSD8 token_, StudioRegistry studios_, uint256 maxReleasePrice_)
        ERC1155("")
        Ownable(initialOwner)
    {
        token = token_;
        studios = studios_;
        maxReleasePrice = maxReleasePrice_;
    }

    /// @dev Renouncing while paused would freeze buying for good, so it is disabled.
    function renounceOwnership() public pure override {
        revert RenounceOwnershipDisabled();
    }

    /// @dev Rejects control bytes and characters that could break the on-chain JSON or SVG in uri().
    function _assertSafeText(string calldata s) private pure {
        bytes calldata b = bytes(s);
        for (uint256 i = 0; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c < 0x20 || c == 0x22 || c == 0x26 || c == 0x3c || c == 0x3e || c == 0x5c) {
                revert UnsafeMetadataChars();
            }
        }
    }

    // --------------------------------------------------------- studio / catalog

    function createRelease(
        uint256 price,
        uint64 trialWindow,
        uint32 maxSupply,
        string calldata title,
        string calldata versionTag,
        string calldata artifactUri,
        bytes32 contentHash,
        Split[] calldata splits
    ) external whenNotPaused returns (uint256 skuId) {
        if (!studios.isRegistered(msg.sender)) revert StudioRegistrationRequired();
        if (price == 0) revert InvalidPrice();
        if (price > maxReleasePrice) revert PriceAboveSafetyCap();
        if (trialWindow > MAX_TRIAL_WINDOW) revert InvalidTrialWindow();

        uint256 tLen = bytes(title).length;
        uint256 vLen = bytes(versionTag).length;
        uint256 uLen = bytes(artifactUri).length;
        if (tLen == 0 || tLen > MAX_TITLE_LENGTH || vLen == 0 || vLen > MAX_VERSION_LENGTH || uLen > MAX_URI_LENGTH) {
            revert InvalidTextLength();
        }
        _assertSafeText(title);
        _assertSafeText(versionTag);

        if (splits.length == 0 || splits.length > MAX_COLLABORATORS) revert InvalidSplits();
        uint256 sumBps;
        for (uint256 i = 0; i < splits.length; ++i) {
            if (splits[i].account == address(0) || splits[i].bps == 0) revert InvalidSplits();
            for (uint256 j = 0; j < i; ++j) {
                if (splits[j].account == splits[i].account) revert DuplicateCollaborator();
            }
            sumBps += splits[i].bps;
        }
        if (sumBps != BPS_DENOMINATOR) revert InvalidSplits();

        skuId = ++releaseCount;
        Release storage r = _releases[skuId];
        r.publisher = msg.sender;
        r.price = price;
        r.trialWindow = trialWindow;
        r.maxSupply = maxSupply;
        r.createdAt = uint64(block.timestamp);
        r.active = true;
        r.title = title;
        r.versionTag = versionTag;
        r.artifactUri = artifactUri;
        r.contentHash = contentHash;

        for (uint256 i = 0; i < splits.length; ++i) {
            _splits[skuId].push(splits[i]);
        }
        _publisherReleases[msg.sender].push(skuId);

        emit ReleaseCreated(skuId, msg.sender, price, trialWindow, maxSupply, title, versionTag);
    }

    function configureRelease(uint256 skuId, bool active, uint256 newPrice) external {
        Release storage r = _releases[skuId];
        if (r.publisher != msg.sender) revert NotPublisher();
        if (newPrice == 0) revert InvalidPrice();
        if (newPrice > maxReleasePrice) revert PriceAboveSafetyCap();
        r.active = active;
        r.price = newPrice;
        emit ReleaseStatusUpdated(skuId, active, newPrice);
    }

    // ------------------------------------------------------------- checkout

    /// @notice Standard 2-step ERC-20 purchase (requires prior tUSD8 approve).
    function buy(uint256 skuId, uint256 maxPrice, bool acceptUnverifiedStudio)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 purchaseId)
    {
        Release storage r = _validateBuy(skuId, msg.sender, maxPrice, acceptUnverifiedStudio);
        uint256 price = r.price;

        IERC20(address(token)).safeTransferFrom(msg.sender, address(this), price);
        purchaseId = _finalizeMintAndAccounting(skuId, r, msg.sender, price, false);
    }

    /// @notice Single-signature EIP-3009 purchase (self-submitted or relayed gaslessly).
    /// Binds the EIP-3009 nonce to (chainId, contract, skuId, buyer, price, acceptUnverifiedStudio, clientSalt).
    function buyWithAuthorization(
        uint256 skuId,
        address buyer,
        uint256 maxPrice,
        bool acceptUnverifiedStudio,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 clientSalt,
        bytes calldata signature
    ) external whenNotPaused nonReentrant returns (uint256 purchaseId) {
        Release storage r = _validateBuy(skuId, buyer, maxPrice, acceptUnverifiedStudio);
        uint256 price = r.price;

        bytes32 authNonce = authorizationNonce(skuId, buyer, price, acceptUnverifiedStudio, clientSalt);
        if (signature.length != 65) revert InvalidSignatureLength();
        bytes32 sigR = bytes32(signature[0:32]);
        bytes32 sigS = bytes32(signature[32:64]);
        uint8 sigV = uint8(signature[64]);
        if (sigV < 27) sigV += 27;
        // (v, r, s) overload exists in every FiatTokenV2.x release.
        token.receiveWithAuthorization(buyer, address(this), price, validAfter, validBefore, authNonce, sigV, sigR, sigS);

        purchaseId = _finalizeMintAndAccounting(skuId, r, buyer, price, true);
    }

    function authorizationNonce(
        uint256 skuId,
        address buyer,
        uint256 price,
        bool acceptUnverifiedStudio,
        bytes32 clientSalt
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "SPLITPRESS_EIP3009_V1",
                block.chainid,
                address(this),
                skuId,
                buyer,
                price,
                acceptUnverifiedStudio,
                clientSalt
            )
        );
    }

    function _validateBuy(uint256 skuId, address buyer, uint256 maxPrice, bool acceptUnverifiedStudio)
        private
        view
        returns (Release storage r)
    {
        r = _releases[skuId];
        if (!r.active || r.publisher == address(0)) revert ReleaseInactive();
        if (buyer == address(0) || buyer == r.publisher) revert SelfPurchaseBlocked();
        if (r.price > maxPrice) revert SlippagePriceExceeded();
        if (r.price > maxReleasePrice) revert PriceAboveSafetyCap();
        if (r.maxSupply != 0 && r.activeSupply >= r.maxSupply) revert SoldOut();
        if (!studios.isVerified(r.publisher) && !acceptUnverifiedStudio) {
            revert UnverifiedStudioRiskNotAccepted();
        }
    }

    function _finalizeMintAndAccounting(
        uint256 skuId,
        Release storage r,
        address buyer,
        uint256 price,
        bool paidViaAuth
    ) private returns (uint256 purchaseId) {
        r.activeSupply += 1;
        uint64 nowTs = uint64(block.timestamp);
        uint64 endsAt = nowTs + r.trialWindow;
        bool verified = studios.isVerified(r.publisher);

        purchaseId = ++purchaseCount;
        Purchase storage p = _purchases[purchaseId];
        p.skuId = skuId;
        p.buyer = buyer;
        p.paidAmount = price;
        p.boughtAt = nowTs;
        p.trialEndsAt = endsAt;
        p.paidViaAuth = paidViaAuth;

        _buyerPurchases[buyer].push(purchaseId);
        _releasePurchases[skuId].push(purchaseId);

        if (r.trialWindow == 0) {
            p.status = PurchaseStatus.Settled;
            emit LicensePurchased(purchaseId, skuId, buyer, price, endsAt, paidViaAuth, verified);
            _distributeSplits(purchaseId, skuId, r, price);
            emit PurchaseSettled(purchaseId, skuId, buyer, price);
            _mint(buyer, skuId, 1, "");
        } else {
            p.status = PurchaseStatus.InTrial;
            lockedUnits[buyer][skuId] += 1;
            totalTrialReserve += price;
            emit LicensePurchased(purchaseId, skuId, buyer, price, endsAt, paidViaAuth, verified);
            _mint(buyer, skuId, 1, "");
        }
    }

    // --------------------------------------------- trial refund & settlement

    /// @notice Buyer burns the trial ERC-1155 license within trialWindow and receives 100% tUSD8 back.
    /// Intentionally remains callable while paused so user funds are never trapped.
    function refundTrial(uint256 purchaseId) external nonReentrant {
        Purchase storage p = _purchases[purchaseId];
        if (p.status != PurchaseStatus.InTrial) revert InvalidPurchaseStatus();
        if (p.buyer != msg.sender) revert NotBuyer();
        if (block.timestamp >= p.trialEndsAt) revert TrialWindowExpired();

        uint256 skuId = p.skuId;
        uint256 amount = p.paidAmount;

        p.status = PurchaseStatus.Refunded;
        lockedUnits[msg.sender][skuId] -= 1;
        totalTrialReserve -= amount;
        _releases[skuId].activeSupply -= 1;

        _burn(msg.sender, skuId, 1);
        IERC20(address(token)).safeTransfer(msg.sender, amount);

        emit TrialRefunded(purchaseId, skuId, msg.sender, amount);
    }

    /// @notice Seals the license (unlocking ERC-1155 transferability) and splits tUSD8 to collaborators.
    /// Buyer may seal early at any time; anyone may settle once trialEndsAt passes.
    function settlePurchase(uint256 purchaseId) external nonReentrant {
        Purchase storage p = _purchases[purchaseId];
        if (p.status != PurchaseStatus.InTrial) revert InvalidPurchaseStatus();
        if (msg.sender != p.buyer && block.timestamp < p.trialEndsAt) {
            revert TrialWindowStillActive();
        }

        uint256 skuId = p.skuId;
        uint256 amount = p.paidAmount;

        p.status = PurchaseStatus.Settled;
        lockedUnits[p.buyer][skuId] -= 1;
        totalTrialReserve -= amount;

        _distributeSplits(purchaseId, skuId, _releases[skuId], amount);
        emit PurchaseSettled(purchaseId, skuId, msg.sender, amount);
    }

    function _distributeSplits(uint256 purchaseId, uint256 skuId, Release storage r, uint256 amount) private {
        Split[] storage sp = _splits[skuId];
        uint256 distributed;
        for (uint256 i = 1; i < sp.length; ++i) {
            uint256 cut = (amount * sp[i].bps) / BPS_DENOMINATOR;
            distributed += cut;
            claimable[sp[i].account] += cut;
            totalEarned[sp[i].account] += cut;
            emit SplitCredited(purchaseId, skuId, sp[i].account, cut);
        }
        // Lead collaborator (#0) receives exact remainder so zero dust is ever stranded.
        uint256 leadCut = amount - distributed;
        claimable[sp[0].account] += leadCut;
        totalEarned[sp[0].account] += leadCut;
        emit SplitCredited(purchaseId, skuId, sp[0].account, leadCut);

        totalClaimable += amount;
        r.totalSettled += amount;
    }

    /// @notice Collaborators pull their settled tUSD8 revenue (available even while paused).
    function claimEarnings() external nonReentrant returns (uint256 amount) {
        amount = claimable[msg.sender];
        if (amount == 0) revert NothingToClaim();
        claimable[msg.sender] = 0;
        totalClaimable -= amount;
        IERC20(address(token)).safeTransfer(msg.sender, amount);
        emit EarningsClaimed(msg.sender, amount);
    }

    // ------------------------------------------------------ operator safety

    function setMaxReleasePrice(uint256 newMax) external onlyOwner {
        if (newMax == 0) revert InvalidPrice();
        emit MaxReleasePriceUpdated(maxReleasePrice, newMax);
        maxReleasePrice = newMax;
    }

    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Sweeps only tokens sent here by mistake. Never touches trial reserve or claimable splits.
    function rescueExcess(address to) external onlyOwner nonReentrant returns (uint256 excess) {
        if (to == address(0)) revert InvalidRecipient();
        uint256 bal = IERC20(address(token)).balanceOf(address(this));
        uint256 accounted = totalTrialReserve + totalClaimable;
        if (bal <= accounted) revert NoExcessBalance();
        excess = bal - accounted;
        IERC20(address(token)).safeTransfer(to, excess);
        emit ExcessRescued(to, excess);
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------ ERC-1155 transfer lock

    function _update(address from, address to, uint256[] memory ids, uint256[] memory values) internal override {
        super._update(from, to, ids, values);
        if (from != address(0) && to != address(0)) {
            for (uint256 i = 0; i < ids.length; ++i) {
                if (balanceOf(from, ids[i]) < lockedUnits[from][ids[i]]) {
                    revert LicenseLockedDuringTrial();
                }
            }
        }
    }

    // ------------------------------------------------------------- views

    function getRelease(uint256 skuId) external view returns (Release memory) {
        return _releases[skuId];
    }

    function getSplits(uint256 skuId) external view returns (Split[] memory) {
        return _splits[skuId];
    }

    function getPurchase(uint256 purchaseId) external view returns (Purchase memory) {
        return _purchases[purchaseId];
    }

    function getBuyerPurchases(address buyer) external view returns (uint256[] memory) {
        return _buyerPurchases[buyer];
    }

    function getReleasePurchases(uint256 skuId) external view returns (uint256[] memory) {
        return _releasePurchases[skuId];
    }

    function getPublisherReleases(address publisher) external view returns (uint256[] memory) {
        return _publisherReleases[publisher];
    }

    function hasActiveLicense(address account, uint256 skuId) external view returns (bool) {
        return balanceOf(account, skuId) > 0;
    }

    function unlockedBalanceOf(address account, uint256 skuId) external view returns (uint256) {
        uint256 bal = balanceOf(account, skuId);
        uint256 locked = lockedUnits[account][skuId];
        return bal > locked ? bal - locked : 0;
    }

    /// @notice On-chain SVG keycard metadata so explorers and wallets render licenses without external servers.
    function uri(uint256 skuId) public view override returns (string memory) {
        Release storage r = _releases[skuId];
        if (r.publisher == address(0)) return "";
        uint256 whole = r.price / 1e6;
        uint256 cents = (r.price % 1e6) / 1e4;
        string memory centsStr = cents < 10 ? string.concat("0", cents.toString()) : cents.toString();

        string memory svg = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260">',
            '<rect width="420" height="260" fill="#F3F0E6"/>',
            '<rect x="14" y="14" width="392" height="232" fill="#FCFBF7" stroke="#141517" stroke-width="2"/>',
            '<rect x="14" y="14" width="392" height="38" fill="#141517"/>',
            '<text x="28" y="38" fill="#FCFBF7" font-family="monospace" font-size="13">SPLITPRESS LICENSE // SKU-',
            skuId.toString(),
            "</text>",
            '<text x="28" y="92" fill="#141517" font-family="Georgia,serif" font-size="22" font-weight="bold">',
            r.title,
            "</text>",
            '<text x="28" y="122" fill="#4A4E54" font-family="monospace" font-size="13">EDITION ',
            r.versionTag,
            " | ",
            whole.toString(),
            ".",
            centsStr,
            " tUSD8</text>",
            '<text x="28" y="222" fill="#145A36" font-family="monospace" font-size="12">QDAY AEVUM CHAIN 44005 | SPLITS: ',
            _splits[skuId].length.toString(),
            "</text></svg>"
        );

        string memory json = string.concat(
            '{"name":"SplitPress License #',
            skuId.toString(),
            " - ",
            r.title,
            '","description":"Verifiable ERC-1155 digital ownership license settled in tUSD8 on QDay Aevum.","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(svg)),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }
}
