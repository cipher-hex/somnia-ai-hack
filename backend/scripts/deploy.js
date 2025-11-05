const { ethers } = require("hardhat");
const fs = require("fs");

async function main() {
  //Deploy contract using this account
  const [deployer] = await ethers.getSigners();
  console.log("Deploying contracts with account:", deployer.address);
  // deployer account native balance
  console.log("Account balance:", (await deployer.getBalance()).toString());
  // Deploy USDT contract
  const USDT = await ethers.getContractFactory("USDT");
  const usdt = await USDT.deploy();
  await usdt.deployed();
  // usdt contract address
  console.log("USDT contract deployed to:", usdt.address);
  // Deploy DappWorks contract
  const DappWorks = await ethers.getContractFactory("DappWorks");
  const dappworks = await DappWorks.deploy(usdt.address);
  await dappworks.deployed();
  // dappworks contract address
  console.log("DappWorks contract deployed to:", dappworks.address);
  const addresses = JSON.stringify(
    { DappWorks: dappworks.address, USDT: usdt.address },
    null,
    4
  );

  fs.writeFile(
    "./abis/contractAddress.json",
    addresses,
    "utf8",
    (err) => {
      if (err) {
        console.error(err);
        return;
      }
      console.log("Deployed contract addresses", addresses);
    }
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
