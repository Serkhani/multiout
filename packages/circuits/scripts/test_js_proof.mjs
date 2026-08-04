// test_js_proof.mjs — Test end-to-end JS proof generation matching HonkVerifier.sol
import { Noir } from "@noir-lang/noir_js";
import { UltraHonkBackend, Barretenberg, Fr } from "@aztec/bb.js";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const circuitPath = resolve(__dirname, "../target/voucher_mixer.json");
const noteJsonPath = resolve(__dirname, "./note.json");

async function main() {
  console.log("Loading circuit and note secrets...");
  const circuit = JSON.parse(readFileSync(circuitPath, "utf8"));
  const noteData = JSON.parse(readFileSync(noteJsonPath, "utf8"));

  console.log("Initialising Noir & UltraHonkBackend...");
  const noir = new Noir(circuit);
  const backend = new UltraHonkBackend(circuit.bytecode, { threads: 1 });

  // Read inputs matching Prover.toml structure
  const inputs = {
    priv_key: noteData.inputNote.privKey,
    in_value: noteData.inputNote.valueWei,
    in_blinding: noteData.inputNote.blinding,
    path_elements: noteData.merkle.zeros.slice(0, 20), // Array of 20 hex strings
    path_index: Array(20).fill(0),
    out_pubkey_1: noteData.outputNote1.pubkey,
    out_blinding_1: noteData.outputNote1.blinding,
    out_value_1: noteData.outputNote1.valueWei,
    out_pubkey_2: noteData.outputNote2.pubkey,
    out_blinding_2: noteData.outputNote2.blinding,
    out_value_2: noteData.outputNote2.valueWei,
    root: noteData.merkle.root,
    nullifier_hash: noteData.inputNote.nullifierHash,
    external_recipient: "0x0000000000000000000000000000000000000000",
    external_amount: "0",
    relayer_fee: "0",
    out_commitment_1: noteData.outputNote1.commitment,
    out_commitment_2: noteData.outputNote2.commitment,
  };

  console.log("Executing circuit to generate witness...");
  const { witness } = await noir.execute(inputs);
  console.log("Witness generated successfully!");

  console.log("Generating UltraHonk proof with keccak oracle hash...");
  const { proof, publicInputs } = await backend.generateProof(witness, { keccak: true });

  console.log("Proof generated successfully!");
  console.log("Proof length (bytes):", proof.length);
  console.log("Public inputs count:", publicInputs.length);
  console.log("Public inputs:", publicInputs);

  console.log("Verifying proof with UltraHonkBackend off-chain...");
  const isValid = await backend.verifyProof({ proof, publicInputs }, { keccak: true });
  console.log("JS Verification result:", isValid);

  await backend.destroy();
  console.log("Done!");
}

main().catch(err => {
  console.error("Error generating JS proof:", err);
  process.exit(1);
});
