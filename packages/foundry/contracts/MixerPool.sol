// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./IVerifier.sol";
import "./MerkleTreeWithHistory.sol";

/// @notice Fixed-denomination shielded pool.
///
/// A single circuit + contract pair handles two operations on a shielded note:
///   - split    (external_amount == 0): 1 note → up to 2 new shielded notes.
///              No ETH leaves the contract.
///   - withdraw (external_amount  > 0): pay an external address + optional
///              relayer fee. ETH leaves the contract.
///
/// Design invariants (do not break when extending):
///   1. Fixed denomination (1 ETH). Variable deposits destroy the anonymity set.
///   2. Balance conservation enforced in the ZK circuit via u64 types.
///   3. Nullifier binds to the note commitment, not just tree index.
///   4. Split and withdraw are the same circuit/function path.
///   5. emptyOutputCommitment = note_commitment(0,0,0) — unused output slots
///      use this sentinel so the contract skips tree insertion for that slot.
///
/// ⚠️  CURRENT STATUS: MockVerifier mode only.
///     The verifier always returns true. No real ZK proofs are checked.
///     The Merkle tree uses keccak256, not Poseidon2 (hash mismatch documented
///     in MerkleTreeWithHistory.sol). This is a development scaffold only.
contract MixerPool is MerkleTreeWithHistory, ReentrancyGuard {
    uint256 public constant DENOMINATION = 0.001 ether;

    IVerifier public immutable verifier;
    mapping(bytes32 => bool) public nullifierHashes;

    /// @dev commitment of note_commitment(0,0,0) computed with the SAME hash
    ///      the circuit uses. This marks an output slot as "unused, don't
    ///      insert into tree."
    ///      Currently set to keccak256(abi.encode(0, bytes32(0), bytes32(0)))
    ///      matching the keccak placeholder in MerkleTreeWithHistory.
    ///      Recompute with Poseidon2 once hashes are aligned.
    bytes32 public immutable emptyOutputCommitment;

    event Deposit(bytes32 indexed commitment, uint32 leafIndex, uint256 timestamp);
    event Split(bytes32 indexed nullifierHash, bytes32 outCommitment1, bytes32 outCommitment2);
    event Withdrawal(
        bytes32 indexed nullifierHash,
        address indexed to,
        uint256 amount,
        address indexed relayer,
        uint256 relayerFee
    );

    constructor(IVerifier _verifier, bytes32 _emptyOutputCommitment) MerkleTreeWithHistory() {
        verifier = _verifier;
        emptyOutputCommitment = _emptyOutputCommitment;
    }

    /// @notice Deposit exactly 0.001 ETH and insert its note commitment into the tree.
    /// @param commitment Must equal note_commitment(0.001 ETH, pubkey, blinding)
    ///        computed off-chain with the circuit's hash function (Poseidon2).
    ///        Currently accepts any bytes32 because the Merkle tree uses
    ///        keccak placeholder hashing — matching commitment is caller's
    ///        responsibility until hashes are aligned.
    function deposit(bytes32 commitment) external payable {
        require(msg.value == DENOMINATION, "must deposit exactly 0.001 ETH");
        uint32 leafIndex = _insert(commitment);
        emit Deposit(commitment, leafIndex, block.timestamp);
    }

    /// @notice Consume one shielded note and either split it into new shielded
    ///         notes (externalAmount == 0) or withdraw to an external address.
    ///
    /// @param proof          ZK proof bytes. Ignored by MockVerifier (always true).
    /// @param root           Merkle root the proof was generated against.
    ///                       Must be in the root history window.
    /// @param nullifierHash  Hash binding priv_key + leaf; prevents double-spend.
    /// @param externalRecipient  Recipient address (address(0) for pure split).
    /// @param externalAmount     Wei to send externally (0 for pure split).
    /// @param outCommitment1     New shielded output 1 commitment.
    /// @param outCommitment2     New shielded output 2 commitment.
    /// @param relayer            Address that submitted this tx (for fee).
    /// @param relayerFee         Wei fee paid to relayer (0 for self-paid gas).
    function executeProof(
        bytes calldata proof,
        bytes32 root,
        bytes32 nullifierHash,
        address payable externalRecipient,
        uint256 externalAmount,
        bytes32 outCommitment1,
        bytes32 outCommitment2,
        address payable relayer,
        uint256 relayerFee
    ) external nonReentrant {
        require(!nullifierHashes[nullifierHash], "note already spent");
        require(isKnownRoot(root), "unknown merkle root");
        require(externalAmount + relayerFee <= DENOMINATION, "amounts exceed denomination");

        // Build the public inputs array in the order the circuit declares
        // its public outputs: root, nullifier_hash, external_recipient,
        // external_amount, relayer_fee, out_commitment_1, out_commitment_2.
        bytes32[] memory publicInputs = new bytes32[](7);
        publicInputs[0] = root;
        publicInputs[1] = nullifierHash;
        publicInputs[2] = bytes32(uint256(uint160(address(externalRecipient))));
        publicInputs[3] = bytes32(externalAmount);
        publicInputs[4] = bytes32(relayerFee);
        publicInputs[5] = outCommitment1;
        publicInputs[6] = outCommitment2;

        require(verifier.verify(proof, publicInputs), "invalid proof");

        // Mark nullifier as spent before any external calls (checks-effects-interactions).
        nullifierHashes[nullifierHash] = true;

        // Insert whichever output slots are actually used.
        if (outCommitment1 != emptyOutputCommitment) {
            _insert(outCommitment1);
        }
        if (outCommitment2 != emptyOutputCommitment) {
            _insert(outCommitment2);
        }

        // External ETH transfers — guarded by ReentrancyGuard and CEI pattern.
        if (externalAmount > 0) {
            require(externalRecipient != address(0), "recipient required for withdrawal");
            (bool sentUser,) = externalRecipient.call{ value: externalAmount }("");
            require(sentUser, "payout to recipient failed");
        }

        if (relayerFee > 0) {
            require(relayer != address(0), "relayer address required");
            (bool sentRelayer,) = relayer.call{ value: relayerFee }("");
            require(sentRelayer, "payout to relayer failed");
        }

        emit Split(nullifierHash, outCommitment1, outCommitment2);
        if (externalAmount > 0) {
            emit Withdrawal(nullifierHash, externalRecipient, externalAmount, relayer, relayerFee);
        }
    }

    receive() external payable {}
}
