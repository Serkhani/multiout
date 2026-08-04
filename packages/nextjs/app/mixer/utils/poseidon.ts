"use client";

import { Barretenberg, Fr } from "@aztec/bb.js";

let bbInstance: Barretenberg | null = null;

const BN254_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

export function toFr(n: bigint | string): Fr {
  const v = ((BigInt(n) % BN254_MODULUS) + BN254_MODULUS) % BN254_MODULUS;
  return new Fr(v);
}

export function frToHex(fr: Fr): `0x${string}` {
  return fr.toString() as `0x${string}`;
}

export async function getBarretenberg(): Promise<Barretenberg> {
  if (!bbInstance) {
    bbInstance = await Barretenberg.new({ threads: 1 });
  }
  return bbInstance;
}

/** Poseidon2 hash of array of BigInt / hex inputs */
export async function poseidon2(inputs: Array<bigint | string>): Promise<`0x${string}`> {
  const bb = await getBarretenberg();
  const frInputs = inputs.map(toFr);
  const result = await bb.poseidon2Hash(frInputs);
  return frToHex(result);
}

/** Pubkey from private key: Poseidon2([privKey]) */
export async function pubkeyFromPrivKey(privKey: `0x${string}` | bigint): Promise<`0x${string}`> {
  return poseidon2([privKey]);
}

/** Note commitment: Poseidon2([value, pubkey, blinding]) */
export async function noteCommitment(
  valueWei: bigint,
  pubkey: `0x${string}` | bigint,
  blinding: `0x${string}` | bigint,
): Promise<`0x${string}`> {
  return poseidon2([valueWei, pubkey, blinding]);
}

/** Nullifier hash: Poseidon2([privKey, commitment]) */
export async function computeNullifierHash(
  privKey: `0x${string}` | bigint,
  commitment: `0x${string}` | bigint,
): Promise<`0x${string}`> {
  return poseidon2([privKey, commitment]);
}

/** Empty output commitment: Poseidon2([0, 0, 0]) */
export const REAL_EMPTY_OUTPUT_COMMITMENT: `0x${string}` =
  "0x2a5de47ed300af27b706aaa14762fc468f5cfc16cd8116eb6b09b0f2643ca2b9";
