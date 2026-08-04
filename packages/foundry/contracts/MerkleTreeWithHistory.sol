// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @notice Minimal incremental Merkle tree with a root history window.
/// Same pattern as Tornado Cash: a withdrawal proof generated against a
/// slightly-stale root (because someone else deposited in between) still
/// verifies against any of the last ROOT_HISTORY_SIZE roots.
///
/// ⚠️  HASH MISMATCH — MVP PLACEHOLDER:
///     This contract uses keccak256 for speed/simplicity so you can test
///     contract mechanics and the frontend flow independently of the circuit.
///     The Noir circuit uses Poseidon2. These MUST use the same hash function
///     before end-to-end proof verification works.
///
///     To fix: replace `_hashLeftRight` with a Poseidon2 Solidity
///     implementation (e.g. iden3/poseidon-solidity or a Noir-compatible
///     generated hasher) once you move past MockVerifier testing.
///     Also recompute `zeros()` using the Poseidon2 zero-value constant.
///
/// @dev `_insert` uses the Tornado Cash incremental-insert pattern:
///      store one filled-subtree cache entry per level (left sibling when
///      the current level index is odd), hash upward to the root.
///      Note: the simplified sibling tracking here should be validated
///      against a reference implementation before using with real funds.
contract MerkleTreeWithHistory {
    uint32 public constant TREE_DEPTH = 20;
    uint32 public constant ROOT_HISTORY_SIZE = 100;

    mapping(uint256 => bytes32) public roots;
    uint32 public currentRootIndex = 0;
    uint32 public nextLeafIndex = 0;

    bytes32[TREE_DEPTH] public filledSubtrees;

    /// @dev Zero value used for empty leaf slots. Must match the circuit's
    ///      zero-leaf constant (after replacing hash to Poseidon2).
    bytes32 public constant ZERO_VALUE = bytes32(0);

    constructor() {
        bytes32 currentZero = ZERO_VALUE;
        for (uint32 i = 0; i < TREE_DEPTH; i++) {
            filledSubtrees[i] = currentZero;
            currentZero = _hashLeftRight(currentZero, currentZero);
        }
        roots[0] = currentZero;
    }

    /// @dev PLACEHOLDER: replace with Poseidon2 to match the circuit.
    function _hashLeftRight(bytes32 left, bytes32 right) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(left, right));
    }

    function _insert(bytes32 leaf) internal returns (uint32 insertedIndex) {
        uint32 idx = nextLeafIndex;
        require(idx != uint32(2 ** TREE_DEPTH), "Merkle tree is full");

        uint32 currentIndex = idx;
        bytes32 currentLevelHash = leaf;
        bytes32 left;
        bytes32 right;

        for (uint32 i = 0; i < TREE_DEPTH; i++) {
            if (currentIndex % 2 == 0) {
                // Current node is a left child — cache it, use zero for right sibling.
                left = currentLevelHash;
                right = ZERO_VALUE;
                filledSubtrees[i] = currentLevelHash;
            } else {
                // Current node is a right child — use cached left sibling.
                left = filledSubtrees[i];
                right = currentLevelHash;
            }
            currentLevelHash = _hashLeftRight(left, right);
            currentIndex /= 2;
        }

        currentRootIndex = (currentRootIndex + 1) % ROOT_HISTORY_SIZE;
        roots[currentRootIndex] = currentLevelHash;
        nextLeafIndex = idx + 1;
        return idx;
    }

    /// @notice Returns true if `_root` is in the recent root history.
    function isKnownRoot(bytes32 _root) public view returns (bool) {
        if (_root == 0) return false;
        uint32 i = currentRootIndex;
        for (uint32 count = 0; count < ROOT_HISTORY_SIZE; count++) {
            if (_root == roots[i]) return true;
            if (i == 0) i = ROOT_HISTORY_SIZE;
            i--;
        }
        return false;
    }

    function getLastRoot() public view returns (bytes32) {
        return roots[currentRootIndex];
    }
}
