use aztec::macros::aztec;

#[aztec]
pub contract PrivateToken {
    use aztec::macros::{
        functions::{initializer, private, public, utility, internal},
        storage::storage,
    };
    use aztec::state_vars::{PublicMutable, Map};
    use aztec::protocol_types::address::AztecAddress;

    use easy_private_state::EasyPrivateUint;

    #[storage]
    struct Storage<Context> {
        owner: PublicMutable<AztecAddress, Context>,
        private_balances: Map<AztecAddress, EasyPrivateUint<Context>, Context>
    }

    #[initializer]
    #[public]
    fn setup() {
        // The deployer becomes the owner
        storage.owner.write(context.msg_sender());
    }

    // ===============

    #[private]
    fn mint_private(to: AztecAddress, amount: u64) {
        // Enqueue public validation
        PrivateToken::at(context.this_address())._assert_is_owner(context.msg_sender()).enqueue(&mut context);

        storage.private_balances.at(to).add(amount, to);
    }

    #[private]
    fn transfer(to: AztecAddress, amount: u64) {
        let sender = context.msg_sender();

        storage.private_balances.at(sender).sub(amount, sender);

        storage.private_balances.at(to).add(amount, to);
    }

    #[utility]
    unconstrained fn view_private_balance(owner: AztecAddress) -> Field {
        storage.private_balances.at(owner).get_value()
    }

    #[public]
    #[internal]
    fn _assert_is_owner(maybe_owner: AztecAddress) {
        assert_eq(maybe_owner, storage.owner.read());
    }
}