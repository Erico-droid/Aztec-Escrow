import { createPXEClient, waitForPXE, AccountWalletWithSecretKey } from "@aztec/aztec.js";
import { EscrowContract } from "../../../artifacts/escrow/Escrow.js";
import { PrivateTokenContract } from "../../../artifacts/token/PrivateToken.js";
import { getDeployedTestAccountsWallets } from '@aztec/accounts/testing';

const PXE_URL = "http://localhost:8080";

// Module-level cache
let pxe: any | null = null;
let wallet: AccountWalletWithSecretKey | null = null;


// Load stored addresses
export function loadAddresses() {
  const data = localStorage.getItem("deployed_contracts");
  if (!data) throw new Error("Contracts not deployed yet");
  return JSON.parse(data);
}


export async function getPXE(): Promise<any> {
  if (!pxe) {
    pxe = createPXEClient(PXE_URL);
    await waitForPXE(pxe); // optional: wait until PXE is ready
  }
  return pxe;
}

// Simplified helper to get the active wallet index
function getActiveWalletNo(address: string, wallets: AccountWalletWithSecretKey[]): number | undefined {
  return wallets.findIndex(wallet => wallet.getAddress().toString() === address);
}

// Simplified main function
export async function getWallet(accountNo?: number): Promise<AccountWalletWithSecretKey> {
  const pxeClient = await getPXE();
  const wallets = await getDeployedTestAccountsWallets(pxeClient);

  // Determine the account number
  const index = accountNo ?? getActiveWalletNo(localStorage.activeWallet, wallets);
  console.log(index);
  
  if (index === undefined || index < 0 || index >= wallets.length) {
    throw new Error(`Invalid account number ${index}. Must be between 0 and ${wallets.length - 1}.`);
  }

  return wallets[index];
}

// Public getters
export async function getEscrow() {
  const { escrow } = loadAddresses();
  const wallet = await getWallet();
  return await EscrowContract.at(escrow, wallet);
}

export async function getToken() {
  const { token } = loadAddresses();
  const wallet = await getWallet();
  return await PrivateTokenContract.at(token, wallet);
}
