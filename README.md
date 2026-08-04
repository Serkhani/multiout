# 🌊 zk-Mixer MVP on Scaffold-ETH 2

<h4 align="center">
  Fixed-Denomination (1 ETH) Shielded Pool powered by Noir ZK & Barretenberg UltraHonk
</h4>

zk-Mixer MVP is a fixed-denomination shielded pool on EVM chains. A single ZK circuit and contract pair support two operations on a shielded note: **split** (1 note → 2 new shielded notes, 0.5 ETH each, internal split with no ETH moving on-chain) and **withdraw** (pay an external recipient + optional relayer fee). 

Unlike traditional fixed deposit-and-withdraw mixers, zk-Mixer allows a deposit to be internally split into vouchers claimed independently at different times by different recipients — while maintaining a fixed-denomination anonymity set.

---

## 🏗 Architecture & Spec

```
packages/
  circuits/
    Nargo.toml
    src/main.nr                  # Noir ZK circuit (ownership, Merkle membership, u64 range checks, output commitments)
    scripts/generate_inputs.mjs  # Computes Poseidon2 values & Prover.toml inputs via Barretenberg
  foundry/
    contracts/
      HonkVerifier.sol           # Generated Barretenberg UltraHonk EVM verifier contract
      MerkleTreeWithHistory.sol  # Incremental tree with root history window
      MixerPool.sol              # 1 ETH pool executing ZK proofs & payouts (with ReentrancyGuard)
    script/
      DeployMixerPool.s.sol      # Deployment script exporting ABIs to nextjs
  nextjs/
    app/mixer/
      page.tsx                   # Interactive Mixer UI with wallet, deposit, split & withdraw panels
      utils/poseidon.ts          # Client-side Poseidon2 field arithmetic using @aztec/bb.js
      utils/proofGenerator.ts    # Client-side UltraHonk ZK proof generation via NoirJS + WASM
```

- **Single Fixed Denomination (1 ETH)**: Prevents subset-sum fingerprinting attacks.
- **Circuit Conservation**: Enforces `in_value == out_value_1 + out_value_2 + external_amount + relayer_fee` with Noir `u64` range checks.
- **Nullifier Binding**: Nullifier is bound to `Poseidon2(priv_key, leaf_commitment)` to prevent double-spending even across tree restructurings.
- **Real Proof Verification**: Client-side WASM proof generation (`@noir-lang/noir_js` & `@aztec/bb.js`) verified on-chain by `HonkVerifier.sol`.

---

## ⚙️ Requirements

Before you begin, ensure you have installed:

- [Node.js (>= v20.18.3)](https://nodejs.org/en/download/)
- [Yarn (v1 or v2+)](https://classic.yarnpkg.com/en/docs/install/)
- [Git](https://git-scm.com/downloads)
- *(Optional for circuit modification)* [Nargo (`v1.0.0-beta.3`)](https://noir-lang.org/docs/getting_started/installation) and [Barretenberg (`v0.82.2`)](https://github.com/AztecProtocol/barretenberg)

---

## 🚀 Quickstart — Running Locally

### 1. Install Dependencies

```bash
yarn install
```

### 2. Start Local Anvil Blockchain (Terminal 1)

```bash
yarn chain
```

This starts a local Ethereum test node using Foundry on `http://127.0.0.1:8545`.

### 3. Deploy Contracts to Local Network (Terminal 2)

```bash
yarn deploy --file DeployMixerPool.s.sol
```

This deploys `HonkVerifier` and `MixerPool` to Anvil, saving deployment addresses and ABIs automatically into `packages/nextjs/contracts/deployedContracts.ts`.

### 4. Start Next.js Frontend (Terminal 3)

```bash
yarn start
```

Open `http://localhost:3000/mixer` (or click **🌊 Mixer** in the header).

---

## 🧪 Testing

### Smart Contract & On-Chain ZK Proof Tests

Run the Foundry test suite (includes on-chain EVM verification of real Barretenberg proofs):

```bash
yarn foundry:test
```

### Type Checking

```bash
yarn next:check-types
```

---

## 🛠 Circuit Compilation & Proof Pipeline (Optional)

If you modify `packages/circuits/src/main.nr` and want to re-compile the circuit and generate a new verifier:

```bash
# 1. Install Nargo (v1.0.0-beta.3) & bb (v0.82.2)
curl -L https://raw.githubusercontent.com/noir-lang/noirup/main/install | bash
noirup -v 1.0.0-beta.3

curl -L https://raw.githubusercontent.com/AztecProtocol/barretenberg/master/bbup/install | bash
bbup -v 0.82.2

# 2. Generate inputs & solve witness
cd packages/circuits/scripts && node generate_inputs.mjs
cd packages/circuits && nargo execute

# 3. Generate UltraHonk proof and Solidity Verifier contract
mkdir -p target/vk_keccak
bb write_vk --oracle_hash keccak -b target/voucher_mixer.json -o target/vk_keccak
bb write_solidity_verifier -k target/vk_keccak/vk -o target/HonkVerifier.sol

# 4. Update Solidity contracts
cp target/HonkVerifier.sol ../foundry/contracts/HonkVerifier.sol
```

---

## 🌐 Deploying to Live Networks & Vercel

### Step 1: Deploy Smart Contracts to Live Testnet / Mainnet

1. Configure deployer key in `packages/foundry/.env`:
   ```bash
   # Generate a new deployer address
   yarn generate
   # or import an existing private key
   yarn account:import
   ```
2. Fund your deployer address with native tokens (e.g., Base Sepolia ETH, Sepolia ETH, or Arbitrum Sepolia ETH).
3. Deploy contract to target network:
   ```bash
   yarn deploy --file DeployMixerPool.s.sol --network baseSepolia
   ```
   *(Supported networks: `sepolia`, `baseSepolia`, `arbitrumSepolia`, `optimismSepolia`, `polygon`, `mainnet`, `base`)*

### Step 2: Configure Next.js Target Network

In `packages/nextjs/scaffold.config.ts`, set `targetNetworks`:

```typescript
const scaffoldConfig = {
  targetNetworks: [chains.baseSepolia],
  // ...
} as const;
```

### Step 3: Deploy Frontend to Vercel

#### Method A: Vercel CLI (Quick Deploy)

```bash
yarn vercel:yolo --prod
```

#### Method B: Vercel Dashboard / GitHub Integration

1. Push your repository to GitHub.
2. Log into [Vercel Dashboard](https://vercel.com) and click **Add New Project**.
3. Import your GitHub repository.
4. Set **Root Directory**: `packages/nextjs`
5. Configure Build & Development Settings:
   - **Framework Preset**: Next.js
   - **Build Command**: `yarn build`
   - **Install Command**: `yarn install`
6. Add Environment Variables (optional, in Vercel Project Settings):
   - `NEXT_PUBLIC_ALCHEMY_API_KEY` (your Alchemy API key)
   - `NEXT_PUBLIC_WALLET_CONNECT_PROJECT_ID` (your WalletConnect ID)
7. Click **Deploy**.

---

## 📜 License

MIT License. Built on [Scaffold-ETH 2](https://github.com/scaffold-eth/scaffold-eth-2).