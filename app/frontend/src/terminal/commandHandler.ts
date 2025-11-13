import { AccountWalletWithSecretKey, BatchCall, Fr, TxReceipt, type AztecAddress, type FieldLike, type PXE } from "@aztec/aztec.js";
import { getEscrow, getPXE, getToken, getWallet, loadAddresses } from "../contracts/getters.js";
import type { PrivateTokenContract } from "../../../artifacts/token/PrivateToken.js";
import { EscrowContract } from "../../../artifacts/escrow/Escrow.js";
// import { AztecAddress, createPXEClient, AccountWalletWithSecretKey, waitForPXE } from "@aztec/aztec.js";


export async function handleCommand(input: string): Promise<string[]> {
  const [cmd, ...args] = input.trim().split(" ");

  const help = (): string[] => {
    return [
      "Available commands:",
      "  help                 Show this help message",
      "  balance              Show your token balance",
      "  create-payment <amount> <deposit> <recipientIdentifier>  Create a payment request",
      "  accept <id>          Accept a payment request",
      "  confirm <id>         Confirm payment completion",
      "  mint-money <amount> [walletIndex] Mint money to the active account or add toAcc[0:2]",
      "change-account <newAccount> Change to another account (from 0 - 2)",
      "show-payments          List all open payments",
      "record-fiat-sent <paymentId>",
    ];
  };

  const balance = async (args: string[]): Promise<string[]> => {
        try {
            const token: PrivateTokenContract = await getToken();

            const walletAddress: AztecAddress = (await getWallet()).getAddress();

            if (!walletAddress) {
            return ["❌ No active wallet found. Please ensure contracts are deployed."];
            }
            
            const balance = await token
                .methods
                .view_private_balance(walletAddress)
                .simulate({ from: walletAddress});

            return [`Your token balance is: ${balance.toString()}`];
        } catch (err: any) {
            console.error(err);
            return [`❌ Error fetching balance: ${err.message}`];
        }
    };


    const changeActiveAccount = async (args: string[]): Promise<string[]> => {
        if (args.length < 1) {
            return ["Usage: change-account <newAccountNo> [0:2]"];
        }
        const [newAccountStr] = args;

        if (parseInt(newAccountStr) > 2 || parseInt(newAccountStr) < 0) {
            return ["Usage: You must use one of your 3 test wallet accounts"];
        }

        const accNo: number = parseInt(newAccountStr);
        const walletAddress: AztecAddress = (await getWallet(accNo)).getAddress();


        localStorage.setItem('activeWallet', walletAddress.toString())
        return [`Active account set to: ${newAccountStr}`];
    }


    const createPayment = async (args: string[]): Promise<string[]> => {
        if (args.length < 3) {
            return ["Usage: create-payment <amount> <deposit> <recipientIdentifier>"];
        }

        const [amountStr, depositStr, recipientIdentifier] = args;
        const amount = BigInt(amountStr);
        const deposit = BigInt(depositStr);
        const identifier: FieldLike = new Fr(Buffer.from(recipientIdentifier));
        const escrow: EscrowContract = await getEscrow();
        const token: PrivateTokenContract = await getToken();
        const wallet: AccountWalletWithSecretKey = await getWallet();
        const fromAddress: AztecAddress = (await getWallet()).getAddress();
        const escrowAddress: AztecAddress = loadAddresses().escrow;

        // Actual Money Transfer Action
        const transfer_tx = await token.methods
            .transfer(
                escrowAddress,
                amount + deposit
            );
        
        const now = Math.floor(Date.now() / 1000);
        const timestampPlus60 = now + 60;
        

        const paymentId = localStorage.getItem("paymentCounter")
        ? parseInt(localStorage.getItem("paymentCounter")!, 10) + 1
        : 1;


        // Payment Request Transaction
        const request_tx = await escrow.methods
            .create_payment_request(
                amount,
                deposit,
                identifier,
                timestampPlus60,
                paymentId
            );
        
        const batchCall = new BatchCall(
            wallet, 
            [transfer_tx, request_tx]
        );


        const tx = await batchCall
            .send({from: fromAddress})
            .wait();
        
        const existing = localStorage.getItem("openPayments");
        let payments: any[] = [];

        if (existing) {
            try {
                payments = JSON.parse(existing);
            } catch {
                payments = [];
            }
        }

        const alreadyExists = payments.some(p => p.paymentId === paymentId);
        if (!alreadyExists) {
            payments.push({
                paymentId,
                amount: amountStr,
                deposit: depositStr,
                recipientIdentifier,
                createdAt: Date.now(),
                status: "open"
            });
        };

        localStorage.setItem("openPayments", JSON.stringify(payments));
        let counter = parseInt(localStorage.getItem("paymentCounter") || "0", 10);
        counter += 1;
        localStorage.setItem("paymentCounter", counter.toString());


        // const pxe = await getPXE();
        // const notes = await pxe.getNotes({
        //     contractAddress: escrow,
        // });

        // console.log("Notes found:", notes);
        return [
            `Payment request ${paymentId} created.`,
            `Amount: ${amountStr}`,
            `Deposit: ${depositStr}`,
            `Recipient: ${recipientIdentifier}`
        ];
    };
    

  const fulfillPayment = async (args: string[]): Promise<string[]> => {
    if (args.length < 1) {
      return ["Usage: accept <id>"];
    }
    const [paymentId] = args;
    
    const escrow: EscrowContract = await getEscrow();
    const token: PrivateTokenContract = await getToken();
    const fromAddress: AztecAddress = (await getWallet()).getAddress();
    const escrowAddress: AztecAddress = loadAddresses().escrow;
    const wallet: AccountWalletWithSecretKey = await getWallet();
    
    // Parse openPayments array from localStorage
    const openPaymentsRaw = localStorage.getItem("openPayments");
    if (!openPaymentsRaw) {
        throw new Error("No open payments stored in localStorage");
    }

    let openPayments: any[] = [];

    try {
        openPayments = JSON.parse(openPaymentsRaw);
    } catch (err) {
        throw new Error("openPayments localStorage value is not valid JSON");
    }

    const payment = openPayments.find(p => parseInt(p.paymentId) === parseInt(paymentId));

    if (!payment) {
        throw new Error(`Payment ${paymentId} not found in localStorage`);
    }

    const deposit = BigInt(payment.deposit);

    if (deposit === undefined) {
        throw new Error(`Deposit not found for payment ${paymentId}`);
    }

    const paymentIdField: FieldLike = new Fr(Buffer.from(paymentId));
    const status: FieldLike = new Fr(Buffer.from("0"));
    const now = Math.floor(Date.now() / 1000);
    const timestampPlus60 = now + 60;

    const transfer_tx = await token.methods
            .transfer(
                escrowAddress,
                deposit
            );
    
    const fulfillment_tx = await escrow
            .methods
            .fulfill_payment_request(paymentIdField, timestampPlus60)
    
    const batchCall = new BatchCall(wallet, [transfer_tx, fulfillment_tx])
    const tx = await batchCall
            .send({from: fromAddress})
            .wait();

    return [`Payment request ${paymentId} accepted.`];
  };

  const confirmPayment = async (args: string[]): Promise<string[]> => {
        if (args.length < 1) {
            return ["Usage: confirm <paymentId>"];
        }

    try {

            const [paymentIdStr] = args;
            if (!paymentIdStr) return ["❌ Payment ID is required."];

            // Convert paymentId to Aztec Field
            const paymentIdField: FieldLike = new Fr(Buffer.from(paymentIdStr));

            // Get the Escrow contract instance
            const escrow = await getEscrow();

            // Use the owner wallet (wallet 0 for example)
            const wallet = await getWallet(); // assumes wallet 0 is owner
            const walletAddress = wallet.getAddress();

            console.log(`Confirming payment ${paymentIdStr} from owner wallet ${walletAddress.toString()}`);

            // Send the transaction
            const tx = await (await escrow)
            .methods
            ._public_confirm_fiat_received(paymentIdField)
            .send({ from: walletAddress })
            .wait();

            const deployedContractsJSON = localStorage.getItem('deployed_contracts');

            if (!deployedContractsJSON) {
                throw new Error('No deployed contracts found in localStorage');
            }

            // Parse it to an object
            const deployedContracts = JSON.parse(deployedContractsJSON);

            // Now access the escrow address
            const escrowAddress = deployedContracts.escrow;
            
            const pxe: PXE = await getPXE();
            const notes = await pxe.getNotes({
                contractAddress: escrowAddress
            });
            console.log(notes)
            return [
            `✅ Payment request ${paymentIdStr} confirmed and completed.`,
            `Tx hash: ${tx.txHash.toString()}`
            ];
    } catch (err: any) {
            console.error(err);
            return [`❌ Error confirming payment: ${err.message}`];
    }
};

  const mintMoney = async (args: string[]): Promise<string[]> => {
    try {
        const [amountStr, toIndexStr] = args;

        if (!amountStr) return ["Usage: mint-money <amount> [walletIndex]"];

        const amount = BigInt(amountStr);
        if (amount <= 0n) return ["❌ Invalid amount — must be greater than zero."];

        let targetWalletAddress: string;

        if (toIndexStr !== undefined) {
        const index = parseInt(toIndexStr);
        if (isNaN(index) || index < 0 || index > 2) {
            return ["❌ Invalid wallet index. Use 0, 1, or 2."];
        }

        const targetWallet = await getWallet(index);
        targetWalletAddress = targetWallet.getAddress().toString();
        } else {
        const activeWallet = localStorage.getItem("activeWallet");
        if (!activeWallet) return ["❌ No active wallet found."];
        targetWalletAddress = activeWallet;
        }

        const minterWallet = await getWallet(0);
        const token = await getToken();

        console.log(`⏳ Minting ${amount} tokens to ${targetWalletAddress}...`);

        const tx = token.methods
        .mint_private(targetWalletAddress, amount)
        .send({ from: minterWallet.getAddress() });

        await tx.wait();

        return [
        `✅ Successfully minted ${amount.toString()} tokens.`,
        `Recipient: ${targetWalletAddress}`,
        ];
    } catch (err: any) {
        console.error(err);
        return [`❌ Mint error: ${err.message || err}`];
    }
    };


   const showPayments = async (): Promise<string[]> => {
  try {
    
    const paymentsRaw = localStorage.getItem("openPayments");

    if (!paymentsRaw) {
      return ["📭 No open payments found."];
    }

    let payments;
    try {
      payments = JSON.parse(paymentsRaw);
    } catch (e) {
      console.error("Failed to parse openPayments:", e);
      return ["❌ Could not read payment data (corrupted localStorage)."];
    }

    if (!Array.isArray(payments) || payments.length === 0) {
      return ["📭 No open payments found."];
    }

    const lines = payments.map((p, i) => {
      const createdAt = new Date(p.createdAt || 0).toLocaleString();
      return (
        `#${i + 1} 🧾 Payment ID: ${p.paymentId}\n` +
        `   💰 Amount: ${p.amount}\n` +
        `   💵 Deposit: ${p.deposit}\n` +
        `   👤 Recipient: ${p.recipientIdentifier}\n` +
        `   🕓 Created At: ${createdAt}\n` +
        `   📦 Status: ${p.status || "open"}`
      );
    });

    return ["📋 Active Payments:", ...lines];
  } catch (err: any) {
    console.error(err);
    return [`❌ Error fetching payments: ${err.message}`];
  }
};

const recordFiatSent = async (args: string[]): Promise<string[]> => {
  try {
    if (args.length < 1) {
      return ["Usage: record-fiat-sent <paymentId>"];
    }

    const [paymentIdStr] = args;
    const paymentId = BigInt(paymentIdStr);

    // Use active wallet or fallback to fulfiller (wallet 1)
    const wallet = await getWallet();
    const escrow = await getEscrow();

    console.log(`⏳ Recording fiat sent for payment ${paymentIdStr}...`);

    const tx = await escrow.methods
      ._public_record_fiat_sent(paymentId)
      .send({ from: wallet.getAddress() })
      .wait();

    // --- Update localStorage openPayments list
    const openPaymentsStr = localStorage.getItem("openPayments");
    if (openPaymentsStr) {
      try {
        const openPayments = JSON.parse(openPaymentsStr);
        const updatedPayments = openPayments.map((p: any) =>
          p.paymentId === Number(paymentId)
            ? { ...p, status: "fiat_sent" }
            : p
        );
        localStorage.setItem("openPayments", JSON.stringify(updatedPayments));
        console.log(`📦 Updated payment ${paymentId} status to 'fiat_sent'`);
      } catch (err) {
        console.error("❌ Failed to update openPayments:", err);
      }
    }

    return [`✅ Fiat sent recorded for payment ${paymentIdStr}.`];
  } catch (err: any) {
    console.error("❌ Error recording fiat sent:", err);
    return [`❌ Error recording fiat sent: ${err.message || err}`];
  }
};


  switch (cmd) {
    case "help":
      return help();

    case "balance":
      return balance(args);

    case "create-payment":
      return createPayment(args);

    case "accept":
      return fulfillPayment(args);

    case "confirm":
      return confirmPayment(args);
    
    case "mint-money":
      return mintMoney(args);
    
    case "change-account":
      return changeActiveAccount(args);

    case "show-payments":
      return showPayments();
    
    case "record-fiat-sent":
      return recordFiatSent(args);

    default:
      return [`Unknown command: ${cmd}`, `Type 'help' for options.`];
  }
  
}
