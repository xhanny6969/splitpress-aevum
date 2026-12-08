// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title StudioRegistry
/// @notice On-chain publisher identity & verification directory for SplitPress on QDay Aevum.
/// Renaming a verified studio clears its verification badge to prevent bait-and-switch takeovers.
contract StudioRegistry is Ownable {
    struct Studio {
        string name;
        bool verified;
        uint64 registeredAt;
        uint64 updatedAt;
    }

    uint256 public constant MAX_NAME_LENGTH = 64;

    mapping(address => Studio) private _studios;

    event StudioRegistered(address indexed studio, string name);
    event StudioRenamed(address indexed studio, string oldName, string newName);
    event StudioVerified(address indexed studio, address indexed verifier);
    event StudioVerificationRevoked(address indexed studio, address indexed verifier);

    error EmptyStudioName();
    error StudioNameTooLong();
    error StudioNotRegistered();
    error RenounceOwnershipDisabled();

    constructor(address initialOwner) Ownable(initialOwner) {}

    /// @dev Renouncing would make verification impossible forever, so it is disabled.
    function renounceOwnership() public pure override {
        revert RenounceOwnershipDisabled();
    }

    function registerStudio(string calldata name) external {
        uint256 len = bytes(name).length;
        if (len == 0) revert EmptyStudioName();
        if (len > MAX_NAME_LENGTH) revert StudioNameTooLong();

        Studio storage s = _studios[msg.sender];
        uint64 nowTs = uint64(block.timestamp);

        if (s.registeredAt == 0) {
            s.name = name;
            s.registeredAt = nowTs;
            s.updatedAt = nowTs;
            emit StudioRegistered(msg.sender, name);
        } else {
            string memory prev = s.name;
            s.name = name;
            s.updatedAt = nowTs;
            if (s.verified) {
                s.verified = false;
                emit StudioVerificationRevoked(msg.sender, address(0));
            }
            emit StudioRenamed(msg.sender, prev, name);
        }
    }

    function verifyStudio(address studio) external onlyOwner {
        if (_studios[studio].registeredAt == 0) revert StudioNotRegistered();
        _studios[studio].verified = true;
        emit StudioVerified(studio, msg.sender);
    }

    function revokeStudio(address studio) external onlyOwner {
        if (_studios[studio].registeredAt == 0) revert StudioNotRegistered();
        _studios[studio].verified = false;
        emit StudioVerificationRevoked(studio, msg.sender);
    }

    function getStudio(address studio) external view returns (Studio memory) {
        return _studios[studio];
    }

    function isRegistered(address studio) external view returns (bool) {
        return _studios[studio].registeredAt != 0;
    }

    function isVerified(address studio) external view returns (bool) {
        return _studios[studio].verified;
    }
}
