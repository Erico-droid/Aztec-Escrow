import { AztecAddress, createPXEClient, AccountWalletWithSecretKey, waitForPXE } from "@aztec/aztec.js";
import { getDeployedTestAccountsWallets } from '@aztec/accounts/testing';

// Generated artifacts
import { EscrowContract } from "../../../artifacts/escrow/Escrow.js";
import { PrivateTokenContract } from "../../../artifacts/token/PrivateToken.js";

const PXE_URL = "http://localhost:8080";

export interface DeployedAddresses {
  escrow: string;
  token: string;
}

export async function deployContracts(): Promise<DeployedAddresses> {
  console.log("🚀 Checking localStorage for deployed contracts…");

  const stored = localStorage.getItem("deployed_contracts");
  if (stored) {
    console.log("✅ Found deployed contracts in storage");
    return JSON.parse(stored);
  }

  console.log("📦 No contracts found. Deploying…");

  const pxe = createPXEClient(PXE_URL);
  await waitForPXE(pxe);
  const wallets = await getDeployedTestAccountsWallets(pxe);
  

  if (wallets.length === 0) {
    throw new Error("❌ No Aztec accounts registered. Run aztec-sandbox first.");
  }

  const wallet: AccountWalletWithSecretKey = wallets[0];
  localStorage.setItem("activeWallet", wallet.getAddress().toString());

  // Fund The Wallet[0] Some Money

  // -------- DEPLOY TOKEN ----------
  const token = await PrivateTokenContract
    .deploy(wallet)
    .send({from: wallet.getAddress() as AztecAddress})
    .wait();
  
  const tokenAddress = token.contract.address; // Stablecoin token address
  

  // -------- DEPLOY ESCROW ----------
  const escrow = await EscrowContract
    .deploy(wallet, tokenAddress)
    .send({from: wallet.getAddress() as AztecAddress})
    .wait();

  const deployed: DeployedAddresses = {
    escrow: escrow.contract.address.toString(),
    token: token.contract.address.toString(),
  };

  localStorage.setItem("paymentCounter", "0");
  localStorage.setItem("deployed_contracts", JSON.stringify(deployed));

  return deployed;
}
