"use client";

import { useState } from "react";
import { useMixerNotes } from "./hooks/useMixerNotes";
import {
  EMPTY_OUTPUT_COMMITMENT,
  type NoteSecret,
  formatEth,
  generateNoteAsync,
  truncateHex,
} from "./utils/noteHelpers";
import { generateMixerProof } from "./utils/proofGenerator";
import type { NextPage } from "next";
import { formatEther, isAddress, parseEther } from "viem";
import { useAccount } from "wagmi";
import { useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";

// ─── Pool Status Panel ────────────────────────────────────────────────────────

function PoolStatus() {
  const { data: lastRoot } = useScaffoldReadContract({
    contractName: "MixerPool",
    functionName: "getLastRoot",
  });

  const { data: nextLeafIndex } = useScaffoldReadContract({
    contractName: "MixerPool",
    functionName: "nextLeafIndex",
  });

  const { data: denomination } = useScaffoldReadContract({
    contractName: "MixerPool",
    functionName: "DENOMINATION",
  });

  return (
    <div className="card bg-base-200 border border-base-300 shadow-lg">
      <div className="card-body gap-3">
        <h2 className="card-title text-primary">
          <span className="inline-block w-2 h-2 rounded-full bg-success animate-pulse mr-2" />
          Pool Status
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="stat bg-base-100 rounded-xl p-4">
            <div className="stat-title text-xs opacity-60">Denomination</div>
            <div className="stat-value text-lg text-accent">
              {denomination ? `${formatEther(denomination)} ETH` : "—"}
            </div>
          </div>
          <div className="stat bg-base-100 rounded-xl p-4">
            <div className="stat-title text-xs opacity-60">Total Deposits</div>
            <div className="stat-value text-lg">{nextLeafIndex?.toString() ?? "—"}</div>
          </div>
          <div className="stat bg-base-100 rounded-xl p-4">
            <div className="stat-title text-xs opacity-60">Latest Root</div>
            <div className="stat-value text-sm font-mono break-all">{lastRoot ? truncateHex(lastRoot, 8) : "—"}</div>
          </div>
        </div>

        <div className="alert alert-success text-xs py-2">
          <span>⚡ Real HonkVerifier mode — Barretenberg UltraHonk ZK proofs & Poseidon2 cryptography.</span>
        </div>
      </div>
    </div>
  );
}

// ─── Note Wallet Panel ────────────────────────────────────────────────────────

type NoteCardProps = {
  note: NoteSecret;
  onDelete: (id: string) => void;
  onMarkSpent: (id: string) => void;
};

function NoteCard({ note, onDelete, onMarkSpent }: NoteCardProps) {
  const [showSecret, setShowSecret] = useState(false);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => notification.success("Copied!"));
  };

  return (
    <div
      className={`card border shadow-sm transition-all ${
        note.spent ? "opacity-50 bg-base-200 border-base-300" : "bg-base-100 border-primary/20"
      }`}
    >
      <div className="card-body p-4 gap-2">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold">{formatEth(note.valueWei)}</span>
            {note.label && <span className="badge badge-ghost text-xs">{note.label}</span>}
            {note.spent && <span className="badge badge-error text-xs">spent</span>}
          </div>
          <div className="flex gap-1">
            <button
              className="btn btn-xs btn-ghost"
              onClick={() => setShowSecret(s => !s)}
              title={showSecret ? "Hide secrets" : "Show secrets"}
            >
              {showSecret ? "🙈 Hide" : "👁 Reveal"}
            </button>
            {!note.spent && (
              <button className="btn btn-xs btn-ghost text-warning" onClick={() => onMarkSpent(note.id)}>
                Mark spent
              </button>
            )}
            <button className="btn btn-xs btn-ghost text-error" onClick={() => onDelete(note.id)}>
              ✕
            </button>
          </div>
        </div>

        <div className="text-xs font-mono opacity-60">Created {new Date(note.createdAt).toLocaleString()}</div>

        {showSecret && (
          <div className="bg-base-300 rounded-lg p-3 flex flex-col gap-2 text-xs font-mono">
            <div className="alert alert-error py-1 text-xs">
              🔐 Keep these private! Anyone with your privKey can spend this note.
            </div>
            {(
              [
                ["Commitment", note.commitment],
                ["NullifierHash", note.nullifierHash],
                ["PrivKey", note.privKey],
                ["Blinding", note.blinding],
                ["Pubkey", note.pubkey],
              ] as [string, string][]
            ).map(([label, value]) => (
              <div key={label} className="flex items-center gap-2">
                <span className="w-28 shrink-0 opacity-60">{label}:</span>
                <span className="break-all opacity-90">{truncateHex(value, 10)}</span>
                <button className="btn btn-xs btn-ghost ml-auto shrink-0" onClick={() => copyToClipboard(value)}>
                  copy
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function NoteWallet({
  notes,
  onDelete,
  onMarkSpent,
}: {
  notes: NoteSecret[];
  onDelete: (id: string) => void;
  onMarkSpent: (id: string) => void;
}) {
  const unspent = notes.filter(n => !n.spent);
  const spent = notes.filter(n => n.spent);

  return (
    <div className="card bg-base-200 border border-base-300 shadow-lg">
      <div className="card-body gap-3">
        <div className="flex items-center justify-between">
          <h2 className="card-title text-primary">🗝 Note Wallet</h2>
          <div className="flex gap-2">
            <span className="badge badge-primary">{unspent.length} unspent</span>
            {spent.length > 0 && <span className="badge badge-ghost">{spent.length} spent</span>}
          </div>
        </div>

        {notes.length === 0 ? (
          <div className="text-center py-8 opacity-50">
            <p className="text-4xl mb-2">📭</p>
            <p className="text-sm">No notes yet. Deposit 1 ETH to generate your first note.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 max-h-80 overflow-y-auto pr-1">
            {unspent.map(note => (
              <NoteCard key={note.id} note={note} onDelete={onDelete} onMarkSpent={onMarkSpent} />
            ))}
            {spent.map(note => (
              <NoteCard key={note.id} note={note} onDelete={onDelete} onMarkSpent={onMarkSpent} />
            ))}
          </div>
        )}

        <div className="text-xs opacity-50">
          Notes are stored in your browser&apos;s localStorage. Clearing browser data will lose unspent notes
          permanently.
        </div>
      </div>
    </div>
  );
}

// ─── Deposit Panel ────────────────────────────────────────────────────────────

function DepositPanel({ onNoteCreated }: { onNoteCreated: (note: NoteSecret) => void }) {
  const [isPending, setIsPending] = useState(false);
  const { address } = useAccount();

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "MixerPool" });

  const handleDeposit = async () => {
    if (!address) {
      notification.error("Connect your wallet first.");
      return;
    }
    setIsPending(true);
    try {
      const note = await generateNoteAsync(parseEther("1"), "deposit");
      await writeContractAsync({
        functionName: "deposit",
        args: [note.commitment],
        value: parseEther("1"),
      });
      onNoteCreated(note);
      notification.success("Deposited! Note saved to your wallet.");
    } catch (err: unknown) {
      notification.error(`Deposit failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="card bg-base-200 border border-base-300 shadow-lg">
      <div className="card-body gap-3">
        <h2 className="card-title text-primary">⬇️ Deposit 1 ETH</h2>
        <p className="text-sm opacity-70">
          Generates a random note (private key + blinding factor) and inserts its commitment into the shielded pool. The
          note is saved to your Note Wallet — keep it safe.
        </p>
        <div className="alert text-xs py-2 bg-base-100">
          <span>
            Fixed denomination: <strong>1 ETH</strong>. Variable amounts are rejected — they break the anonymity set.
          </span>
        </div>
        <button
          id="deposit-btn"
          className={`btn btn-primary w-full ${isPending ? "loading" : ""}`}
          onClick={handleDeposit}
          disabled={isPending || !address}
        >
          {isPending ? "Depositing…" : "Deposit 1 ETH"}
        </button>
        {!address && <p className="text-xs text-warning text-center">Connect wallet to deposit</p>}
      </div>
    </div>
  );
}

// ─── Split Panel ──────────────────────────────────────────────────────────────

function SplitPanel({
  notes,
  onNoteSpent,
  onNotesCreated,
}: {
  notes: NoteSecret[];
  onNoteSpent: (id: string) => void;
  onNotesCreated: (n1: NoteSecret, n2: NoteSecret) => void;
}) {
  const [selectedNoteId, setSelectedNoteId] = useState("");
  const [isPending, setIsPending] = useState(false);

  const { data: lastRoot } = useScaffoldReadContract({
    contractName: "MixerPool",
    functionName: "getLastRoot",
  });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "MixerPool" });

  const unspentNotes = notes.filter(n => !n.spent && n.valueWei === parseEther("1"));
  const selectedNote = unspentNotes.find(n => n.id === selectedNoteId);

  const handleSplit = async () => {
    if (!selectedNote) {
      notification.error("Select a 1 ETH note to split.");
      return;
    }
    if (!lastRoot) {
      notification.error("Could not read pool root. Is the chain running?");
      return;
    }

    setIsPending(true);
    try {
      const out1 = await generateNoteAsync(parseEther("0.5"), "split out 1");
      const out2 = await generateNoteAsync(parseEther("0.5"), "split out 2");

      notification.info("Generating ZK proof client-side (Barretenberg WASM)...");

      const { proof } = await generateMixerProof({
        privKey: selectedNote.privKey,
        inValue: selectedNote.valueWei,
        inBlinding: selectedNote.blinding,
        pathElements: [],
        pathIndex: [],
        outPubkey1: out1.pubkey,
        outBlinding1: out1.blinding,
        outValue1: out1.valueWei,
        outPubkey2: out2.pubkey,
        outBlinding2: out2.blinding,
        outValue2: out2.valueWei,
        root: lastRoot as `0x${string}`,
        nullifierHash: selectedNote.nullifierHash,
        externalRecipient: "0x0000000000000000000000000000000000000000",
        externalAmount: 0n,
        relayerFee: 0n,
        outCommitment1: out1.commitment,
        outCommitment2: out2.commitment,
      });

      await writeContractAsync({
        functionName: "executeProof",
        args: [
          proof,
          lastRoot,
          selectedNote.nullifierHash,
          "0x0000000000000000000000000000000000000000",
          0n,
          out1.commitment,
          out2.commitment,
          "0x0000000000000000000000000000000000000000",
          0n,
        ],
      });

      onNoteSpent(selectedNote.id);
      onNotesCreated(out1, out2);
      setSelectedNoteId("");
      notification.success("Split verified on-chain! Two 0.5 ETH notes saved to your wallet.");
    } catch (err: unknown) {
      notification.error(`Split failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="card bg-base-200 border border-base-300 shadow-lg">
      <div className="card-body gap-3">
        <h2 className="card-title text-primary">✂️ Split Note</h2>
        <p className="text-sm opacity-70">
          Consume one 1 ETH note and create two new 0.5 ETH shielded notes. No ETH leaves the contract. Each output note
          can be withdrawn independently later.
        </p>

        <div className="form-control gap-1">
          <label className="label py-0">
            <span className="label-text text-xs">Select note to split</span>
          </label>
          <select
            id="split-note-select"
            className="select select-bordered select-sm w-full font-mono"
            value={selectedNoteId}
            onChange={e => setSelectedNoteId(e.target.value)}
          >
            <option value="">— choose a 1 ETH note —</option>
            {unspentNotes.map(n => (
              <option key={n.id} value={n.id}>
                {truncateHex(n.nullifierHash, 8)} — {formatEth(n.valueWei)} {n.label ? `(${n.label})` : ""}
              </option>
            ))}
          </select>
        </div>

        {selectedNote && (
          <div className="bg-base-100 rounded-lg p-3 text-xs font-mono opacity-80">
            <div>
              nullifier: <span className="text-accent">{truncateHex(selectedNote.nullifierHash)}</span>
            </div>
            <div>
              root: <span className="text-accent">{lastRoot ? truncateHex(lastRoot) : "loading…"}</span>
            </div>
          </div>
        )}

        <div className="flex gap-2 items-center">
          <div className="flex-1 text-center text-sm bg-primary/10 rounded-lg py-2">
            🔒 0.5 ETH
            <br />
            <span className="text-xs opacity-60">out note 1</span>
          </div>
          <span className="text-xl">+</span>
          <div className="flex-1 text-center text-sm bg-primary/10 rounded-lg py-2">
            🔒 0.5 ETH
            <br />
            <span className="text-xs opacity-60">out note 2</span>
          </div>
        </div>

        <button
          id="split-btn"
          className={`btn btn-secondary w-full ${isPending ? "loading" : ""}`}
          onClick={handleSplit}
          disabled={isPending || !selectedNote}
        >
          {isPending ? "Splitting…" : "Split 1 ETH → 2 × 0.5 ETH"}
        </button>
      </div>
    </div>
  );
}

// ─── Withdraw Panel ───────────────────────────────────────────────────────────

function WithdrawPanel({ notes, onNoteSpent }: { notes: NoteSecret[]; onNoteSpent: (id: string) => void }) {
  const [selectedNoteId, setSelectedNoteId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [relayerAddress, setRelayerAddress] = useState("");
  const [relayerFeeEth, setRelayerFeeEth] = useState("");
  const [isPending, setIsPending] = useState(false);

  const { data: lastRoot } = useScaffoldReadContract({
    contractName: "MixerPool",
    functionName: "getLastRoot",
  });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "MixerPool" });

  const unspentNotes = notes.filter(n => !n.spent);
  const selectedNote = unspentNotes.find(n => n.id === selectedNoteId);

  const handleWithdraw = async () => {
    if (!selectedNote) {
      notification.error("Select a note to withdraw.");
      return;
    }
    if (!isAddress(recipient)) {
      notification.error("Enter a valid recipient address.");
      return;
    }
    if (!lastRoot) {
      notification.error("Could not read pool root. Is the chain running?");
      return;
    }

    let relayerFeeWei = 0n;
    let relayerAddr: `0x${string}` = "0x0000000000000000000000000000000000000000";

    if (relayerFeeEth && Number(relayerFeeEth) > 0) {
      if (!isAddress(relayerAddress)) {
        notification.error("Enter a valid relayer address when specifying a fee.");
        return;
      }
      relayerFeeWei = parseEther(relayerFeeEth);
      relayerAddr = relayerAddress as `0x${string}`;
    }

    const externalAmount = selectedNote.valueWei - relayerFeeWei;
    if (externalAmount <= 0n) {
      notification.error("Relayer fee exceeds note value.");
      return;
    }

    setIsPending(true);
    try {
      notification.info("Generating ZK proof client-side (Barretenberg WASM)...");

      const { proof } = await generateMixerProof({
        privKey: selectedNote.privKey,
        inValue: selectedNote.valueWei,
        inBlinding: selectedNote.blinding,
        pathElements: [],
        pathIndex: [],
        outPubkey1: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outBlinding1: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outValue1: 0n,
        outPubkey2: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outBlinding2: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outValue2: 0n,
        root: lastRoot as `0x${string}`,
        nullifierHash: selectedNote.nullifierHash,
        externalRecipient: recipient as `0x${string}`,
        externalAmount,
        relayerFee: relayerFeeWei,
        outCommitment1: EMPTY_OUTPUT_COMMITMENT,
        outCommitment2: EMPTY_OUTPUT_COMMITMENT,
      });

      await writeContractAsync({
        functionName: "executeProof",
        args: [
          proof,
          lastRoot,
          selectedNote.nullifierHash,
          recipient as `0x${string}`,
          externalAmount,
          EMPTY_OUTPUT_COMMITMENT,
          EMPTY_OUTPUT_COMMITMENT,
          relayerAddr,
          relayerFeeWei,
        ],
      });

      onNoteSpent(selectedNote.id);
      setSelectedNoteId("");
      setRecipient("");
      setRelayerFeeEth("");
      setRelayerAddress("");
      notification.success(
        `Withdrawal verified on-chain! Sent ${formatEth(externalAmount)} to ${truncateHex(recipient)}.`,
      );
    } catch (err: unknown) {
      notification.error(`Withdraw failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="card bg-base-200 border border-base-300 shadow-lg">
      <div className="card-body gap-3">
        <h2 className="card-title text-primary">💸 Withdraw</h2>
        <p className="text-sm opacity-70">
          Consume a shielded note and send ETH to an external address. Optionally pay a relayer fee so the recipient
          doesn&apos;t need to hold ETH for gas.
        </p>

        <div className="form-control gap-1">
          <label className="label py-0">
            <span className="label-text text-xs">Note to spend</span>
          </label>
          <select
            id="withdraw-note-select"
            className="select select-bordered select-sm w-full font-mono"
            value={selectedNoteId}
            onChange={e => setSelectedNoteId(e.target.value)}
          >
            <option value="">— choose a note —</option>
            {unspentNotes.map(n => (
              <option key={n.id} value={n.id}>
                {truncateHex(n.nullifierHash, 8)} — {formatEth(n.valueWei)} {n.label ? `(${n.label})` : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="form-control gap-1">
          <label className="label py-0">
            <span className="label-text text-xs">Recipient address</span>
          </label>
          <input
            id="withdraw-recipient"
            type="text"
            className="input input-bordered input-sm font-mono w-full"
            placeholder="0x..."
            value={recipient}
            onChange={e => setRecipient(e.target.value)}
          />
        </div>

        <div className="collapse collapse-arrow bg-base-100">
          <input type="checkbox" />
          <div className="collapse-title text-xs font-medium py-2 min-h-0">
            Optional: Relayer fee (for gasless withdrawals)
          </div>
          <div className="collapse-content flex flex-col gap-2">
            <input
              id="withdraw-relayer-addr"
              type="text"
              className="input input-bordered input-sm font-mono w-full"
              placeholder="Relayer address (0x...)"
              value={relayerAddress}
              onChange={e => setRelayerAddress(e.target.value)}
            />
            <input
              id="withdraw-relayer-fee"
              type="number"
              className="input input-bordered input-sm w-full"
              placeholder="Relayer fee in ETH (e.g. 0.005)"
              value={relayerFeeEth}
              onChange={e => setRelayerFeeEth(e.target.value)}
              min="0"
              step="0.001"
            />
          </div>
        </div>

        {selectedNote && recipient && (
          <div className="bg-base-100 rounded-lg p-3 text-xs space-y-1 opacity-80">
            <div className="flex justify-between">
              <span>Note value:</span>
              <span className="font-mono">{formatEth(selectedNote.valueWei)}</span>
            </div>
            <div className="flex justify-between">
              <span>Relayer fee:</span>
              <span className="font-mono">{relayerFeeEth ? `${relayerFeeEth} ETH` : "0 ETH"}</span>
            </div>
            <div className="flex justify-between font-bold border-t border-base-300 pt-1">
              <span>Recipient gets:</span>
              <span className="font-mono text-success">
                {relayerFeeEth
                  ? formatEth(selectedNote.valueWei - parseEther(relayerFeeEth || "0"))
                  : formatEth(selectedNote.valueWei)}
              </span>
            </div>
          </div>
        )}

        <button
          id="withdraw-btn"
          className={`btn btn-accent w-full ${isPending ? "loading" : ""}`}
          onClick={handleWithdraw}
          disabled={isPending || !selectedNote || !isAddress(recipient)}
        >
          {isPending ? "Withdrawing…" : "Withdraw"}
        </button>
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

const MixerPage: NextPage = () => {
  const { notes, addNote, markSpent, deleteNote } = useMixerNotes();

  const handleNotesCreated = (n1: NoteSecret, n2: NoteSecret) => {
    addNote(n1);
    addNote(n2);
  };

  return (
    <div className="min-h-screen bg-base-100">
      {/* Hero header */}
      <div className="bg-gradient-to-br from-primary/20 via-base-200 to-secondary/10 border-b border-base-300">
        <div className="max-w-4xl mx-auto px-4 py-12 text-center">
          <div className="inline-flex items-center gap-2 badge badge-success badge-lg mb-4">
            <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
            HonkVerifier · Poseidon2 · Real UltraHonk ZK Proofs
          </div>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight mb-3">
            🌊 zk-Mixer
            <span className="text-primary"> MVP</span>
          </h1>
          <p className="text-base-content/60 text-lg max-w-xl mx-auto">
            Fixed-denomination (1 ETH) shielded pool. Deposit, split into shielded vouchers, and withdraw privately —
            without linking senders to recipients.
          </p>

          <div className="flex flex-wrap justify-center gap-3 mt-6 text-xs">
            {[
              ["🔒", "Fixed 1 ETH denomination"],
              ["✂️", "Split 1 note → 2 vouchers"],
              ["👻", "No link sender↔recipient"],
              ["⚡", "Optional relayer fee"],
            ].map(([icon, label]) => (
              <div
                key={label}
                className="flex items-center gap-1.5 bg-base-100 border border-base-300 rounded-full px-3 py-1"
              >
                <span>{icon}</span>
                <span className="opacity-70">{label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main content */}
      <div className="max-w-4xl mx-auto px-4 py-10 flex flex-col gap-6">
        {/* Pool status */}
        <PoolStatus />

        {/* Note wallet */}
        <NoteWallet notes={notes} onDelete={deleteNote} onMarkSpent={markSpent} />

        {/* Operations — 2-col on md+ */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <DepositPanel onNoteCreated={addNote} />
          <SplitPanel notes={notes} onNoteSpent={markSpent} onNotesCreated={handleNotesCreated} />
        </div>

        <WithdrawPanel notes={notes} onNoteSpent={markSpent} />

        {/* Roadmap / status section */}
        <div className="card bg-base-200 border border-base-300 shadow-lg">
          <div className="card-body gap-3">
            <h2 className="card-title text-sm opacity-70">📍 Real Proof Pipeline Architecture</h2>
            <div className="overflow-x-auto">
              <table className="table table-sm text-xs w-full">
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>What</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["1", "Compile main.nr with Nargo & solve witness", "✅ completed"],
                    ["2", "Generate real HonkVerifier.sol with Barretenberg bb", "✅ completed"],
                    ["3", "Poseidon2 field arithmetic & commitment schemes", "✅ completed"],
                    ["4", "NoirJS + bb.js client-side proof generation", "✅ completed"],
                    ["5", "Deploy HonkVerifier & MixerPool with Poseidon2 constants", "✅ completed"],
                    ["6", "Relayer infrastructure (gasless submissions)", "🔮 future"],
                  ].map(([step, what, status]) => (
                    <tr key={step}>
                      <td className="font-mono">{step}</td>
                      <td className="opacity-80">{what}</td>
                      <td>{status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MixerPage;
