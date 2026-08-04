/**
 * Note helper utilities for the zk-Mixer MVP frontend.
 *
 * Uses Barretenberg Poseidon2 hashing and BN254 scalar field arithmetic
 * matching the Noir ZK circuit (main.nr) and HonkVerifier.sol on-chain contract.
 */
import {
  REAL_EMPTY_OUTPUT_COMMITMENT,
  noteCommitment as poseidonCommitment,
  computeNullifierHash as poseidonNullifier,
  pubkeyFromPrivKey as poseidonPubkey,
} from "./poseidon";
import { bytesToHex } from "viem";

export type NoteSecret = {
  id: string; // random UUID for localStorage key
  privKey: `0x${string}`; // 32-byte private key (hex)
  blinding: `0x${string}`; // 32-byte blinding factor (hex)
  pubkey: `0x${string}`; // Poseidon2(privKey)
  commitment: `0x${string}`; // Poseidon2(value, pubkey, blinding)
  nullifierHash: `0x${string}`; // Poseidon2(privKey, commitment)
  valueWei: bigint; // value in wei
  spent: boolean;
  createdAt: number; // unix ms
  label?: string; // optional human label ("deposit", "split out 1", etc.)
  leafIndex?: number;
};

const BN254_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

/** Generate a random 32-byte hex string reduced mod BN254 modulus */
function randomFieldBytes32(): `0x${string}` {
  const arr = new Uint8Array(32);
  crypto.getRandomValues(arr);
  let n = 0n;
  for (const b of arr) {
    n = (n << 8n) | BigInt(b);
  }
  const reduced = ((n % BN254_MODULUS) + BN254_MODULUS) % BN254_MODULUS;
  return `0x${reduced.toString(16).padStart(64, "0")}` as `0x${string}`;
}

export const EMPTY_OUTPUT_COMMITMENT = REAL_EMPTY_OUTPUT_COMMITMENT;

/**
 * Generate a new random note for a given ETH value using Poseidon2 hashing.
 */
export async function generateNoteAsync(valueWei: bigint, label?: string): Promise<NoteSecret> {
  const privKey = randomFieldBytes32();
  const blinding = randomFieldBytes32();
  const pubkey = await poseidonPubkey(privKey);
  const commitment = await poseidonCommitment(valueWei, pubkey, blinding);
  const nullHash = await poseidonNullifier(privKey, commitment);

  return {
    id: crypto.randomUUID(),
    privKey,
    blinding,
    pubkey,
    commitment,
    nullifierHash: nullHash,
    valueWei,
    spent: false,
    createdAt: Date.now(),
    label,
  };
}

/** Format wei as a human-readable ETH string (e.g. "0.5 ETH") */
export function formatEth(wei: bigint): string {
  const eth = Number(wei) / 1e18;
  return `${eth.toFixed(eth < 1 ? 4 : 2)} ETH`;
}

/** Truncate a hex string for display: "0x1234...abcd" */
export function truncateHex(hex: string, chars = 6): string {
  if (!hex || hex.length <= chars * 2 + 2) return hex || "";
  return `${hex.slice(0, chars + 2)}...${hex.slice(-chars)}`;
}

export type ParsedNoteString = {
  privKey: `0x${string}`;
  blinding: `0x${string}`;
  denomEth?: string;
};

/**
 * Parses a secret note string in the format:
 * tornado-eth-<denom>-<privKey>-<blinding>
 */
export function parseNoteString(noteStr: string): ParsedNoteString | null {
  const trimmed = noteStr.trim();
  if (!trimmed) return null;

  const parts = trimmed.split("-");
  if (parts.length >= 5 && parts[0] === "tornado" && parts[1] === "eth") {
    const denomEth = parts[2];
    const privKey = parts[3] as `0x${string}`;
    const blinding = parts[4] as `0x${string}`;
    if (privKey.startsWith("0x") && blinding.startsWith("0x")) {
      return { privKey, blinding, denomEth };
    }
  }

  if (parts.length === 2 && parts[0].startsWith("0x") && parts[1].startsWith("0x")) {
    return { privKey: parts[0] as `0x${string}`, blinding: parts[1] as `0x${string}` };
  }

  return null;
}
