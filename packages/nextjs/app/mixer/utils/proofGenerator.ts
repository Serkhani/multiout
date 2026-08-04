"use client";

import circuitArtifact from "../../../../circuits/target/voucher_mixer.json";
import { poseidon2 } from "./poseidon";
import { UltraHonkBackend } from "@aztec/bb.js";
import { Noir } from "@noir-lang/noir_js";

export type ProofGenerationInputs = {
  privKey: `0x${string}`;
  inValue: bigint;
  inBlinding: `0x${string}`;
  pathElements: `0x${string}`[];
  pathIndex: number[];
  outPubkey1: `0x${string}`;
  outBlinding1: `0x${string}`;
  outValue1: bigint;
  outPubkey2: `0x${string}`;
  outBlinding2: `0x${string}`;
  outValue2: bigint;
  root: `0x${string}`;
  nullifierHash: `0x${string}`;
  externalRecipient: `0x${string}`;
  externalAmount: bigint;
  relayerFee: bigint;
  outCommitment1: `0x${string}`;
  outCommitment2: `0x${string}`;
};

export type GeneratedProofResult = {
  proof: `0x${string}`;
  publicInputs: `0x${string}`[];
};

let backendInstance: UltraHonkBackend | null = null;
let noirInstance: Noir | null = null;

export function getNoirAndBackend() {
  if (!noirInstance || !backendInstance) {
    noirInstance = new Noir(circuitArtifact as any);
    backendInstance = new UltraHonkBackend(circuitArtifact.bytecode, { threads: 1 });
  }
  return { noir: noirInstance, backend: backendInstance };
}

/**
 * Generates a real UltraHonk ZK proof client-side using NoirJS + Barretenberg (bb.js)
 */
export async function generateMixerProof(inputs: ProofGenerationInputs): Promise<GeneratedProofResult> {
  const { noir, backend } = getNoirAndBackend();

  // Ensure pathElements is padded to 20 elements if fewer
  const paddedPathElements = [...inputs.pathElements];
  while (paddedPathElements.length < 20) {
    paddedPathElements.push("0x0000000000000000000000000000000000000000000000000000000000000000");
  }

  const paddedPathIndex = [...inputs.pathIndex];
  while (paddedPathIndex.length < 20) {
    paddedPathIndex.push(0);
  }

  const circuitInputs = {
    priv_key: inputs.privKey,
    in_value: inputs.inValue.toString(),
    in_blinding: inputs.inBlinding,
    path_elements: paddedPathElements.slice(0, 20),
    path_index: paddedPathIndex.slice(0, 20),
    out_pubkey_1: inputs.outPubkey1,
    out_blinding_1: inputs.outBlinding1,
    out_value_1: inputs.outValue1.toString(),
    out_pubkey_2: inputs.outPubkey2,
    out_blinding_2: inputs.outBlinding2,
    out_value_2: inputs.outValue2.toString(),
    root: inputs.root,
    nullifier_hash: inputs.nullifierHash,
    external_recipient: inputs.externalRecipient,
    external_amount: inputs.externalAmount.toString(),
    relayer_fee: inputs.relayerFee.toString(),
    out_commitment_1: inputs.outCommitment1,
    out_commitment_2: inputs.outCommitment2,
  };

  // 1. Solve witness
  const { witness } = await noir.execute(circuitInputs);

  // 2. Generate UltraHonk proof with keccak oracle hash (matches HonkVerifier.sol)
  const { proof, publicInputs } = await backend.generateProof(witness, { keccak: true });

  const proofHex = `0x${Buffer.from(proof).toString("hex")}` as `0x${string}`;
  const formattedPublicInputs = publicInputs.map(pi => pi as `0x${string}`);

  return {
    proof: proofHex,
    publicInputs: formattedPublicInputs,
  };
}
