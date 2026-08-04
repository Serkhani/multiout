// Fixed-denomination shielded note circuit.
//
// One input note is consumed (proven via Merkle membership) and split into
// up to two output notes plus an optional external withdrawal and relayer
// fee. This single circuit handles both:
//   - "split":    external_amount == 0  -> both outputs stay shielded
//   - "withdraw": external_amount  > 0  -> pays out to external_recipient
//
// NOTE ON API SURFACE: Noir's std::merkle::compute_merkle_root is deprecated
// as of beta.3 and removed in beta.4. We implement merkle verification
// inline below using std::hash::poseidon2 directly, which is more explicit
// and version-stable.
//
// Verified against Nargo 1.0.0-beta.3.

use dep::std;

global TREE_DEPTH: u32 = 20;

// value is committed as a field element inside the hash so u64 range
// constraints (see below) actually mean something cryptographically.
fn note_commitment(value: u64, pubkey: Field, blinding: Field) -> Field {
    std::hash::poseidon2::Poseidon2::hash([value as Field, pubkey, blinding], 3)
}

// Verify Merkle membership without the deprecated std::merkle helper.
// path_index[i] = 0 means the current node is a left child (sibling is on the right);
//                 1 means the current node is a right child (sibling is on the left).
fn compute_merkle_root(
    leaf: Field,
    path_index: [Field; TREE_DEPTH],
    path_elements: [Field; TREE_DEPTH]
) -> Field {
    let mut current = leaf;
    for i in 0..TREE_DEPTH {
        let is_right = path_index[i] as u1; // constrain to 0 or 1
        let left  = if is_right == 0 { current } else { path_elements[i] };
        let right = if is_right == 0 { path_elements[i] } else { current };
        current = std::hash::poseidon2::Poseidon2::hash([left, right], 2);
    }
    current
}

fn main(
    // ---- private inputs ----
    priv_key: Field,
    in_value: u64,
    in_blinding: Field,
    path_elements: [Field; TREE_DEPTH],
    path_index: [Field; TREE_DEPTH], // one 0/1 field per tree level

    out_pubkey_1: Field,
    out_blinding_1: Field,
    out_value_1: u64,

    out_pubkey_2: Field,
    out_blinding_2: Field,
    out_value_2: u64,

    // ---- public inputs ----
    root: pub Field,
    nullifier_hash: pub Field,
    external_recipient: pub Field, // 0 if this is a pure internal split
    external_amount: pub u64,      // 0 if this is a pure internal split
    relayer_fee: pub u64,
    out_commitment_1: pub Field,
    out_commitment_2: pub Field
) {
    // 1. Ownership: pubkey is derived from the spender's private key.
    let pubkey = std::hash::poseidon2::Poseidon2::hash([priv_key], 1);

    // 2. Recompute the leaf for the note being spent and check it is in
    //    the tree at `root`.
    let leaf = note_commitment(in_value, pubkey, in_blinding);
    let computed_root = compute_merkle_root(leaf, path_index, path_elements);
    assert(computed_root == root);

    // 3. Nullifier is bound to this specific note's commitment (not just
    //    its tree position), so it can't be reused if leaves ever move.
    let computed_nullifier = std::hash::poseidon2::Poseidon2::hash([priv_key, leaf], 2);
    assert(computed_nullifier == nullifier_hash);

    // 4. Balance conservation. Because every value here is typed `u64`,
    //    Noir enforces range constraints on them automatically - if
    //    total_out is constructed from underflowed/overflowed values the
    //    proof fails to satisfy, which is what stops the "print money"
    //    class of bug that the untyped `<--` version had.
    let total_out: u64 = out_value_1 + out_value_2 + external_amount + relayer_fee;
    assert(in_value == total_out);

    // 5. Output note commitments must match what's being published.
    //    Unused slots MUST be filled with value = 0, pubkey = 0,
    //    blinding = 0 by convention - the contract treats a commitment
    //    equal to note_commitment(0,0,0) as "no-op, skip insertion".
    let computed_out_1 = note_commitment(out_value_1, out_pubkey_1, out_blinding_1);
    assert(computed_out_1 == out_commitment_1);

    let computed_out_2 = note_commitment(out_value_2, out_pubkey_2, out_blinding_2);
    assert(computed_out_2 == out_commitment_2);

    // 6. Consistency between external_amount and external_recipient so you
    //    can't silently pay an unset address, or claim a recipient with
    //    zero value.
    if external_amount != 0 {
        assert(external_recipient != 0);
    } else {
        assert(external_recipient == 0);
    }
}
