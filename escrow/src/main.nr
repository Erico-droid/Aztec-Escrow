use aztec::macros::aztec;

#[aztec]
contract Escrow {
    use aztec::
        {macros::functions::{internal, initializer, private, public},
        macros::storage::storage,
        protocol_types::{
            storage, address::{AztecAddress},
            traits::{Serialize, Deserialize, Packable, ToField},
            abis::function_selector::FunctionSelector,
            constants::{GENERATOR_INDEX__NOTE_NULLIFIER, GENERATOR_INDEX__NOTE_HASH},
            hash::poseidon2_hash_with_separator,

        },
        state_vars::{delayed_public_mutable::DelayedPublicMutable, Map, PublicMutable, PrivateSet},
        context::{self, private_context::PrivateContext},
        macros::notes::note,
        note::{note_interface::{NoteHash, NoteType, NoteProperties}, note_getter_options::{NoteGetterOptions, PropertySelector}},
        keys::getters::get_nsk_app,
        messages::logs::note::encode_and_encrypt_note,
        utils::comparison::Comparator,
        oracle::random::random
    };
    use privatetoken::PrivateToken;

    
    #[storage]
    struct Storage<Context> {
        // Global counter for payment IDs
        payment_counter: DelayedPublicMutable<Field, 0, Context>,

        // Mapping: payment_id => status
        // 0 = open, 1 = matched, 2 = fiat sent, 3 = completed, 4 = cancelled
        payment_status: Map<Field, PublicMutable<Field, Context>, Context>,

        // Stablecoin token address (portal contract)
        stablecoin_token: DelayedPublicMutable<AztecAddress, 0, Context>,

        // Mapping: payment_id => PaymentRequestNote
        requests: Map<Field, PrivateSet<PaymentRequestNote, Context>, Context>,
    }
 
    #[derive(Serialize, Deserialize, Packable, Eq)]
    #[note]
    pub struct PaymentRequestNote {
        payment_id: Field, 
        owner: AztecAddress,
        fulfiller: AztecAddress, 
        amount: Field,
        owner_deposit: Field,
        fulfiller_deposit: Field,
        recipient_identifier: Field,
        created_at: u64,
        matched_at: u64,
        note_secret: Field,
        is_fulfilled_owner: bool,
        is_fulfilled_fulfiller: bool,
    }

    // Constants
    global LOCK_PERIOD: Field = 86400; // 24 hours in seconds
    global STATUS_OPEN: Field = 0;
    global STATUS_ACCEPTED: Field = 1;
    global STATUS_COMPLETED: Field = 2;
    global STATUS_CANCELLED: Field = 3;

    #[public]
    #[initializer]
    fn constructor(token_addr: AztecAddress) {
        let mut _ = storage.payment_counter.schedule_and_return_value_change(0);
        let _ = storage.stablecoin_token.schedule_and_return_value_change(token_addr);
    }

    #[public]
    fn create_payment_request_pub(amount: Field, owner_deposit: Field, recipient_identifier: Field) {
        let now = context.timestamp() + 84600;
        
        let current = storage.payment_counter.get_current_value();
        let next_id = current + 1;

        let _ = Escrow::at(context.this_address())
            .create_payment_request(amount, owner_deposit, recipient_identifier, now, next_id);

        let _ = storage.payment_counter.schedule_and_return_value_change(next_id);
    }

    #[private]
    fn create_payment_request(
        amount: Field,
        owner_deposit: Field,
        recipient_identifier: Field,
        timestamp: u64,
        payment_id: Field,
    ) -> Field {
        let owner = context.msg_sender();
        // Safety: Randomeness
        let randomness = unsafe { random() };

        let payment_request = PaymentRequestNote {
            payment_id,
            owner,
            fulfiller: AztecAddress::zero(),
            amount,
            owner_deposit,
            fulfiller_deposit: 0,
            recipient_identifier,
            created_at: timestamp,
            matched_at: 0,
            note_secret: randomness,
            is_fulfilled_owner: false,
            is_fulfilled_fulfiller: false,
        };

        storage.requests.at(payment_id)
            .insert(payment_request)
            .emit(encode_and_encrypt_note(&mut context, owner));

        assert(storage.requests.at(payment_id).get_notes(NoteGetterOptions::new()).len() > 0, "Note was never inserted or created");
        payment_id
    }


    #[public]
    #[internal]
    fn update_payment_status(
        payment_id: Field,
        new_status: Field
    ) {
        storage.payment_status.at(payment_id).write(new_status);
    }


    #[private]
    fn fulfill_payment_request(payment_id: Field, timestamp: u64) {
        let caller = context.msg_sender();
        
        let mut payment_request_set = storage.requests.at(payment_id);
        
        let options = NoteGetterOptions::new();
            // .select(PaymentRequestNote::properties().payment_id, Comparator.EQ, 1)
            // .set_limit(1);
        
        let notes = payment_request_set.get_notes(options);
        // assert(notes.len() == 1, "Payment request note not found");

        assert(notes.len() > 0, f"No notes found for payment_id 1");
        let retrieved_note = notes.get(0);
        let old_note = retrieved_note.note;
        
        assert(old_note.fulfiller == AztecAddress::zero(), "Already fulfilled");
        assert(old_note.owner != context.msg_sender(), "Owner cannot fulfill the request.");
        
        // Safety: Random value is used for note privacy and does not require constraints
        let mut randomness = unsafe { random() };
        let new_note = PaymentRequestNote {
            payment_id: old_note.payment_id,
            owner: old_note.owner,
            fulfiller: caller,                
            amount: old_note.amount,

            owner_deposit: old_note.owner_deposit,
            fulfiller_deposit: old_note.fulfiller_deposit,

            recipient_identifier: old_note.recipient_identifier,

            created_at: old_note.created_at,
            matched_at: timestamp,  

            note_secret: randomness,
            is_fulfilled_owner: old_note.is_fulfilled_owner,
            is_fulfilled_fulfiller: old_note.is_fulfilled_fulfiller,
        };

        storage.requests.at(payment_id).remove(retrieved_note);
        let mut _ = old_note.compute_nullifier(&mut context, old_note.note_secret);


        let note_insertion = storage.requests
            .at(payment_id)
            .insert(new_note);
        
        note_insertion.emit(encode_and_encrypt_note(&mut context, caller));
        note_insertion.emit(encode_and_encrypt_note(&mut context, new_note.owner));
        
        
        context.call_public_function(
            context.this_address(),
            FunctionSelector::from_signature("update_payment_status([Field])"),
            [STATUS_ACCEPTED]
        );
    }


#[public]
fn _public_record_fiat_sent(
    payment_id: Field
) {
    let matched_at = context.timestamp() as u64; 
    let _ = Escrow::at(context.this_address())
        ._record_fiat_sent(payment_id, matched_at);
}


#[private]
fn _record_fiat_sent(payment_id: Field, matched_at: u64) {
    let caller = context.msg_sender();

    let mut request_set = storage.requests.at(payment_id);

    let options = NoteGetterOptions::new()
        .select(PaymentRequestNote::properties().payment_id, Comparator.EQ, payment_id)
        .select(PaymentRequestNote::properties().fulfiller, Comparator.EQ, caller)
        .set_limit(1);

    let notes = request_set.get_notes(options);
    assert(notes.len() > 0, "Request note not found");

    let retrieved_note = notes.get(0);
    let note = retrieved_note.note;

    assert(note.fulfiller == caller, "Only fulfiller may record payment sent");
    assert(note.matched_at == 0, "Already recorded fiat sent");

    // Remove old note and compute its nullifier based on its secret
    request_set.remove(retrieved_note);
    let _ = note.compute_nullifier(&mut context, note.note_secret);

    // Safety: Create new note with updated matched_at and fulfilled flag
    let new_note_secret = unsafe { random() };
    let new_note = PaymentRequestNote {
        payment_id: note.payment_id,
        owner: note.owner,
        fulfiller: note.fulfiller,
        amount: note.amount,
        owner_deposit: note.owner_deposit,
        fulfiller_deposit: note.fulfiller_deposit,
        recipient_identifier: note.recipient_identifier,
        created_at: note.created_at,
        matched_at,
        note_secret: new_note_secret,
        is_fulfilled_fulfiller: true,
        is_fulfilled_owner: note.is_fulfilled_owner,
    };

    // Insert new note and emit with correct new secret
    let note_insertion = storage.requests
        .at(payment_id)
        .insert(new_note);

        // Caller
        note_insertion.emit(encode_and_encrypt_note(&mut context, caller));

        // Owner Of the note
        note_insertion.emit(encode_and_encrypt_note(&mut context, note.owner));
}


#[public]
    fn _public_confirm_fiat_received(
        payment_id: Field
    ) {
        let current_status = storage.payment_status.at(payment_id).read();
        assert(current_status != STATUS_COMPLETED, "already completed");
        let _ = Escrow::at(context.this_address())
            ._confirm_fiat_received(payment_id);
            
        
    }

#[private]
fn _confirm_fiat_received(payment_id: Field) {
    let caller = context.msg_sender();

    let mut request_set = storage.requests.at(payment_id);

    let opts = NoteGetterOptions::new()
        .select(PaymentRequestNote::properties().payment_id, Comparator.EQ, payment_id)
        .select(PaymentRequestNote::properties().is_fulfilled_fulfiller, Comparator.EQ, 1)
        .select(PaymentRequestNote::properties().is_fulfilled_owner, Comparator.EQ, 0)
        .set_limit(1);

    let notes = request_set.get_notes(opts);
    assert(notes.len() > 0, "Payment request not found or fulfiller has not confirmed.");

    let retrieved_note = notes.get(0);
    let note = retrieved_note.note;

    assert(note.owner == caller, "Only owner may confirm receipt.");

    request_set.remove(retrieved_note);
    let _ = note.compute_nullifier(&mut context, note.note_secret);

    // Safety: Randomness
    let new_secret = unsafe { random() };
    let completed_note = PaymentRequestNote {
        payment_id: note.payment_id,
        owner: note.owner,
        fulfiller: note.fulfiller,
        amount: note.amount,
        owner_deposit: note.owner_deposit,
        fulfiller_deposit: note.fulfiller_deposit,
        recipient_identifier: note.recipient_identifier,
        created_at: note.created_at,
        matched_at: note.matched_at,
        note_secret: new_secret,
        is_fulfilled_fulfiller: true,
        is_fulfilled_owner: true,
    };

    let emitted_notes = storage.requests
        .at(payment_id)
        .insert(completed_note);
    
    emitted_notes.emit(encode_and_encrypt_note(&mut context, caller));
    emitted_notes.emit(encode_and_encrypt_note(&mut context, completed_note.fulfiller));
    
}

#[public]
fn _public_cancel_payment(payment_id: Field) {
    let _ = Escrow::at(context.this_address())
        ._cancel_payment(payment_id, context.timestamp());
}

#[private]
#[internal]
fn _refund_owner_full(note: PaymentRequestNote) {
    let total = note.amount + note.owner_deposit;
    let token_addr = storage.stablecoin_token.get_current_value();
    let owner = note.owner;
    let _ = PrivateToken::at(token_addr).transfer(owner, total as u64);
}

#[private]
#[internal]
fn _refund_both_unfulfilled(note: PaymentRequestNote) {
    
    let total = note.amount + note.owner_deposit;
    let token_addr = storage.stablecoin_token.get_current_value();
    let owner = note.owner;
    let fulfiller = note.fulfiller;

    // Return owner's amount + deposit
    let _ = PrivateToken::at(token_addr).transfer(owner, total as u64);

    // Return fulfiller's deposit
    let _ = PrivateToken::at(token_addr).transfer(fulfiller, note.fulfiller_deposit as u64);
}


#[private]
#[internal]
fn _reward_fulfiller_forfeit_owner(note: PaymentRequestNote) {
    let reward = note.fulfiller_deposit + note.owner_deposit;
    let token_addr = storage.stablecoin_token.get_current_value();
    let fulfiller = note.fulfiller;
    let _ = PrivateToken::at(token_addr).transfer(fulfiller, reward as u64);
}


#[private]
#[internal]
fn _reward_owner_forfeit_fulfiller(note: PaymentRequestNote) {
    let reward = note.fulfiller_deposit + note.owner_deposit;
    let token_addr = storage.stablecoin_token.get_current_value();
    let owner = note.owner;
    let _ = PrivateToken::at(token_addr).transfer(owner, reward as u64);
}


#[private]
#[internal]
fn _cancel_payment(payment_id: Field, current_time: u64) {
    // Load the note using private note getter
    let mut set = storage.requests.at(payment_id);

    let mut opts = NoteGetterOptions::new()
        .select(
            PaymentRequestNote::properties().payment_id,
            Comparator.EQ,
            payment_id
        )
        .set_limit(1);

    let notes = set.get_notes(opts);

    assert(notes.len() > 0, "PaymentRequestNote not found");
    
    let entry = notes.get(0);
    let note: PaymentRequestNote = entry.note;

    let caller = context.msg_sender();

    // Check if 24 hours have passed since match
    assert(current_time - note.matched_at >= LOCK_PERIOD as u64, "Lock period not yet passed");

    // 2. Access control: must be owner or fulfiller
    assert(caller == note.owner, "Not authorized to cancel");

    // 3. If fully fulfilled by both: cannot cancel
    if note.is_fulfilled_owner & note.is_fulfilled_fulfiller {
        assert(false, "Payment already fulfilled and cannot be canceled");
    }

    // 4. Determine logic based on state
    if note.fulfiller == AztecAddress::zero() {
        // Case: No fulfiller - owner can cancel anytime
        let _ = Escrow::at(context.this_address())._refund_owner_full(note);
    } else if !note.is_fulfilled_fulfiller & !note.is_fulfilled_owner {
        // Case: match accepted but no actions taken
        let _ = Escrow::at(context.this_address())._refund_both_unfulfilled(note);
    } else if note.is_fulfilled_fulfiller & !note.is_fulfilled_owner {
        // Case: fulfiller fulfilled but owner did not confirm
        // owner forfeits deposit
        let _ = Escrow::at(context.this_address())._reward_fulfiller_forfeit_owner(note);
    } else if !note.is_fulfilled_fulfiller & note.is_fulfilled_owner {
        // owner confirmed but fulfiller never fulfilled!! should not happen
        // but good to define:
        let _ = Escrow::at(context.this_address())._refund_both_unfulfilled(note);
    }

    // 5. Remove the note after processing
    storage.requests.at(payment_id).remove(entry);

    // ?? Update payment status to cancelled
    context.call_public_function(
        context.this_address(),
        FunctionSelector::from_signature("update_payment_status([Field])"),
        [STATUS_CANCELLED]
    );
}

}