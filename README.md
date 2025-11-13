# Aztec-Escrow
# Aztec Payment Escrow Project

A private escrow and payment system built on the Aztec 2.0 protocol using Noir smart contracts and a TypeScript/React frontend. This project enables private creation, fulfillment, and settlement of payment requests, ensuring confidential transactions on-chain.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Specifications](#specifications)
  - [Smart Contracts](#smart-contracts)
  - [Frontend](#frontend)
- [Setup](#setup)
- [Usage](#usage)
- [File Structure](#file-structure)
- [Future Improvements](#future-improvements)

---

## Project Overview

This project allows users to:

1. **Create Payment Requests:** A payment request includes amount, owner deposit, and recipient identifier.
2. **Fulfill Payments:** Fulfiller deposits their funds and marks the payment as fulfilled.
3. **Confirm Fiat Received:** Owners confirm that fiat has been received, completing the transaction.
4. **Cancel Payments:** Owners can cancel unfulfilled or partially fulfilled payments with proper refund logic.

All payment data is managed privately using Noir’s `PrivateSet` storage and note mechanisms.

---

## Specifications

### Smart Contracts

The project contains the following contracts written in **Noir**:

#### `Escrow.nr`

- **Storage:**
  - `payment_counter`: Counter for unique payment IDs.
  - `payment_status`: Public mapping from `payment_id` → status (0 = open, 1 = accepted, 2 = completed, 3 = cancelled).
  - `stablecoin_token`: Address of the stablecoin contract used for escrow transfers.
  - `requests`: PrivateSet storing `PaymentRequestNote` for each `payment_id`.

- **Notes:**
  - `PaymentRequestNote` stores confidential payment details such as owner, fulfiller, amount, deposits, and timestamps.
  - Nullifiers are computed for privacy and to prevent double-spending.

- **Public Functions:**
  - `create_payment_request_pub(amount, owner_deposit, recipient_identifier)` – Creates a new payment request with timestamp.
  - `fulfill_payment_request_pub(payment_id)` – Fulfiller accepts the request and deposits funds.
  - `_public_record_fiat_sent(payment_id)` – Fulfiller records fiat sent (logged privately).
  - `_public_cancel_payment(payment_id)` – Owner can cancel a payment if conditions are met.

- **Private/Internal Functions:**
  - `create_payment_request(...)` – Internal logic for creating notes.
  - `fulfill_payment_request(...)` – Internal logic for fulfilling payments.
  - `_record_fiat_sent(...)` – Marks a payment as fiat sent.
  - `_confirm_fiat_received(payment_id)` – Marks a payment as completed after confirmation.
  - `_refund_owner_full`, `_refund_both_unfulfilled`, `_reward_fulfiller_forfeit_owner` – Refund/reward logic for cancellations.

**Key Features:**

- Private handling of payment notes and nullifiers.
- Full lifecycle management: open → accepted → completed or cancelled.
- Secure deposits and transfers using `PrivateToken` contract.

---

### Frontend

The frontend is built with **TypeScript** and **React**, interfacing with the Aztec contracts.

- **Dependencies:**
  - `@aztec/aztec.js` – Core Aztec SDK
  - `react`, `typescript`
  - `localStorage` – For tracking open payments on the frontend
  - Wallet integration with test accounts

- **Command Handlers:**
  - `create-payment <amount> <deposit> <recipient>` – Creates a new payment request.
  - `fulfill-payment <paymentId>` – Fulfiller deposits funds and accepts a payment.
  - `record-fiat-sent <paymentId>` – Fulfiller logs that fiat has been sent.
  - `confirm-payment <paymentId>` – Owner confirms fiat received, completing the payment.
  - `cancel-payment <paymentId>` – Owner cancels an unfulfilled or partially fulfilled payment.
  - `list-payments` – Lists all active payments stored in `localStorage`.

- **Wallet Integration:**
  - Supports multiple test wallets (0-2)
  - Default wallet is picked if none specified.

- **Timestamps:**
  - Generated in frontend using `Date.now()` and converted to seconds.
  - 60-second buffers added where necessary for `include_by_timestamp` logic.

---

## Setup

Clone the repo:

```bash
git clone https://github.com/yourusername/aztec-escrow.git
cd aztec-escrow

npm install

chmod +x ./build.sh

# Create payment
create-payment 2000 50 "recipient1"

# Fulfill payment
fulfill-payment 1

# Record fiat sent
record-fiat-sent 1

# Confirm payment
confirm-payment 1

# Cancel payment
cancel-payment 2

# List open payments
list-payments

