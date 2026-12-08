// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC1155Receiver} from "@openzeppelin/contracts/token/ERC1155/IERC1155Receiver.sol";
import {IERC165} from "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface ISplitPressLike {
    function buy(uint256 skuId, uint256 maxPrice, bool acceptUnverifiedStudio) external returns (uint256);
    function refundTrial(uint256 purchaseId) external;
    function safeTransferFrom(address from, address to, uint256 id, uint256 value, bytes calldata data) external;
}

/// @dev Test-only ERC-1155 receiver that tries to re-enter SplitPress inside onERC1155Received.
contract ReentrantBuyer is IERC1155Receiver {
    enum Mode {
        None,
        Refund,
        Buy,
        Transfer
    }

    ISplitPressLike public press;
    Mode public mode;
    bool public attempted;
    bool public attackSucceeded;

    function setMode(Mode m) external {
        mode = m;
        attempted = false;
        attackSucceeded = false;
    }

    function approveToken(IERC20 token, address spender) external {
        token.approve(spender, type(uint256).max);
    }

    function buy(address press_, uint256 skuId, uint256 maxPrice) external returns (uint256) {
        press = ISplitPressLike(press_);
        return press.buy(skuId, maxPrice, false);
    }

    function onERC1155Received(address, address, uint256 id, uint256, bytes calldata) external returns (bytes4) {
        if (mode != Mode.None && !attempted) {
            attempted = true;
            if (mode == Mode.Refund) {
                try press.refundTrial(1) {
                    attackSucceeded = true;
                } catch {}
            } else if (mode == Mode.Buy) {
                try press.buy(id, type(uint256).max, false) {
                    attackSucceeded = true;
                } catch {}
            } else if (mode == Mode.Transfer) {
                try press.safeTransferFrom(address(this), address(0xdead), id, 1, "") {
                    attackSucceeded = true;
                } catch {}
            }
        }
        return IERC1155Receiver.onERC1155Received.selector;
    }

    function onERC1155BatchReceived(address, address, uint256[] calldata, uint256[] calldata, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        return IERC1155Receiver.onERC1155BatchReceived.selector;
    }

    function supportsInterface(bytes4 interfaceId) external pure returns (bool) {
        return interfaceId == type(IERC1155Receiver).interfaceId || interfaceId == type(IERC165).interfaceId;
    }
}
