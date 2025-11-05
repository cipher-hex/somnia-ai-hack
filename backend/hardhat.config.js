require("@nomiclabs/hardhat-waffle");
require("dotenv").config();

const PRIVATE_KEY = process.env.PRIVATE_KEY || "";
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL || "";
const HEDERA_TESTNET_URL = process.env.HEDERA_TESTNET_URL || "";
const HEDERA_TESTNET_PRIVATE_KEY = process.env.HEDERA_TESTNET_PRIVATE_KEY || "";
const HY_PRIVATE_KEY = process.env.HY_PRIVATE_KEY || "";

module.exports = {
  solidity: {
    version: "0.8.18",
    settings: {
      optimizer: {
        enabled: true,
        runs: 150, // lower runs to minimize bytecode size
      },
      metadata: {
        bytecodeHash: "ipfs",
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 1337,
    },
    sepolia: {
      url: SEPOLIA_RPC_URL,
      accounts: PRIVATE_KEY ? [PRIVATE_KEY] : [],
      chainId: 11155111,
    },
    // add hedera testnet
    hedera: {
      url: HEDERA_TESTNET_URL,
      accounts: [HEDERA_TESTNET_PRIVATE_KEY],
      chainId: 296,
    },
    // add core testnet
    core: {
      url: "https://rpc.test2.btcs.network",
      accounts: [PRIVATE_KEY],
      chainId: 1114,
    },
    //add hyperion testnet
    hyperion: {
      url: "https://hyperion-testnet.metisdevops.link",
      accounts: [HY_PRIVATE_KEY],
      chainId: 133717,
    },
    // add sonic testnet
    sonic: {
      url: "https://rpc.testnet.soniclabs.com",
      accounts: [PRIVATE_KEY],
      chainId: 14601,
    },
    // Somnia testnet
    somnia: {
      url: "https://dream-rpc.somnia.network",
      accounts: [PRIVATE_KEY],
      chainId: 50312,
    },
  },
  paths: {
    sources: "./contracts",
    artifacts: "./abis",
    cache: "./cache",
    tests: "./test",
  },
  mocha: {
    timeout: 40000,
  },
};
