/**
 * generate_inputs.ts
 *
 * Computes consistent Prover.toml inputs for the voucher_mixer circuit.
 * Uses Barretenberg's poseidon2Hash so values EXACTLY match the circuit.
 *
 * Scenario: 1 ETH deposit, pure split into two 0.5 ETH notes (external_amount=0).
 * The Merkle tree has depth 20 with a single leaf at index 0.
 *
 * Usage (run from repo root):
 *   cd packages/nextjs && npx tsx ../circuits/scripts/generate_inputs.ts
 */

import { Barretenberg, Fr } from "@aztec/bb.js/dest/node-cjs/index.js";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const circuitsDir = path.resolve(__dirname, "..");

let bb: Barretenberg;

async function poseidon2(inputs: bigint[]): Promise<bigint> {
  const frInputs = inputs.map(n => new Fr(n));
  const result = await bb.poseidon2Hash(frInputs);
  return result.value;
}

function fieldToHex(n: bigint): string {
  return "0x" + n.toString(16).padStart(64, "0");
}

async function noteCommitment(value: bigint, pubkey: bigint, blinding: bigint): Promise<bigint> {
  return poseidon2([value, pubkey, blinding]);
}

async function computeNullifier(privKey: bigint, leaf: bigint): Promise<bigint> {
  return poseidon2([privKey, leaf]);
}

async function computePubkey(privKey: bigint): Promise<bigint> {
  return poseidon2([privKey]);
}

async function hashPair(left: bigint, right: bigint): Promise<bigint> {
  return poseidon2([left, right]);
}

async function buildZeroHashes(depth: number): Promise<bigint[]> {
  const zeros: bigint[] = [0n]; // ZERO_VALUE = 0 for empty leaves
  for (let i = 1; i <= depth; i++) {
    zeros.push(await hashPair(zeros[i - 1], zeros[i - 1]));
  }
  return zeros;
}

// Build Merkle proof for leaf at leafIndex in an incremental tree.
// For a single leaf at index 0, all path directions are "left child" (index=0).
async function buildMerkleProof(
  leaf: bigint,
  leafIndex: number,
  depth: number,
  zeros: bigint[],
): Promise<{ root: bigint; pathElements: bigint[]; pathIndex: number[] }> {
  const pathElements: bigint[] = [];
  const pathIndex: number[] = [];
  let current = leaf;
  let idx = leafIndex;

  for (let i = 0; i < depth; i++) {
    const isRight = idx % 2;
    pathIndex.push(isRight);
    if (isRight === 0) {
      // current is left child; right sibling is zero
      pathElements.push(zeros[i]);
      current = await hashPair(current, zeros[i]);
    } else {
      // current is right child; left sibling is in the filled subtree
      // For leafIndex=0 this never happens, but handle for completeness
      pathElements.push(zeros[i]);
      current = await hashPair(zeros[i], current);
    }
    idx = Math.floor(idx / 2);
  }

  return { root: current, pathElements, pathIndex };
}

async function main() {
  console.log("Initialising Barretenberg...");
  bb = await Barretenberg.new({ threads: 1 });

  const TREE_DEPTH = 20;
  const ONE_ETH = 1000000000000000000n;
  const HALF_ETH = 500000000000000000n;

  console.log("Building zero hashes (depth 20)...");
  const zeros = await buildZeroHashes(TREE_DEPTH);
  console.log("zero[0]:", fieldToHex(zeros[0]));
  console.log("zero[20] (initial root):", fieldToHex(zeros[TREE_DEPTH]));

  // --- Input note ---
  const privKey = 0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdefn;
  const inBlinding = 0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeen;
  const pubkey = await computePubkey(privKey);
  const leaf = await noteCommitment(ONE_ETH, pubkey, inBlinding);
  const nullifierHash = await computeNullifier(privKey, leaf);

  console.log("\nInput note:");
  console.log("  pubkey:", fieldToHex(pubkey));
  console.log("  leaf:", fieldToHex(leaf));
  console.log("  nullifierHash:", fieldToHex(nullifierHash));

  // --- Merkle proof for this leaf at index 0 ---
  const { root, pathElements, pathIndex } = await buildMerkleProof(leaf, 0, TREE_DEPTH, zeros);
  console.log("\nMerkle root:", fieldToHex(root));

  // --- Output notes (0.5 ETH each) ---
  const outPrivKey1 = 0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01n;
  const outBlinding1 = 0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb01n;
  const outPubkey1 = await computePubkey(outPrivKey1);
  const outCommitment1 = await noteCommitment(HALF_ETH, outPubkey1, outBlinding1);

  const outPrivKey2 = 0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa02n;
  const outBlinding2 = 0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb02n;
  const outPubkey2 = await computePubkey(outPrivKey2);
  const outCommitment2 = await noteCommitment(HALF_ETH, outPubkey2, outBlinding2);

  // --- emptyOutputCommitment = Poseidon2(0, 0, 0) ---
  const emptyOutputCommitment = await noteCommitment(0n, 0n, 0n);
  console.log("\nemptyOutputCommitment:", fieldToHex(emptyOutputCommitment));

  // ── Write Prover.toml ──────────────────────────────────────────────────────
  const pathElems = pathElements.map(fieldToHex).join(", ");
  const pathIdx = pathIndex.join(", ");

  const proverToml = `# Prover.toml — generated by generate_inputs.ts
# DO NOT COMMIT — contains private note secrets.

# Private inputs
priv_key = "${fieldToHex(privKey)}"
in_value = "${ONE_ETH}"
in_blinding = "${fieldToHex(inBlinding)}"
path_elements = [${pathElems}]
path_index = [${pathIdx}]
out_pubkey_1 = "${fieldToHex(outPubkey1)}"
out_blinding_1 = "${fieldToHex(outBlinding1)}"
out_value_1 = "${HALF_ETH}"
out_pubkey_2 = "${fieldToHex(outPubkey2)}"
out_blinding_2 = "${fieldToHex(outBlinding2)}"
out_value_2 = "${HALF_ETH}"

# Public inputs
root = "${fieldToHex(root)}"
nullifier_hash = "${fieldToHex(nullifierHash)}"
external_recipient = "0"
external_amount = "0"
relayer_fee = "0"
out_commitment_1 = "${fieldToHex(outCommitment1)}"
out_commitment_2 = "${fieldToHex(outCommitment2)}"
`;

  const proverTomlPath = path.join(circuitsDir, "Prover.toml");
  fs.writeFileSync(proverTomlPath, proverToml);
  console.log("\nWrote:", proverTomlPath);

  // ── Write note.json ────────────────────────────────────────────────────────
  const noteJson = {
    inputNote: {
      privKey: fieldToHex(privKey),
      pubkey: fieldToHex(pubkey),
      inBlinding: fieldToHex(inBlinding),
      commitment: fieldToHex(leaf),
      nullifierHash: fieldToHex(nullifierHash),
      valueWei: ONE_ETH.toString(),
    },
    outputNote1: {
      privKey: fieldToHex(outPrivKey1),
      pubkey: fieldToHex(outPubkey1),
      blinding: fieldToHex(outBlinding1),
      commitment: fieldToHex(outCommitment1),
      valueWei: HALF_ETH.toString(),
    },
    outputNote2: {
      privKey: fieldToHex(outPrivKey2),
      pubkey: fieldToHex(outPubkey2),
      blinding: fieldToHex(outBlinding2),
      commitment: fieldToHex(outCommitment2),
      valueWei: HALF_ETH.toString(),
    },
    merkle: {
      root: fieldToHex(root),
      initialRoot: fieldToHex(zeros[TREE_DEPTH]),
      zeros: zeros.slice(0, 5).map(fieldToHex),
    },
    emptyOutputCommitment: fieldToHex(emptyOutputCommitment),
  };

  const notePath = path.join(circuitsDir, "scripts", "note.json");
  fs.writeFileSync(notePath, JSON.stringify(noteJson, null, 2));
  console.log("Wrote:", notePath);

  await bb.destroy();
  console.log("\nDone. Next: cd packages/circuits && nargo execute");
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
