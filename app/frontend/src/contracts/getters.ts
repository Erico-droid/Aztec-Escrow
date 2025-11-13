import { createPXEClient, AccountWalletWithSecretKey, type PXE } from "@aztec/aztec.js";
import { EscrowContract } from "../../../artifacts/escrow/Escrow.js";
import { PrivateTokenContract } from "../../../artifacts/token/PrivateToken.js";
import { getDeployedTestAccountsWallets } from '@aztec/accounts/testing';

const PXE_URL = "http://localhost:8080";

// Load stored addresses
export function loadAddresses() {
  const data = localStorage.getItem("deployed_contracts");
  if (!data) throw new Error("Contracts not deployed yet");
  return JSON.parse(data);
}

// Use a global variable to store the single instance in memory
let cachedPxe: PXE | null = null; 

/**
 * Initializes and returns a singleton instance of the PXE client.
 * This ensures the client is created only once during the application's lifecycle.
 * @returns The PXE client instance.
 */

export async function getPXE(): Promise<PXE> {
  // 1. Check the in-memory cache first
  if (cachedPxe) {
    console.log('working with cached')
    return cachedPxe;
  }

  // 2. If not cached, create a new instance
  console.log(`Creating new PXE client for URL: ${PXE_URL}`);
  const pxe = createPXEClient(PXE_URL);
  
  // Optional: Wait for the PXE to be ready (ensure server is up)
  try {
      await waitForPXE(pxe); 
      console.log("PXE is ready.");
  } catch (error) {
      console.error("Failed to connect to PXE at startup:", error);
      // Depending on your app logic, you might re-throw or return the client anyway
  }

  // 3. Cache the new instance and return it
  cachedPxe = pxe;
  return pxe;
}

// NOTE: The `waitForPXE` function is often a utility you define or import
// Example placeholder implementation:
async function waitForPXE(pxe: PXE): Promise<void> {
    while (true) {
        try {
            await pxe.getNodeInfo();
            break; 
        } catch (error) {
            await new Promise(resolve => setTimeout(resolve, 1000));
        }
    }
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
