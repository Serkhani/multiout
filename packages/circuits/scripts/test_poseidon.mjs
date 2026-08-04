// test_poseidon.mjs — quick smoke test for Barretenberg poseidon2Hash
import { Barretenberg, Fr } from "@aztec/bb.js";

console.log("Initialising Barretenberg...");
const bb = await Barretenberg.new({ threads: 1 });

// Test: Poseidon2(0, 0, 0)
const result = await bb.poseidon2Hash([new Fr(0n), new Fr(0n), new Fr(0n)]);
console.log("poseidon2(0,0,0):", result.toString());

// Test: Poseidon2(0, 0) — for Merkle node hashing
const pair = await bb.poseidon2Hash([new Fr(0n), new Fr(0n)]);
console.log("poseidon2(0,0):", pair.toString());

await bb.destroy();
console.log("Done");
