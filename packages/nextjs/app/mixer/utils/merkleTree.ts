"use client";

import { poseidon2 } from "./poseidon";

export type MerkleProof = {
  root: `0x${string}`;
  pathElements: `0x${string}`[];
  pathIndex: number[];
};

const TREE_DEPTH = 20;
const ZERO_VALUE: `0x${string}` = "0x0000000000000000000000000000000000000000000000000000000000000000";

let cachedZeros: `0x${string}`[] | null = null;

/**
 * Precomputes 21 level zero-hashes using Poseidon2 matching generate_inputs.mjs
 */
export async function getPoseidonZeros(): Promise<`0x${string}`[]> {
  if (cachedZeros) return cachedZeros;

  const zeros: `0x${string}`[] = [ZERO_VALUE];
  for (let i = 1; i <= TREE_DEPTH; i++) {
    const prev = zeros[i - 1];
    const nextHash = await poseidon2([prev, prev]);
    zeros.push(nextHash);
  }
  cachedZeros = zeros;
  return zeros;
}

/**
 * Computes a 20-level Poseidon2 Merkle proof for a given leaf commitment & index.
 * Matches the logic in generate_inputs.mjs and main.nr
 */
export async function computePoseidonMerkleProof(
  leafCommitment: `0x${string}`,
  leafIndex = 0,
  allLeaves: `0x${string}`[] = [],
): Promise<MerkleProof> {
  const zeros = await getPoseidonZeros();
  const pathElements: `0x${string}`[] = [];
  const pathIndex: number[] = [];

  let current = leafCommitment;
  let idx = leafIndex;

  for (let i = 0; i < TREE_DEPTH; i++) {
    const isRight = idx % 2;
    pathIndex.push(isRight);

    // Get sibling hash at current level
    let sibling: `0x${string}` = zeros[i];
    if (allLeaves.length > 0) {
      const siblingIndex = isRight === 0 ? idx + 1 : idx - 1;
      if (siblingIndex >= 0 && siblingIndex < allLeaves.length) {
        sibling = allLeaves[siblingIndex];
      }
    }

    pathElements.push(sibling);

    if (isRight === 0) {
      current = await poseidon2([current, sibling]);
    } else {
      current = await poseidon2([sibling, current]);
    }

    idx = Math.floor(idx / 2);
  }

  return {
    root: current,
    pathElements,
    pathIndex,
  };
}
