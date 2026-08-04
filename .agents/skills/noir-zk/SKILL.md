---
name: noir-zk
description: "Write Noir ZK circuits and generate/verify Barretenberg (bb) proofs in a Scaffold-ETH 2 project. Use when the user wants to: build zero-knowledge proofs with Noir, use nargo and bb, generate a Solidity verifier contract, verify ZK proofs onchain, integrate NoirJS/bb.js for frontend proof generation, verify signatures privately with ZK, build privacy apps (mixers, ZK games), or add zk-proof functionality to a dApp."
---

# Noir ZK Circuits + Barretenberg (bb) for Scaffold-ETH 2

Adapted from Cyfrin's "Ultimate Practical ZK" course (Noir + Barretenberg). Noir is a Rust-like DSL (by the Aztec team) for writing circuits; it compiles to ACIR, a backend-agnostic intermediate representation. This skill covers the full loop: circuit → witness → proof → offchain verify → onchain verify, plus the JS stack and the core ZK patterns (commitments, incremental Merkle trees, nullifiers, front-running prevention).

> **⚠️ Noir is beta software.** Do not deploy verifier contracts to mainnet or use circuits in production until a stable release. Educational use only.

## Prerequisites

Check if `./packages/nextjs/scaffold.config.ts` exists directly in the current working directory (do not search subdirectories). If it doesn't exist, this is not a Scaffold-ETH 2 project. Follow the instructions at https://docs.scaffoldeth.io/SKILL.md to scaffold it first. If it exists, continue directly with building.

## Architecture Overview

Three components make up a ZK application:

1. **Circuits** (offchain) — define the rules inputs must satisfy. Compile to ACIR, which is used both to generate proofs **and** to generate the Solidity verifier contract.
2. **Prover / CLI / frontend** (offchain) — supplies public + private inputs, executes the circuit to build a **witness** (all intermediate calculations), and produces a **proof** (just bytes) via the backend. Nargo (CLI) or NoirJS (JS) does the circuit execution; bb / bb.js (Barretenberg) does the proving.
3. **Onchain contracts** — your app contract calls the **verifier contract** (`verify(proof, publicInputs) returns bool`). The verifier contract is generated from the compiled circuit and is circuit-specific.

Key rule: **users always generate proofs offchain and submit them to the verifier contract**. Only verification happens onchain. Public inputs must be passed to `verify()` alongside the proof — the verifier checks they match the public inputs used to create the proof. Private inputs are never revealed.

## Installation

Install Nargo (like Cargo, for Noir) and bb (Barretenberg, the proving backend):

```bash
curl -L https://raw.githubusercontent.com/noir-lang/noirup/main/install | bash
source ~/.zshrc          # re-apply your shell config
noirup                     # installs latest nargo + Noir binaries
nargo --version

# Barretenberg backend (bb)
curl -L https://raw.githubusercontent.com/AztecProtocol/barretenberg/master/bbup/install | bash
bbup
bb --version

# bb requires jq to pass JSON files
brew install jq
```

`bbup` resolves the bb version compatible with your installed nargo version. **Keep nargo and bb versions compatible**, and match them to the JS packages (`@noir-lang/noir_js`, `@aztec/bb.js`) — see JS section. Useful commands: `nargo --help`, `bb --help` (`prove`, `write_vk`, `verify`, `write_solidity_verifier`).

## Project Structure

```bash
nargo new <project_name>   # NOTE: no hyphens allowed in project names; use underscores
cd <project_name>
```

- `Nargo.toml` — package config + `[dependencies]`. `type = "bin"` (binary crate with a `main` entry point that compiles to ACIR), `"lib"` (reusable code, no main), or `"contract"`.
- `src/main.nr` — the circuit. All `.nr` modules are imported into `main`.
- Modules: `mod merkle_tree;` in main.nr + a `merkle_tree.nr` file to split logic (Rust-style).

### Circuit basics

```rust
// Inputs are PRIVATE by default; prefix with `pub` to make them public.
fn main(x: Field, pub y: Field) {
    assert(x != y, "x must not equal y");
}

#[test]
fn test_main() {
    main(1, 2);
}
```

- **`Field` is the default numeric type** — a finite-field integer (no ordering). Use it by default; it's cheaper.
- **Integer types (`u8`..`u64`) add range constraints** (more costly). Use them only when you need comparisons (`<`, `>`), which Fields can't do because fields have no inherent ordering.
- **Arrays are statically sized**: `[Field; 20]`, `[u8; 32]`. No dynamic arrays.
- `assert(expr, "message")` constrains the expression to be true (like `require` in Solidity).
- Convert Field ↔ bytes: `value.to_le_bytes()` / `to_be_bytes()`, and `Field::from_le_bytes(array)` / `Field::from_be_bytes(array)`.

### Dependencies

In `Nargo.toml`:

```toml
[dependencies]
ecrecover = { tag = "v1.0.0", git = "https://github.com/colinnielsen/ecrecover-noir" }
```

Usage: `use dep::<crate>::<fn>;`. Version-pin with `tag` and match the tag to your Noir version (e.g. `ecdsa_secp256k1` moved out of the stdlib; Poseidon moved out of stdlib after beta 5 — check the dependency repo for the current tag).

## CLI Workflow: Proof Generation + Offchain Verify

```bash
nargo check                 # syntax/dependency check; creates Prover.toml
```

Fill `Prover.toml` with the circuit inputs (private + public). Then:

```bash
nargo execute               # compiles to ACIR AND solves the witness from Prover.toml
# produces: target/<name>.json (bytecode/ACIR), target/<name>.gz (witness)

bb prove -b target/<name>.json -w target/<name>.gz -o target/proof   # UltraHonk scheme
bb write_vk -b target/<name>.json -o target/vk
bb verify -k target/vk -p target/proof     # "proof verified successfully"
```

**Delete `target/` whenever you change the circuit or the inputs**, otherwise stale bytecode/witness are reused.

## Onchain Verification: Solidity Verifier Contract

To generate the verifier without being the prover, just compile (no Prover.toml needed):

```bash
nargo compile
bb write_vk --oracle_hash keccak -b target/<name>.json -o target/vk
bb write_solidity_verifier -k target/vk -o target/Verifier.sol
```

- **`--oracle_hash keccak`** makes the internal hashing keccak-based, which is far more efficient for onchain verification (vs the default Poseidon/zk-optimized). If you use it here, proofs must also be generated with keccak — see JS section (`{ keccak: true }`).
- The generated contract ends in a `HonkVerifier` base with a public `verify(bytes calldata proof, bytes32[] calldata publicInputs) returns bool`.
- Move `Verifier.sol` into `src/`, import its `IHonkVerifier` interface, and call `verifier.verify(proof, publicInputs)`. Revert if it returns false.
- In your app contract, **hardcode the expected public inputs** (e.g. the answer hash) rather than trusting caller-supplied ones — otherwise anyone can pass their own public inputs.

## JavaScript / Frontend Stack (NoirJS + bb.js)

Replace the CLI in the browser or in scripts. Versions must match the CLI: `@noir-lang/noir_js` ↔ `nargo` version, `@aztec/bb.js` ↔ `bb` version.

```bash
npm install @noir-lang/noir_js@1.0.0-beta.3 @aztec/bb.js@0.82.2 ethers tsx
```

Core proof-generation flow (same code runs in a script or frontend; in the browser the circuit JSON is imported directly, in Node resolve the absolute path with `path.resolve` + `fileURLToPath(import.meta.url)`):

```typescript
import { Noir } from "@noir-lang/noir_js";
import { UltraHonkBackend } from "@aztec/bb.js";
import { fr } from "@aztec/bb.js"; // Field class for hashing / random values

const circuit = JSON.parse(fs.readFileSync(circuitPath, "utf8")); // { bytecode, ... }
const noir = new Noir(circuit);
const backend = new UltraHonkBackend(circuit.bytecode, { threads: 1 });

// inputs object: keys = circuit input names, values = string|number|boolean
const { witness } = await noir.execute(inputs);
const { proof, publicInputs } = await backend.generateProof(witness, { keccak: true });
```

- `{ keccak: true }` must match the `--oracle_hash keccak` flag used to build the verifier contract.
- ABI-encode results with ethers when piping through foundry FFI: `new ethers.AbiCoder().encode(["bytes"], [proof])`, then decode in Solidity.
- **Suppress console.log** (`console.log = () => {}`) around proof generation when capturing stdout for FFI, then restore it. bb.js logs progress by default.

### Foundry FFI integration (generate proofs inside `forge test`)

1. Set `ffi = true` in `foundry.toml` — **dangerous**: anyone who can change tests can run arbitrary commands. Verify before cloning/running unknown projects.
2. Build a `string[]` of `["npx", "tsx", "js-scripts/generate_proof.ts", ...args]`, call `vm.ffi(inputs)`, then `abi.decode` the result. Pass public/private inputs and address-dependent args as CLI args (e.g. `vm.toString(bytes32Arg)`, `vm.toString(uint256(uint160(addr)))`).
3. `tsx` runs TypeScript scripts directly.

## ZK Concepts & Patterns

### Field modulus reduction

A `Field` max value (the field prime) is smaller than a `bytes32`/`keccak256` output. Any hash fed to a circuit as a Field must be reduced:

```solidity
// Solidity: reduce keccak output mod field prime so it fits in a Field
bytes32 h = bytes32(uint256(keccak256(abi.encodePacked(...))) % FIELD_MODULUS);
```

Get the field prime from the generated verifier (search for the `P`/prime constant) or from the Poseidon2 lib (`Fr`). The same reduction applies to the zero-value constant for Merkle trees. The JS Merkle tree / commitment scripts must apply the identical reduction so onchain and circuit values match.

### Commitments (Poseidon2)

A commitment hides a value until revealed. In Noir, hash with Poseidon2 (a `Field`-based, ZK-friendly hash — more efficient than keccak in-circuit):

```rust
use std::hash::poseidon2; // NOTE: moved out of stdlib after beta 5 → add dep

let commitment: Field = Poseidon2::hash([nullifier, secret], 2);
```

Properties needed: **binding** (can't change committed value) and **hiding** (reveals nothing). Used in mixers to commit to `(nullifier, secret)` without exposing either.

### Signature verification (private signer)

To prove *someone* signed a message without revealing who:

```rust
use dep::ecdsa_secp256k1; // stdlib version does the S-malleability check
let is_valid: bool = ecdsa_secp256k1::verify_signature(pubkey_x, pubkey_y, signature, hashed_msg);
assert(is_valid);
```

- `signature` is **r || s (64 bytes)** — no `v`.
- The stdlib `ecdsa_secp256k1::verify_signature` normalizes `s` (rejects `s > order/2`) and returns a `bool`. The older `easy_recover` dependency returns a recovered address instead and **does not** do malleability checks — avoid versions `< v0.30.0` (critical vulnerability).

### Incremental Merkle Trees (onchain, updatable)

Standard Merkle trees are stored offchain with only the root onchain. When deposits must be added onchain (e.g. a mixer), use an **incremental Merkle tree**:

- **Fixed depth** (e.g. 20) → `2^depth` leaves. Tree stored entirely onchain.
- **Precompute zero subtrees**: every node is initially a constant zero value (hash of a chosen string, reduced mod field prime). Cache `zeros(level)` for each depth.
- **Insert left→right**: replace the next zero leaf. Cache filled subtrees (`s_cachedSubtrees[level]`); hash the new node with a cached (left, when index is even) or zero (right) sibling, per level, up to the root. Only `depth` hashes per insert.
- Keep a **root history** (last ~30 roots). A proof generated offchain can reference a root that becomes stale if someone deposits in between — accept any known historical root, not just the latest.
- The zero value MUST match between the Solidity `zeros()` and the JS Merkle-tree implementation.

### Front-running prevention

Bind the proof to its intended recipient by making the recipient a **public input** of the circuit, and enforce it in the contract. Changing the recipient invalidates the proof without knowing the private inputs. In Noir, public inputs are part of the proof regardless of whether the circuit "uses" them in a computation — **no dummy calculation is required** (unlike Circom); leaving an input unused does not remove its constraint.

## SE-2 Integration Notes

- Contracts: `packages/foundry/contracts/` (Foundry flavor) or `packages/hardhat/contracts/` (Hardhat flavor). Verifier contracts generated by `bb` are standard Solidity — drop them in `src/`.
- Use the OpenZeppelin skill for the app contract (e.g. ERC1155 minting for winners, `ReentrancyGuard` on withdraw paths that do external calls).
- Frontend proof generation uses `@noir-lang/noir_js` + `@aztec/bb.js` in `packages/nextjs/` — the flow is identical to the script version (see JS section). Interact with the verifier-facing contract via `useScaffoldReadContract` / `useScaffoldWriteContract`.
- To pass the proof to a write hook, ABI-encode it (`new ethers.AbiCoder().encode(["bytes"], [proof])`) and pass the encoded bytes.

## Gotchas & Common Pitfalls

**Version mismatches.** nargo, bb, `@noir-lang/noir_js`, and `@aztec/bb.js` must be mutually compatible. Check `nargo --version` / `bb --version` and pin the same versions in npm.

**`--oracle_hash keccak` / `{ keccak: true }` mismatch.** If you generate the verifier with keccak but prove with Poseidon (or vice versa), onchain verification fails. Keep them consistent everywhere.

**Stale `target/`.** Always delete `target/` after changing the circuit or inputs, and re-run the full pipeline (compile → vk → verifier) before tests.

**Field modulus overflow.** Feeding an unreduced `bytes32`/keccak output into a Field input fails or misbehaves. Reduce with `% FIELD_MODULUS`.

**Signature length & malleability.** Use 64-byte `r||s` signatures and the stdlib `ecdsa_secp256k1` (which normalizes `s`) rather than `easy_recover`.

**Prover.toml contains secrets.** Never commit it or your inputs — the "privacy" of private inputs depends on the prover keeping them secret.

**Reentrancy on withdrawals.** Mixers / withdraw paths do external calls (`recipient.call{value: ...}("")`); follow checks-effects-interactions and add `ReentrancyGuard` from OpenZeppelin.

**FFI cheatcode is a security risk.** Only enable `ffi = true` when you control the test suite.

**Keccak vs Poseidon hashing onchain vs in-circuit.** Hashing in Solidity for onchain data (commitments, Merkle proofs) must use the same hash (Poseidon2) as the circuit, so proofs verify. For the *verifier math itself*, use keccak (`--oracle_hash keccak`) for onchain efficiency.

## How to Test

1. `nargo check` → fill `Prover.toml` → `nargo execute` (witness in `target/`)
2. `bb prove` → `bb write_vk` → `bb verify` (offchain check)
3. `nargo compile` → `bb write_vk --oracle_hash keccak` → `bb write_solidity_verifier` → deploy verifier
4. With Foundry: enable `ffi`, write a `vm.ffi`-based helper that runs `npx tsx js-scripts/generate_proof.ts`, ABI-decode the proof, then call the app contract and assert state changes (balances, events, reverts for wrong inputs / reused proofs / other-address attacks).
