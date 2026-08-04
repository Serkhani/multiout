// export_proof.mjs — Exports proof hex and public inputs for Foundry test
import { Noir } from "@noir-lang/noir_js";
import { UltraHonkBackend } from "@aztec/bb.js";
import { readFileSync, writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const circuitPath = resolve(__dirname, "../target/voucher_mixer.json");
const noteJsonPath = resolve(__dirname, "./note.json");

async function main() {
  console.log("Generating proof for export...");
  const circuit = JSON.parse(readFileSync(circuitPath, "utf8"));
  const noteData = JSON.parse(readFileSync(noteJsonPath, "utf8"));

  const noir = new Noir(circuit);
  const backend = new UltraHonkBackend(circuit.bytecode, { threads: 1 });

  const inputs = {
    priv_key: noteData.inputNote.privKey,
    in_value: noteData.inputNote.valueWei,
    in_blinding: noteData.inputNote.blinding,
    path_elements: noteData.merkle.zeros.slice(0, 20),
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

  const { witness } = await noir.execute(inputs);
  const { proof, publicInputs } = await backend.generateProof(witness, { keccak: true });

  const hexProof = "0x" + Buffer.from(proof).toString("hex");

  const exportData = {
    proof: hexProof,
    publicInputs,
    root: noteData.merkle.root,
    nullifierHash: noteData.inputNote.nullifierHash,
    outCommitment1: noteData.outputNote1.commitment,
    outCommitment2: noteData.outputNote2.commitment,
    emptyOutputCommitment: noteData.emptyOutputCommitment,
  };

  const outputPath = resolve(__dirname, "proof_data.json");
  writeFileSync(outputPath, JSON.stringify(exportData, null, 2));
  console.log("Wrote proof data to:", outputPath);

  await backend.destroy();
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
