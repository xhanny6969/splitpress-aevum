require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const { PRIVATE_KEY, AGENT_PRIVATE_KEY, RELAYER_PRIVATE_KEY, AEVUM_RPC_URL } = process.env;

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      // QDay Aevum testnet runs Shanghai EVM (no Cancun MCOPY opcode)
      evmVersion: "shanghai",
    },
  },
  networks: {
    aevum: {
      url: AEVUM_RPC_URL || "https://rpc-test.qday.info",
      chainId: 44005,
      // Order: [0] deployer/publisher, [1] agent buyer, [2] optional relayer (only present keys are used)
      accounts: [PRIVATE_KEY, AGENT_PRIVATE_KEY, RELAYER_PRIVATE_KEY].filter(Boolean),
    },
  },
};
