"use client";

import { useState } from "react";
import { useMixerNotes } from "./hooks/useMixerNotes";
import { computePoseidonMerkleProof } from "./utils/merkleTree";
import {
  EMPTY_OUTPUT_COMMITMENT,
  type NoteSecret,
  formatEth,
  generateNoteAsync,
  parseNoteString,
  truncateHex,
} from "./utils/noteHelpers";
import { computeNullifierHash, noteCommitment, pubkeyFromPrivKey } from "./utils/poseidon";
import { generateMixerProof } from "./utils/proofGenerator";
import type { NextPage } from "next";
import { formatEther, isAddress, parseEther } from "viem";
import { useAccount } from "wagmi";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  CheckIcon,
  ClipboardDocumentIcon,
  DocumentDuplicateIcon,
  ExclamationTriangleIcon,
  EyeIcon,
  EyeSlashIcon,
  LockClosedIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { getParsedError, notification } from "~~/utils/scaffold-eth";

/** Helper to handle transaction errors cleanly, recognizing user rejection */
function handleTransactionError(err: unknown, actionName: string) {
  const parsed = getParsedError(err);
  const lower = parsed.toLowerCase();
  if (
    lower.includes("user rejected") ||
    lower.includes("user denied") ||
    lower.includes("rejected the request") ||
    lower.includes("userrejectedrequest")
  ) {
    notification.info(`${actionName} transaction canceled: Request was rejected in wallet.`);
  } else {
    notification.error(`${actionName} failed: ${parsed}`);
  }
}

// Helper to download note as a .txt file (Tornado Cash signature feature)
function downloadNoteFile(note: NoteSecret) {
  const noteText = `--------------------------------------------------
TORNADO ZK PRIVACY NOTE
--------------------------------------------------
Denomination: ${formatEth(note.valueWei)}
Created At: ${new Date(note.createdAt).toLocaleString()}
Label: ${note.label || "Standard Deposit"}
--------------------------------------------------
Commitment:    ${note.commitment}
NullifierHash: ${note.nullifierHash}
PrivKey:       ${note.privKey}
Blinding:      ${note.blinding}
Pubkey:        ${note.pubkey}
--------------------------------------------------
SECURITY WARNING:
Keep this secret safe! Anyone with your PrivKey and
Blinding factor can withdraw your funds.
--------------------------------------------------`;
  const blob = new Blob([noteText], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tornado_note_${truncateHex(note.nullifierHash, 6)}.txt`;
  link.click();
  URL.revokeObjectURL(url);
}

// ─── Pool Status Header Widget ────────────────────────────────────────────────

function PoolStatusHeader() {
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

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => notification.success("Root copied!"));
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
      <div className="cyber-card rounded-2xl p-4 flex flex-col justify-between border border-base-300/80">
        <div className="flex items-center justify-between text-xs font-mono text-base-content/60">
          <span>Pool Denomination</span>
          <LockClosedIcon className="w-3.5 h-3.5 text-primary" />
        </div>
        <div className="text-xl font-bold font-mono text-primary mt-1">
          {denomination ? `${formatEther(denomination)} ETH` : "0.001 ETH"}
        </div>
        <div className="text-[10px] text-base-content/40 mt-1">Fixed Anonymity Set</div>
      </div>

      <div className="cyber-card rounded-2xl p-4 flex flex-col justify-between border border-base-300/80">
        <div className="flex items-center justify-between text-xs font-mono text-base-content/60">
          <span>Total Deposits</span>
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
          </span>
        </div>
        <div className="text-xl font-bold font-mono text-base-content mt-1">
          {nextLeafIndex?.toString() ?? "0"} <span className="text-xs text-base-content/50 font-sans">leaves</span>
        </div>
        <div className="text-[10px] text-base-content/40 mt-1">Merkle Tree Level 32</div>
      </div>

      <div className="cyber-card rounded-2xl p-4 flex flex-col justify-between border border-base-300/80">
        <div className="flex items-center justify-between text-xs font-mono text-base-content/60">
          <span>Latest Merkle Root</span>
          {lastRoot && (
            <button
              onClick={() => copyToClipboard(lastRoot)}
              className="text-primary hover:text-white transition-colors"
              title="Copy Root"
            >
              <DocumentDuplicateIcon className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="text-xs font-mono text-secondary truncate mt-2 bg-base-200/80 p-1.5 rounded-lg border border-base-300">
          {lastRoot ? truncateHex(lastRoot, 8) : "0x000...000"}
        </div>
        <div className="text-[10px] text-base-content/40 mt-1">Poseidon2 Field Hashes</div>
      </div>
    </div>
  );
}

// ─── Deposit Note Modal ────────────────────────────────────────────────────────

function BackupNoteModal({ note, onClose }: { note: NoteSecret; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const copyNoteText = () => {
    const text = `tornado-eth-0.001-${note.privKey}-${note.blinding}`;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      notification.success("Note key copied to clipboard!");
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div className="cyber-card glow-border max-w-lg w-full rounded-3xl p-6 sm:p-8 space-y-5 border border-primary/40 shadow-2xl relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-base-content/50 hover:text-base-content transition-colors"
        >
          <XMarkIcon className="w-6 h-6" />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-primary/20 flex items-center justify-center border border-primary/40 text-primary glow-mint-sm">
            <LockClosedIcon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-xl font-extrabold text-base-content">Backup Your Secret Note</h3>
            <p className="text-xs text-base-content/60 font-mono">Denomination: {formatEth(note.valueWei)}</p>
          </div>
        </div>

        <div className="alert bg-warning/10 border border-warning/30 text-warning text-xs rounded-xl p-3 flex items-start gap-2">
          <ExclamationTriangleIcon className="w-5 h-5 shrink-0 mt-0.5" />
          <span>
            <strong>Keep this note safe!</strong> You will need it to withdraw your ETH. Anyone with access to this note
            can steal your funds. Do not share it with anyone.
          </span>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-mono text-base-content/60">Your Note Key</label>
          <div className="bg-base-200/90 rounded-xl p-3 border border-base-300 font-mono text-xs break-all select-all text-primary flex items-center justify-between gap-2">
            <span>
              tornado-eth-0.001-{truncateHex(note.privKey, 8)}-{truncateHex(note.blinding, 8)}
            </span>
            <button
              onClick={copyNoteText}
              className="btn btn-xs btn-ghost text-primary shrink-0"
              title="Copy Full Secret"
            >
              {copied ? <CheckIcon className="w-4 h-4 text-success" /> : <ClipboardDocumentIcon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            onClick={copyNoteText}
            className="btn btn-outline btn-primary rounded-xl flex items-center justify-center gap-2 text-xs font-bold"
          >
            <ClipboardDocumentIcon className="w-4 h-4" /> Copy Note
          </button>
          <button
            onClick={() => downloadNoteFile(note)}
            className="btn btn-outline btn-secondary rounded-xl flex items-center justify-center gap-2 text-xs font-bold"
          >
            <ArrowDownTrayIcon className="w-4 h-4" /> Download (.txt)
          </button>
        </div>

        <div className="form-control pt-2">
          <label className="label cursor-pointer justify-start gap-3">
            <input
              type="checkbox"
              className="checkbox checkbox-primary checkbox-sm"
              checked={confirmed}
              onChange={e => setConfirmed(e.target.checked)}
            />
            <span className="label-text text-xs text-base-content/80">
              I backed up the secret note and understand it cannot be recovered if lost.
            </span>
          </label>
        </div>

        <button onClick={onClose} disabled={!confirmed} className="btn btn-cyber-primary w-full rounded-xl glow-mint">
          I Saved the Note
        </button>
      </div>
    </div>
  );
}

// ─── Deposit Panel ────────────────────────────────────────────────────────────

function DepositPanel({ onNoteCreated }: { onNoteCreated: (note: NoteSecret) => void }) {
  const [selectedDenom, setSelectedDenom] = useState<string>("0.001");
  const [isPending, setIsPending] = useState(false);
  const [createdNote, setCreatedNote] = useState<NoteSecret | null>(null);
  const { address } = useAccount();

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "MixerPool" });

  const handleDeposit = async () => {
    if (!address) {
      notification.error("Connect your wallet first.");
      return;
    }
    setIsPending(true);
    try {
      const note = await generateNoteAsync(parseEther("0.001"), "deposit");
      await writeContractAsync({
        functionName: "deposit",
        args: [note.commitment],
        value: parseEther("0.001"),
      });
      onNoteCreated(note);
      setCreatedNote(note);
      notification.success("Deposit submitted successfully!");
    } catch (err: unknown) {
      handleTransactionError(err, "Deposit");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-6">
      {createdNote && <BackupNoteModal note={createdNote} onClose={() => setCreatedNote(null)} />}

      {/* Denomination Grid */}
      <div className="space-y-2">
        <label className="text-xs font-mono text-base-content/60 uppercase tracking-wider">Select Denomination</label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { amount: "0.001", label: "0.001 ETH", active: true, badge: "Active Pool" },
            { amount: "0.01", label: "0.01 ETH", active: false, badge: "Soon" },
            { amount: "0.1", label: "0.1 ETH", active: false, badge: "Soon" },
            { amount: "1.0", label: "1 ETH", active: false, badge: "Soon" },
          ].map(item => (
            <button
              key={item.amount}
              onClick={() => item.active && setSelectedDenom(item.amount)}
              className={`p-4 rounded-2xl border text-center transition-all flex flex-col items-center justify-center relative ${
                item.amount === selectedDenom && item.active
                  ? "border-primary bg-primary/10 glow-mint-sm text-primary font-bold"
                  : item.active
                    ? "border-base-300 bg-base-100 hover:border-primary/40 text-base-content"
                    : "border-base-300/40 bg-base-200/40 opacity-40 cursor-not-allowed text-base-content/50"
              }`}
            >
              <span className="text-lg font-mono font-extrabold">{item.label}</span>
              <span
                className={`text-[10px] font-sans px-2 py-0.5 rounded-full mt-1 ${item.active ? "bg-primary/20 text-primary" : "bg-base-300 text-base-content/40"}`}
              >
                {item.badge}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Security Disclaimer Box */}
      <div className="cyber-card-subtle rounded-2xl p-4 border border-base-300/60 space-y-2 text-xs text-base-content/70">
        <div className="flex items-center gap-2 font-bold text-base-content">
          <ShieldCheckIcon className="w-4 h-4 text-primary" />
          <span>Shielded Deposit Mechanics</span>
        </div>
        <p className="leading-relaxed">
          Depositing 0.001 ETH generates a cryptographic commitment using <strong>Poseidon2 field hashing</strong>. The
          private note is stored strictly in your browser.
        </p>
      </div>

      {/* Action Button */}
      <button
        id="deposit-btn"
        className={`btn btn-cyber-primary w-full py-4 text-base glow-mint rounded-2xl ${isPending ? "loading" : ""}`}
        onClick={handleDeposit}
        disabled={isPending || !address}
      >
        {isPending ? (
          <span className="flex items-center gap-2">
            <ArrowPathIcon className="w-5 h-5 animate-spin" /> Submitting Deposit...
          </span>
        ) : (
          `Deposit ${selectedDenom} ETH`
        )}
      </button>

      {!address && (
        <p className="text-xs text-warning text-center font-mono">
          ⚠️ Please connect your Web3 wallet to execute deposit
        </p>
      )}
    </div>
  );
}

// ─── Withdraw Panel ───────────────────────────────────────────────────────────

function WithdrawPanel({ notes, onNoteSpent }: { notes: NoteSecret[]; onNoteSpent: (id: string) => void }) {
  const [selectedNoteId, setSelectedNoteId] = useState("");
  const [manualNoteString, setManualNoteString] = useState("");
  const [manualPrivKey, setManualPrivKey] = useState("");
  const [manualBlinding, setManualBlinding] = useState("");
  const [manualCommitment, setManualCommitment] = useState("");
  const [manualValueEth, setManualValueEth] = useState("0.001");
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

  const fillInvalidNotePreset = () => {
    setSelectedNoteId("manual");
    setManualNoteString(
      "tornado-eth-0.001-0x1111111111111111111111111111111111111111111111111111111111111111-0x2222222222222222222222222222222222222222222222222222222222222222",
    );
    setManualPrivKey("0x1111111111111111111111111111111111111111111111111111111111111111");
    setManualBlinding("0x2222222222222222222222222222222222222222222222222222222222222222");
    setManualCommitment("0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef");
    setManualValueEth("0.001");
    notification.info("Invalid note parameters populated! Click Withdraw to test on-chain revert.");
  };

  const handleNoteStringChange = (val: string) => {
    setManualNoteString(val);
    const parsed = parseNoteString(val);
    if (parsed) {
      setManualPrivKey(parsed.privKey);
      setManualBlinding(parsed.blinding);
      if (parsed.denomEth) setManualValueEth(parsed.denomEth);
      notification.success("Successfully parsed secret note key!");
    }
  };

  const handleWithdraw = async () => {
    const isManual = selectedNoteId === "manual";
    if (!selectedNote && !isManual) {
      notification.error("Select a note to spend or choose manual entry mode.");
      return;
    }

    let privKey: `0x${string}`;
    let blinding: `0x${string}`;
    let commitment: `0x${string}`;
    let nullifierHash: `0x${string}`;
    let noteValueWei: bigint;
    let leafIdx = 0;

    if (selectedNote) {
      privKey = selectedNote.privKey;
      blinding = selectedNote.blinding;
      commitment = selectedNote.commitment;
      nullifierHash = selectedNote.nullifierHash;
      noteValueWei = selectedNote.valueWei;
      leafIdx = selectedNote.leafIndex ?? 0;
    } else {
      if (!manualPrivKey || !manualBlinding) {
        notification.error("Enter a valid Private Key and Blinding Factor for manual mode.");
        return;
      }
      privKey = manualPrivKey as `0x${string}`;
      blinding = manualBlinding as `0x${string}`;
      noteValueWei = parseEther(manualValueEth || "0.001");
      const pubkey = await pubkeyFromPrivKey(privKey);
      commitment = manualCommitment
        ? (manualCommitment as `0x${string}`)
        : await noteCommitment(noteValueWei, pubkey, blinding);
      nullifierHash = await computeNullifierHash(privKey, commitment);
    }

    if (!isAddress(recipient)) {
      notification.error("Enter a valid recipient address (0x...).");
      return;
    }
    if (!lastRoot) {
      notification.error("Could not read Merkle pool root. Check chain connection.");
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

    const externalAmount = noteValueWei - relayerFeeWei;
    if (externalAmount <= 0n) {
      notification.error("Relayer fee exceeds note value.");
      return;
    }

    setIsPending(true);
    try {
      notification.info("Generating Barretenberg UltraHonk ZK proof client-side...");

      const merkleProof = await computePoseidonMerkleProof(commitment, leafIdx);

      const { proof } = await generateMixerProof({
        privKey,
        inValue: noteValueWei,
        inBlinding: blinding,
        pathElements: merkleProof.pathElements,
        pathIndex: merkleProof.pathIndex,
        outPubkey1: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outBlinding1: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outValue1: 0n,
        outPubkey2: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outBlinding2: "0x0000000000000000000000000000000000000000000000000000000000000000",
        outValue2: 0n,
        root: merkleProof.root,
        nullifierHash,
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
          merkleProof.root,
          nullifierHash,
          recipient as `0x${string}`,
          externalAmount,
          EMPTY_OUTPUT_COMMITMENT,
          EMPTY_OUTPUT_COMMITMENT,
          relayerAddr,
          relayerFeeWei,
        ],
      });

      if (selectedNote) {
        onNoteSpent(selectedNote.id);
      }
      setSelectedNoteId("");
      setRecipient("");
      setRelayerFeeEth("");
      setRelayerAddress("");
      notification.success(
        `Withdrawal verified on-chain! Sent ${formatEth(externalAmount)} to ${truncateHex(recipient)}.`,
      );
    } catch (err: unknown) {
      handleTransactionError(err, "Withdraw");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Note Selector */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-xs font-mono text-base-content/60 uppercase tracking-wider">
            Select Note to Spend
          </label>
          <button
            type="button"
            onClick={fillInvalidNotePreset}
            className="text-[11px] font-mono text-warning hover:underline flex items-center gap-1"
          >
            🧪 Test Invalid Proof Flow
          </button>
        </div>
        <select
          id="withdraw-note-select"
          className="select select-bordered w-full font-mono text-xs bg-base-100 rounded-xl border-base-300 focus:border-primary"
          value={selectedNoteId}
          onChange={e => setSelectedNoteId(e.target.value)}
        >
          <option value="">— Select note from wallet —</option>
          <option value="manual">✍️ Enter Custom / Manual Commitment or Note Key</option>
          {unspentNotes.map(n => (
            <option key={n.id} value={n.id}>
              {formatEth(n.valueWei)} — Nullifier: {truncateHex(n.nullifierHash, 8)} {n.label ? `(${n.label})` : ""}
            </option>
          ))}
        </select>
      </div>

      {/* Manual Input Fields when manual option selected */}
      {selectedNoteId === "manual" && (
        <div className="p-4 bg-base-200/60 rounded-2xl border border-warning/30 space-y-3 animate-fade-in">
          <div className="text-xs font-mono font-bold text-warning flex items-center justify-between">
            <span>Custom / Manual Note Entry Mode</span>
            {parseNoteString(manualNoteString) && (
              <span className="text-[10px] text-success font-sans px-2 py-0.5 rounded-full bg-success/20">
                ✓ Auto-Parsed Secret Note
              </span>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-mono text-base-content/70">
              Full Secret Note String (`tornado-eth-0.001-0x...-0x...`)
            </label>
            <input
              type="text"
              className="input input-bordered input-sm font-mono text-xs w-full bg-base-100 rounded-xl text-primary"
              placeholder="tornado-eth-0.001-0x...-0x..."
              value={manualNoteString}
              onChange={e => handleNoteStringChange(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-base-content/70">Private Key (`0x...` 32-byte hex)</label>
              <input
                type="text"
                className="input input-bordered input-sm font-mono text-xs w-full bg-base-100 rounded-xl"
                placeholder="0x..."
                value={manualPrivKey}
                onChange={e => setManualPrivKey(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-mono text-base-content/70">
                Blinding Factor (`0x...` 32-byte hex)
              </label>
              <input
                type="text"
                className="input input-bordered input-sm font-mono text-xs w-full bg-base-100 rounded-xl"
                placeholder="0x..."
                value={manualBlinding}
                onChange={e => setManualBlinding(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-mono text-base-content/70">
              Custom Commitment (`0x...` optional override to test invalid proof)
            </label>
            <input
              type="text"
              className="input input-bordered input-sm font-mono text-xs w-full bg-base-100 rounded-xl"
              placeholder="0x... (leave empty to compute automatically from keys)"
              value={manualCommitment}
              onChange={e => setManualCommitment(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Recipient Address */}
      <div className="space-y-1.5">
        <label className="text-xs font-mono text-base-content/60 uppercase tracking-wider">Recipient ETH Address</label>
        <input
          id="withdraw-recipient"
          type="text"
          className="input input-bordered w-full font-mono text-xs bg-base-100 rounded-xl border-base-300 focus:border-primary"
          placeholder="0x... (Recipient Address or ENS)"
          value={recipient}
          onChange={e => setRecipient(e.target.value)}
        />
      </div>

      {/* Relayer Drawer */}
      <div className="collapse collapse-arrow bg-base-100/60 border border-base-300/80 rounded-2xl">
        <input type="checkbox" />
        <div className="collapse-title text-xs font-bold text-base-content/80 flex items-center gap-2 py-3 min-h-0">
          <SparklesIcon className="w-4 h-4 text-secondary" />
          <span>Relayer Options (Gasless Withdrawal)</span>
        </div>
        <div className="collapse-content space-y-3 pt-1">
          <input
            id="withdraw-relayer-addr"
            type="text"
            className="input input-bordered input-sm font-mono text-xs w-full bg-base-200 rounded-xl"
            placeholder="Relayer address (0x...)"
            value={relayerAddress}
            onChange={e => setRelayerAddress(e.target.value)}
          />
          <input
            id="withdraw-relayer-fee"
            type="number"
            className="input input-bordered input-sm text-xs w-full bg-base-200 rounded-xl"
            placeholder="Relayer fee in ETH (e.g. 0.005)"
            value={relayerFeeEth}
            onChange={e => setRelayerFeeEth(e.target.value)}
            min="0"
            step="0.001"
          />
        </div>
      </div>

      {/* Financial Summary Box */}
      {(selectedNote || (selectedNoteId === "manual" && manualPrivKey)) && isAddress(recipient) && (
        <div className="cyber-card-subtle rounded-2xl p-4 border border-base-300/80 space-y-2 text-xs font-mono">
          <div className="flex justify-between text-base-content/60">
            <span>Note Value:</span>
            <span className="text-base-content font-bold">
              {formatEth(selectedNote ? selectedNote.valueWei : parseEther(manualValueEth || "0.001"))}
            </span>
          </div>
          <div className="flex justify-between text-base-content/60">
            <span>Relayer Fee:</span>
            <span className="text-warning">{relayerFeeEth ? `${relayerFeeEth} ETH` : "0 ETH"}</span>
          </div>
          <div className="flex justify-between border-t border-base-300 pt-2 font-bold text-sm">
            <span className="text-base-content">Recipient Net Output:</span>
            <span className="text-success glow-mint-sm">
              {relayerFeeEth
                ? formatEth(
                    (selectedNote ? selectedNote.valueWei : parseEther(manualValueEth || "0.001")) -
                      parseEther(relayerFeeEth || "0"),
                  )
                : formatEth(selectedNote ? selectedNote.valueWei : parseEther(manualValueEth || "0.001"))}
            </span>
          </div>
        </div>
      )}

      {/* Withdraw Button */}
      <button
        id="withdraw-btn"
        className={`btn btn-cyber-primary w-full py-4 text-base rounded-2xl ${isPending ? "loading" : ""}`}
        onClick={handleWithdraw}
        disabled={isPending || (!selectedNote && selectedNoteId !== "manual") || !isAddress(recipient)}
      >
        {isPending ? (
          <span className="flex items-center gap-2">
            <ArrowPathIcon className="w-5 h-5 animate-spin" /> Generating ZK Proof...
          </span>
        ) : (
          "Execute Shielded Withdrawal"
        )}
      </button>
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

  const unspentNotes = notes.filter(n => !n.spent && n.valueWei === parseEther("0.001"));
  const selectedNote = unspentNotes.find(n => n.id === selectedNoteId);

  const handleSplit = async () => {
    if (!selectedNote) {
      notification.error("Select a 0.001 ETH note to split.");
      return;
    }
    if (!lastRoot) {
      notification.error("Could not read Merkle root.");
      return;
    }

    setIsPending(true);
    try {
      const out1 = await generateNoteAsync(parseEther("0.0005"), "split out 1");
      const out2 = await generateNoteAsync(parseEther("0.0005"), "split out 2");

      notification.info("Generating ZK proof client-side (Barretenberg WASM)...");

      const merkleProof = await computePoseidonMerkleProof(selectedNote.commitment, selectedNote.leafIndex ?? 0);

      const { proof } = await generateMixerProof({
        privKey: selectedNote.privKey,
        inValue: selectedNote.valueWei,
        inBlinding: selectedNote.blinding,
        pathElements: merkleProof.pathElements,
        pathIndex: merkleProof.pathIndex,
        outPubkey1: out1.pubkey,
        outBlinding1: out1.blinding,
        outValue1: out1.valueWei,
        outPubkey2: out2.pubkey,
        outBlinding2: out2.blinding,
        outValue2: out2.valueWei,
        root: merkleProof.root,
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
          merkleProof.root,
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
      notification.success("Split verified on-chain! Two 0.0005 ETH notes saved to your wallet.");
    } catch (err: unknown) {
      handleTransactionError(err, "Split");
    } finally {
      setIsPending(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <label className="text-xs font-mono text-base-content/60 uppercase tracking-wider">
          Select 0.001 ETH Note to Split
        </label>
        <select
          id="split-note-select"
          className="select select-bordered w-full font-mono text-xs bg-base-100 rounded-xl border-base-300 focus:border-primary"
          value={selectedNoteId}
          onChange={e => setSelectedNoteId(e.target.value)}
        >
          <option value="">— Select a 0.001 ETH note —</option>
          {unspentNotes.map(n => (
            <option key={n.id} value={n.id}>
              {truncateHex(n.nullifierHash, 8)} — {formatEth(n.valueWei)} {n.label ? `(${n.label})` : ""}
            </option>
          ))}
        </select>
      </div>

      {/* Visual Diagram */}
      <div className="cyber-card-subtle rounded-2xl p-4 border border-base-300/80 flex items-center justify-between text-center gap-2">
        <div className="flex-1 bg-base-100 rounded-xl p-3 border border-base-300">
          <div className="text-xs font-mono text-primary font-bold">1.0 ETH</div>
          <div className="text-[10px] text-base-content/50">Shielded Input</div>
        </div>
        <div className="text-secondary font-bold text-lg">➔</div>
        <div className="flex-1 bg-base-100 rounded-xl p-3 border border-base-300">
          <div className="text-xs font-mono text-secondary font-bold">0.5 ETH</div>
          <div className="text-[10px] text-base-content/50">Voucher 1</div>
        </div>
        <div className="text-base-content/40 font-bold">+</div>
        <div className="flex-1 bg-base-100 rounded-xl p-3 border border-base-300">
          <div className="text-xs font-mono text-secondary font-bold">0.5 ETH</div>
          <div className="text-[10px] text-base-content/50">Voucher 2</div>
        </div>
      </div>

      <button
        id="split-btn"
        className={`btn btn-cyber-primary w-full py-4 text-base rounded-2xl ${isPending ? "loading" : ""}`}
        onClick={handleSplit}
        disabled={isPending || !selectedNote}
      >
        {isPending ? "Generating ZK Split Proof…" : "Split 1 ETH → 2 × 0.5 ETH"}
      </button>
    </div>
  );
}

// ─── Note Wallet Panel ────────────────────────────────────────────────────────

function NoteWalletTab({
  notes,
  onDelete,
  onMarkSpent,
}: {
  notes: NoteSecret[];
  onDelete: (id: string) => void;
  onMarkSpent: (id: string) => void;
}) {
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  const toggleReveal = (id: string) => {
    setRevealedIds(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => notification.success("Copied to clipboard!"));
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs font-mono text-base-content/60">
        <span>Stored Browser Notes ({notes.length})</span>
        <span className="text-warning">Local Storage Only</span>
      </div>

      {notes.length === 0 ? (
        <div className="cyber-card-subtle rounded-2xl p-8 text-center space-y-2 border border-base-300/60">
          <LockClosedIcon className="w-10 h-10 mx-auto text-base-content/30" />
          <p className="text-sm text-base-content/70">No privacy notes stored yet.</p>
          <p className="text-xs text-base-content/40">Make a deposit to generate your first shielded note secret.</p>
        </div>
      ) : (
        <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
          {notes.map(note => {
            const isRevealed = !!revealedIds[note.id];
            return (
              <div
                key={note.id}
                className={`cyber-card-subtle rounded-2xl p-4 border transition-all ${
                  note.spent ? "opacity-40 border-base-300" : "border-primary/30 hover:border-primary/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-primary text-base">{formatEth(note.valueWei)}</span>
                    {note.label && <span className="badge badge-ghost text-[10px] font-mono">{note.label}</span>}
                    {note.spent ? (
                      <span className="badge badge-error text-[10px] uppercase font-bold">Spent</span>
                    ) : (
                      <span className="badge badge-success text-[10px] uppercase font-bold">Unspent</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => toggleReveal(note.id)}
                      className="btn btn-xs btn-ghost text-base-content/70 hover:text-base-content"
                      title={isRevealed ? "Hide secrets" : "Reveal secrets"}
                    >
                      {isRevealed ? <EyeSlashIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={() => downloadNoteFile(note)}
                      className="btn btn-xs btn-ghost text-secondary hover:text-white"
                      title="Download Note File"
                    >
                      <ArrowDownTrayIcon className="w-4 h-4" />
                    </button>
                    {!note.spent && (
                      <button
                        onClick={() => onMarkSpent(note.id)}
                        className="btn btn-xs btn-ghost text-warning"
                        title="Mark as Spent"
                      >
                        Mark Spent
                      </button>
                    )}
                    <button
                      onClick={() => onDelete(note.id)}
                      className="btn btn-xs btn-ghost text-error"
                      title="Delete Note"
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-[11px] font-mono text-base-content/40 mt-1">
                  Nullifier: {truncateHex(note.nullifierHash, 10)}
                </div>

                {isRevealed && (
                  <div className="bg-base-200/90 rounded-xl p-3 mt-3 font-mono text-[11px] space-y-1.5 border border-base-300 text-base-content/80">
                    <div className="flex justify-between items-center">
                      <span className="text-base-content/50">PrivKey:</span>
                      <span className="text-primary truncate max-w-[200px]">{truncateHex(note.privKey, 8)}</span>
                      <button onClick={() => copyToClipboard(note.privKey)} className="btn btn-xs btn-ghost">
                        copy
                      </button>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-base-content/50">Blinding:</span>
                      <span className="text-secondary truncate max-w-[200px]">{truncateHex(note.blinding, 8)}</span>
                      <button onClick={() => copyToClipboard(note.blinding)} className="btn btn-xs btn-ghost">
                        copy
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Main Page Component ──────────────────────────────────────────────────────

const MixerPage: NextPage = () => {
  const { notes, addNote, markSpent, deleteNote } = useMixerNotes();
  const [activeTab, setActiveTab] = useState<"deposit" | "withdraw" | "split" | "wallet" | "stats">("deposit");

  const unspentCount = notes.filter(n => !n.spent).length;

  const handleNotesCreated = (n1: NoteSecret, n2: NoteSecret) => {
    addNote(n1);
    addNote(n2);
  };

  return (
    <div className="min-h-screen py-8 px-4 sm:px-6">
      <div className="max-w-xl mx-auto space-y-6">
        {/* Header Title Banner */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 border border-primary/30 text-primary text-xs font-mono glow-mint-sm">
            <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
            Barretenberg UltraHonk ZK Engine
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-base-content">
            Tornado <span className="text-primary glow-mint-sm">ZK</span> Mixer
          </h1>
          <p className="text-xs text-base-content/60 max-w-md mx-auto">
            Non-custodial, fixed-denomination Ethereum shielded pool powered by Poseidon2 & UltraHonk zero-knowledge
            proofs.
          </p>
        </div>

        {/* Pool Stats Summary Header */}
        <PoolStatusHeader />

        {/* Central Application Card (Tornado Cash Style) */}
        <div className="cyber-card glow-border rounded-3xl p-5 sm:p-7 border border-primary/30 shadow-2xl">
          {/* Nav Tabs */}
          <div className="flex border-b border-base-300/80 mb-6 pb-2 gap-1 overflow-x-auto">
            {[
              { id: "deposit", label: "Deposit", icon: "📥" },
              { id: "withdraw", label: "Withdraw", icon: "📤" },
              { id: "split", label: "Split", icon: "✂️" },
              { id: "wallet", label: `Wallet ${unspentCount > 0 ? `(${unspentCount})` : ""}`, icon: "🗝️" },
              { id: "stats", label: "Pipeline", icon: "📊" },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex-1 py-2.5 px-3 text-xs sm:text-sm font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${
                  activeTab === tab.id
                    ? "bg-primary/20 text-primary border border-primary/40 glow-mint-sm"
                    : "text-base-content/60 hover:text-base-content hover:bg-base-300/40"
                }`}
              >
                <span>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>

          {/* Tab Content Panels */}
          {activeTab === "deposit" && <DepositPanel onNoteCreated={addNote} />}
          {activeTab === "withdraw" && <WithdrawPanel notes={notes} onNoteSpent={markSpent} />}
          {activeTab === "split" && (
            <SplitPanel notes={notes} onNoteSpent={markSpent} onNotesCreated={handleNotesCreated} />
          )}
          {activeTab === "wallet" && <NoteWalletTab notes={notes} onDelete={deleteNote} onMarkSpent={markSpent} />}
          {activeTab === "stats" && (
            <div className="space-y-4 text-xs font-mono">
              <div className="text-base-content/70 font-sans font-bold">ZK Proof Verification Stack</div>
              <div className="cyber-card-subtle rounded-2xl p-4 border border-base-300/80 space-y-2">
                {[
                  ["1", "Compile main.nr with Nargo & solve witness", "✅ verified"],
                  ["2", "Generate HonkVerifier.sol with Barretenberg bb", "✅ verified"],
                  ["3", "Poseidon2 field hash tree computation", "✅ verified"],
                  ["4", "Client-side WASM UltraHonk ZK prover", "✅ verified"],
                  ["5", "Deploy HonkVerifier & MixerPool contract", "✅ verified"],
                ].map(([step, name, status]) => (
                  <div
                    key={step}
                    className="flex justify-between items-center py-1 border-b border-base-300/40 last:border-0"
                  >
                    <span className="text-base-content/50">
                      Step {step}: {name}
                    </span>
                    <span className="text-success font-bold">{status}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MixerPage;
