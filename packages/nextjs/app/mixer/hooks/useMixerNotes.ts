"use client";

import { useCallback, useEffect, useState } from "react";
import type { NoteSecret } from "../utils/noteHelpers";

const STORAGE_KEY = "zk-mixer-notes-v1";

function loadNotes(): NoteSecret[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Omit<NoteSecret, "valueWei"> & { valueWei: string }>;
    // valueWei is stored as a string because JSON doesn't handle BigInt.
    return parsed.map(n => ({ ...n, valueWei: BigInt(n.valueWei) }));
  } catch {
    return [];
  }
}

function saveNotes(notes: NoteSecret[]): void {
  if (typeof window === "undefined") return;
  const serializable = notes.map(n => ({ ...n, valueWei: n.valueWei.toString() }));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
}

type UseMixerNotesReturn = {
  notes: NoteSecret[];
  addNote: (note: NoteSecret) => void;
  markSpent: (id: string) => void;
  deleteNote: (id: string) => void;
  clearAll: () => void;
};

/** Custom hook for CRUD on locally-stored mixer notes (localStorage). */
export function useMixerNotes(): UseMixerNotesReturn {
  const [notes, setNotes] = useState<NoteSecret[]>([]);

  useEffect(() => {
    setNotes(loadNotes());
  }, []);

  const addNote = useCallback((note: NoteSecret) => {
    setNotes(prev => {
      const next = [note, ...prev];
      saveNotes(next);
      return next;
    });
  }, []);

  const markSpent = useCallback((id: string) => {
    setNotes(prev => {
      const next = prev.map(n => (n.id === id ? { ...n, spent: true } : n));
      saveNotes(next);
      return next;
    });
  }, []);

  const deleteNote = useCallback((id: string) => {
    setNotes(prev => {
      const next = prev.filter(n => n.id !== id);
      saveNotes(next);
      return next;
    });
  }, []);

  const clearAll = useCallback(() => {
    setNotes([]);
    if (typeof window !== "undefined") localStorage.removeItem(STORAGE_KEY);
  }, []);

  return { notes, addNote, markSpent, deleteNote, clearAll };
}
