// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./DeployHelpers.s.sol";
import "../contracts/HonkVerifier.sol";
import "../contracts/MixerPool.sol";
import "../contracts/IVerifier.sol";

/**
 * @notice Deploy script for the zk-Mixer shielded pool with real ZK verification.
 *
 * Deploys:
 *   1. HonkVerifier — real Barretenberg UltraHonk verifier generated from:
 *        nargo compile
 *        bb write_vk --oracle_hash keccak -b target/voucher_mixer.json -o target/vk_keccak
 *        bb write_solidity_verifier -k target/vk_keccak/vk -o target/HonkVerifier.sol
 *   2. MixerPool — 1 ETH fixed-denomination shielded pool.
 *
 * emptyOutputCommitment = Poseidon2(0, 0, 0) = 0x2a5de47ed300af27b706aaa14762fc468f5cfc16cd8116eb6b09b0f2643ca2b9
 * Computed by packages/circuits/scripts/generate_inputs.mjs using Barretenberg.
 *
 * NOTE: The Merkle tree still uses keccak256 as the hash function.
 * On-chain Poseidon2 (Phase 2) is tracked in MerkleTreeWithHistory.sol comments.
 *
 * Usage:
 *   yarn deploy --file DeployMixerPool.s.sol              # local anvil
 *   yarn deploy --file DeployMixerPool.s.sol --network baseSepolia
 */
contract DeployMixerPool is ScaffoldETHDeploy {
    function run() external ScaffoldEthDeployerRunner {
        // Step 1: Deploy the real HonkVerifier generated from the circuit.
        HonkVerifier honkVerifier = new HonkVerifier();

        // Step 2: emptyOutputCommitment = noteCommitment(0, 0, 0) = Poseidon2(0, 0, 0)
        // Value computed by generate_inputs.mjs using Barretenberg.
        // IMPORTANT: This must match the circuit's Poseidon2(0, 0, 0) exactly.
        bytes32 emptyOutputCommitment = 0x2a5de47ed300af27b706aaa14762fc468f5cfc16cd8116eb6b09b0f2643ca2b9;

        // Step 3: Deploy MixerPool with the real verifier.
        MixerPool mixerPool = new MixerPool(IVerifier(address(honkVerifier)), emptyOutputCommitment);

        // Register for SE-2's ABI/address auto-export to packages/nextjs.
        deployments.push(Deployment({ name: "HonkVerifier", addr: address(honkVerifier) }));
        deployments.push(Deployment({ name: "MixerPool", addr: address(mixerPool) }));

        console.log("HonkVerifier deployed at:", address(honkVerifier));
        console.log("MixerPool deployed at:", address(mixerPool));
        console.log("emptyOutputCommitment:", vm.toString(emptyOutputCommitment));
    }
}
