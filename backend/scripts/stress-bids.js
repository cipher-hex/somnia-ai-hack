// Stress test script: generate 100 wallets, fund with native gas, and bid 100 USDT on all open jobs
// Usage: pnpm hardhat run scripts/stress-bids.js --network hedera

const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

// Resolve addresses file safely: Backend/abis can be wiped when Hardhat regenerates artifacts
const ADDRESS_CANDIDATES = [
  path.join(__dirname, "../abis/contractAddress.json"), // Backend artifacts dir (may be wiped)
  path.join(__dirname, "../../Frontend/src/abis/contractAddress.json"), // Frontend stable path
];
function resolveAddressesPath() {
  for (const p of ADDRESS_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}
// Resolve ABI path from Backend artifacts, or fallback to Frontend copy
const ABI_CANDIDATES = [
  path.join(__dirname, "../abis/contracts/DappWorks.sol/DappWorks.json"),
  path.join(
    __dirname,
    "../../Frontend/src/abis/contracts/DappWorks.sol/DappWorks.json"
  ),
];
function resolveAbiPath() {
  for (const p of ABI_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}
const WALLETS_STORE = path.join(__dirname, "generated-wallets.json");

// Config
const NUM_WALLETS = parseInt(process.env.STRESS_WALLETS || "10", 10);
const BID_AMOUNT = process.env.BID_AMOUNT || "77"; // in tokens (USDT has 18 decimals)
const FUND_PER_WALLET = process.env.FUND_PER_WALLET || "0.008"; // native gas amount per wallet
const MAX_PARALLEL_FUND_TX = parseInt(
  process.env.MAX_PARALLEL_FUND_TX || "5",
  10
);
const MAX_PARALLEL_WALLET_BIDS = parseInt(
  process.env.MAX_PARALLEL_WALLET_BIDS || "2",
  10
);
const MIN_GAS_FOR_BID = ethers.utils.parseEther(
  process.env.MIN_GAS_FOR_BID || "0.00001"
);

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  // Load deployer signer (from --network config)
  const [deployer] = await ethers.getSigners();
  const provider = deployer.provider;

  console.log(`Using deployer: ${deployer.address}`);
  console.log(`Network: ${(await provider.getNetwork()).chainId}`);

  // Load addresses and ABI
  const ADDRESSES_PATH = resolveAddressesPath();
  if (!ADDRESSES_PATH) {
    throw new Error(
      "contractAddress.json not found in Backend/abis or Frontend/src/abis. Ensure contracts are deployed and addresses are exported."
    );
  }
  const addresses = JSON.parse(fs.readFileSync(ADDRESSES_PATH, "utf8"));
  const envAddress = process.env.DAPPWORKS_ADDRESS;
  const dappWorksAddress = envAddress || addresses.DappWorks;
  const DAPPWORKS_ABI_PATH = resolveAbiPath();
  if (!DAPPWORKS_ABI_PATH) {
    throw new Error(
      "DappWorks ABI not found in Backend/abis or Frontend/src/abis. Compile or build Frontend."
    );
  }
  const dappWorksAbi = JSON.parse(
    fs.readFileSync(DAPPWORKS_ABI_PATH, "utf8")
  ).abi;

  if (!ethers.utils.isAddress(dappWorksAddress)) {
    throw new Error(
      `Invalid DappWorks address. Used ${
        envAddress ? "env DAPPWORKS_ADDRESS" : "contractAddress.json"
      }`
    );
  }

  const dappWorksRead = new ethers.Contract(
    dappWorksAddress,
    dappWorksAbi,
    provider
  );
  const dappWorksWithDeployer = dappWorksRead.connect(deployer);

  // Fetch open jobs
  console.log("Fetching open jobs...");
  const jobs = await dappWorksRead.getJobs();
  if (!jobs || jobs.length === 0) {
    console.log("No open jobs found. Exiting.");
    return;
  }
  const jobIds = jobs.map((j) =>
    j.id.toNumber ? j.id.toNumber() : Number(j.id)
  );
  console.log(`Found ${jobIds.length} open jobs: [${jobIds.join(", ")}]`);

  // Load or generate wallets
  let wallets = [];
  if (fs.existsSync(WALLETS_STORE)) {
    console.log("Reusing wallets from generated-wallets.json");
    const saved = JSON.parse(fs.readFileSync(WALLETS_STORE, "utf8"));
    wallets = saved
      .slice(0, NUM_WALLETS)
      .map((w) => new ethers.Wallet(w.privateKey, provider));
  } else {
    console.log(`Generating ${NUM_WALLETS} wallets...`);
    for (let i = 0; i < NUM_WALLETS; i++) {
      const w = ethers.Wallet.createRandom();
      wallets.push(w.connect(provider));
    }
    fs.writeFileSync(
      WALLETS_STORE,
      JSON.stringify(
        wallets.map((w) => ({ address: w.address, privateKey: w.privateKey })),
        null,
        2
      )
    );
    console.log(`Saved ${NUM_WALLETS} wallets to ${WALLETS_STORE}`);
  }

  // Fund wallets with native gas
  console.log(
    `Funding ${wallets.length} wallets with ${FUND_PER_WALLET} native each...`
  );
  const valuePerWallet = ethers.utils.parseEther(FUND_PER_WALLET);

  // Helper to compute bumped fees for EIP-1559 or legacy networks
  async function getFeeOverrides(multiplier = 1.2) {
    const fd = await provider.getFeeData();
    const overrides = {};
    if (fd.maxFeePerGas && fd.maxPriorityFeePerGas) {
      overrides.maxFeePerGas = fd.maxFeePerGas
        .mul(Math.floor(multiplier * 100))
        .div(100);
      overrides.maxPriorityFeePerGas = fd.maxPriorityFeePerGas
        .mul(Math.floor(multiplier * 100))
        .div(100);
    } else if (fd.gasPrice) {
      overrides.gasPrice = fd.gasPrice
        .mul(Math.floor(multiplier * 100))
        .div(100);
    }
    return overrides;
  }

  // Send funding sequentially per chunk to avoid nonce collisions
  async function fundChunkSequential(chunk) {
    for (const w of chunk) {
      let attempts = 0;
      const maxAttempts = 3;
      while (attempts < maxAttempts) {
        attempts++;
        try {
          const fee = await getFeeOverrides(1 + attempts * 0.1);
          const tx = await deployer.sendTransaction({
            to: w.address,
            value: valuePerWallet,
            ...fee,
          });
          await tx.wait();
          console.log(`Funded ${w.address}`);
          break;
        } catch (e) {
          const msg = (e && e.message) || String(e);
          const isUnderpriced = /underpriced|replacement/i.test(msg);
          console.warn(
            `Funding failed for ${w.address}: ${msg}${
              attempts < maxAttempts && isUnderpriced
                ? " -> retrying with higher fee"
                : ""
            }`
          );
          if (!isUnderpriced || attempts >= maxAttempts) break;
          await sleep(300);
        }
      }
    }
  }

  for (let i = 0; i < wallets.length; i += MAX_PARALLEL_FUND_TX) {
    const chunk = wallets.slice(i, i + MAX_PARALLEL_FUND_TX);
    await fundChunkSequential(chunk);
    // small delay to avoid rate-limits
    await sleep(300);
  }

  // Verify balances and keep only wallets with enough gas to bid
  const fundedWallets = [];
  let insufficient = 0;
  for (const w of wallets) {
    const bal = await provider.getBalance(w.address);
    if (bal.gte(MIN_GAS_FOR_BID)) {
      fundedWallets.push(w);
    } else {
      insufficient++;
    }
  }
  if (insufficient > 0)
    console.warn(
      `${insufficient} wallets may be underfunded and will be skipped.`
    );

  // Prepare bid amount in token decimals (USDT default 18)
  const bidAmount = ethers.utils.parseUnits(BID_AMOUNT, 18);

  // Function to have a single wallet bid on all jobs sequentially
  async function bidAllForWallet(wallet) {
    const address = wallet.address;
    const contract = dappWorksRead.connect(wallet);
    for (const jobId of jobIds) {
      try {
        // Check if already bid to avoid revert (cheap view on public mapping)
        const alreadyBid = await dappWorksRead.hasPlacedBid(jobId, address);
        if (alreadyBid) {
          console.log(`[skip] ${address} already bid on job ${jobId}`);
          continue;
        }

        const tx = await contract.bidForJob(jobId, bidAmount, {
          gasLimit: 500_000,
        });
        await tx.wait();
        console.log(`[ok] ${address} bid  ${BID_AMOUNT} on job ${jobId}`);
      } catch (e) {
        console.warn(`[fail] ${address} job ${jobId}: ${e.message}`);
      }
    }
  }

  // Run bids with limited parallelism across wallets
  async function runWithLimit(items, limit, fn) {
    const queue = [...items];
    const workers = new Array(Math.min(limit, items.length))
      .fill(null)
      .map(async () => {
        while (queue.length) {
          const item = queue.shift();
          await fn(item);
        }
      });
    await Promise.all(workers);
  }

  console.log(
    `Placing bids: ${fundedWallets.length} wallets x ${jobIds.length} jobs, amount ${BID_AMOUNT} USDT`
  );
  await runWithLimit(fundedWallets, MAX_PARALLEL_WALLET_BIDS, bidAllForWallet);

  console.log("Done.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
