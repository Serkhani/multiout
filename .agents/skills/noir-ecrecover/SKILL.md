---
name: noir-ecrecover
description: "Verify an ECDSA signature inside a Noir ZK circuit without revealing the signing address. Use when the user wants to: prove knowledge of a signature/address privately, verify signatures with a zero-knowledge proof, generate message hashes and signatures with cast, split a public key into x/y for a Noir circuit, or build an onchain ECDSA-verification dApp in a Scaffold-ETH 2 project."
---

# Noir ZK ECDSA ecrecover (private signature verification)

Verify that *someone* signed a message without revealing *who* signed it. The circuit takes the public-key x/y coordinates, signature, message hash, and expected address; it recovers the signer inside the circuit and asserts it matches the expected address. All inputs are held privately by the prover — the verify() step (offchain or onchain) never sees them.

> **⚠️ Noir is beta software.** Do not deploy verifier contracts to mainnet or use circuits in production.

## Prerequisites

Check if `./packages/nextjs/scaffold.config.ts` exists directly in the current working directory (do not search subdirectories). If it doesn't exist, this is not a Scaffold-ETH 2 project. Follow the instructions at https://docs.scaffoldeth.io/SKILL.md to scaffold it first. If it exists, continue directly with building.

Also read `.agents/skills/noir-zk/SKILL.md` for the core Noir/bb workflow, version matching, and field-modulus rules. Nargo + bb must be installed (see the noir-zk skill).

## The Circuit

```rust
// src/main.nr
use dep::ecrecover; // an ECDSA ecrecover library (used as a Noir dependency)

fn main(
    pub_key_x: [u8; 32],
    pub_key_y: [u8; 32],
    signature: [u8; 64],  // r || s — NO v byte
    hashed_message: [u8; 32],
    expectedAddress: Field, // recovered signer must match this
) {
    let address = ecrecover::ecrecover(pub_key_x, pub_key_y, signature, hashed_message);
    assert(address == expectedAddress, "Address does not match expected address");
}
```

- Signature is `r || s`, **64 bytes** (no `v` byte).
- `expectedAddress` is a `Field` (an address casts to `uint160`, which is just a number).

**Prefer the stdlib alternative** which also does the signature-malleability check (`s <= order/2`):

```rust
use dep::ecdsa_secp256k1; // stdlib, normalizes s
fn main (pub_key_x: [u8; 32], pub_key_y: [u8; 32], signature: [u8; 64], hashed_message: [u8; 32]) {
    let is_valid = ecdsa_secp256k1::verify_signature(pub_key_x, pub_key_y, signature, hashed_message);
    assert(is_valid);
}
```

This avoids the extra `expectedAddress` input and returns a `bool` directly.

## Dependencies

In `Nargo.toml`:

```toml
[dependencies]
ecrecover = { tag = "v1.0.0", git = "https://github.com/EatTheBlocks/ecrecover_noir" }
```

- Any `ecrecover` version `< v0.30.0` had a critical vulnerability — avoid it.
- Version-pin with `tag` and match it to your Noir version. E.g. on newer Noir, `ecdsa_secp256k1` and the keccak libraries moved out of the stdlib — use the dependency repo's current tag.

## Generating the Inputs (with Foundry `cast`)

Run `nargo check` first to create `Prover.toml`, then generate the values:

```bash
# 1. Hash the message
cast keccak "hello"

# 2. Sign the hashed message (--no-hash since it's already hashed)
cast wallet sign --no-hash --account <name-of-your-keystore> <hashed_bytes>

# 3. Get the public key (first 32 bytes = x, second 32 bytes = y)
cast wallet public-key --account <name-of-your-keystore>

# 4. Get the expected address
cast wallet address --account <name-of-your-keystore>
```

Place the values in `inputs.txt` (as bytes, `0x` optional on scalars):

```txt
expectedAddress = "0x52d64ED1fd0877797e2030fc914259e052F2bD67"
hashed_message = "0x1c8aff9506...a36deac8"
pub_key_x = "533367042c3e9456fec155940165c28c01fe6e28601337df50562ddc4f36bfb9"
pub_key_y = "7dcafe27cadbe10861bb67e0599382f79dc29c1d39d93b10f716c8ceff1743ed"
signature = "0xdd935f7783...525b31b"
```

Populate the Prover.toml automatically (this script converts hex bytes → `u8` arrays):

```bash
chmod +x generate_inputs.sh
./generate_inputs.sh
```

> `generate_inputs.sh` is a small helper from the Cyfrin course; write your own or use a JS script if you don't have it. Never commit `Prover.toml` / `inputs.txt` — the signature and public key are the private inputs.

## CLI Workflow

### Compile only (optional — to build a verifier contract without proving)

Do this step if you want to generate a verifier smart contract but let users create witnesses/proofs later (no Prover.toml needed):

```bash
nargo compile
```

### Execute + generate a witness

```bash
nargo execute
# produces target/circuits.json (bytecode/ACIR) and target/circuits.gz (witness)
```

### Create the proof

```bash
bb prove -b ./target/circuits.json -w ./target/circuits.gz -o ./target/proof
# proof saved to ./target/proof
```

### Create the verification key

For **offchain** verification (default function hashes):

```bash
bb write_vk -b ./target/circuits.json -o ./target
```

For an **onchain** verifier contract (use keccak for onchain efficiency):

```bash
bb write_vk --oracle_hash keccak -b ./target/circuits.json -o ./target
```

### Verification

Offchain:

```bash
bb verify -k ./target/vk -p ./target/proof
# "proof verified successfully"
```

Onchain verifier contract:

```bash
bb write_solidity_verifier -k ./target/vk -o ./target/Verifier.sol
```

## SE-2 Integration Notes

- Drop the generated `Verifier.sol` into `packages/foundry/contracts/` and call `IHonkVerifier(verifier).verify(proof, publicInputs)` from your app contract.
- **No public inputs here**: this circuit has only private inputs, so `verify(proof, [])` / an empty `bytes32[]` is passed for publicInputs.
- For the JS/frontend proof generation (`@noir-lang/noir_js` + `@aztec/bb.js`, `{ keccak: true }`), see the noir-zk skill.

## Gotchas

**Version mismatches.** nargo, bb, `@noir-lang/noir_js`, `@aztec/bb.js`, and the `ecrecover`/`ecdsa_secp256k1` tag must all be mutually compatible.

**`--oracle_hash keccak` consistency.** If you generate the verifier with keccak, proofs must also be made with keccak (`bb prove --oracle_hash keccak` / `{ keccak: true }` in bb.js).

**64-byte signature, no `v`.** The circuit drops the `v` byte. Onchain Solidity `ecrecover` returns an address; Noir ecrecover recovers inside the circuit — don't mix the two.

**Malleability.** `ecrecover` does not normalize `s`; prefer `ecdsa_secp256k1::verify_signature`. Check for the zero-address and `s <= order/2` like OpenZeppelin does if you use the raw version.

**Delete `target/`** whenever you change the circuit or inputs before re-running the pipeline.