"use client";
import { useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { ArrowLeft, Pencil, Trash2 } from "@/components/ui/icons";
import { usePlatformDialog } from "@/components/ui/PlatformDialog";
import { SymbolLogo } from "@/components/watchlist/SymbolLogo";
import { MAX_NOTE_LENGTH, type SymbolNote } from "@/services/symbolDetails/symbolNotes";
import {
  addSymbolNoteAtom,
  editSymbolNoteAtom,
  removeSymbolNoteAtom,
  symbolNotesAtom,
} from "@/store/symbolNotesStore";
import { resolvedChartTimeZoneAtom } from "@/store/chartStore";
import { appLanguageAtom } from "@/store/localeStore";
import { translateDocumentText } from "@/i18n/documentLocalization";
import { fmtDateTime } from "@/utils/time";

/** The notes of one symbol, in place of its details (TradingView's "Add note"). */
export function SymbolNotesView({
  symbol,
  label,
  onBack,
}: {
  symbol: string;
  label: string;
  onBack: () => void;
}) {
  const notes = useAtomValue(symbolNotesAtom)[symbol] ?? [];
  const timeZone = useAtomValue(resolvedChartTimeZoneAtom);
  // The document localizer leaves text areas alone, attributes included.
  const language = useAtomValue(appLanguageAtom);
  const add = useSetAtom(addSymbolNoteAtom);
  const edit = useSetAtom(editSymbolNoteAtom);
  const remove = useSetAtom(removeSymbolNoteAtom);
  const { requestConfirm, dialog } = usePlatformDialog();
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<SymbolNote | null>(null);

  const close = () => {
    setDraft("");
    setEditing(null);
  };
  const submit = () => {
    if (!draft.trim()) return;
    if (editing) edit(symbol, editing.id, draft);
    else add(symbol, draft);
    close();
  };

  return (
    <div className="sd-notes">
      <div className="sd-header">
        <button type="button" className="wl-header-button sd-notes-back focus-ring" aria-label="Back" title="Back" onClick={onBack}>
          <ArrowLeft size={22} />
        </button>
        <SymbolLogo id={symbol} size={24} />
        <span className="sd-symbol">
          <span data-no-translate>{label}</span> <span>notes</span>
        </span>
      </div>
      <div className="sd-notes-list">
        {notes.length === 0 && <div className="sd-notes-empty">Write your first note</div>}
        {notes.map((note) => (
          <article key={note.id} className="sd-note">
            <div className="sd-note-head">
              <time data-no-translate dateTime={new Date(note.createdAt).toISOString()}>
                {fmtDateTime(note.createdAt / 1000, timeZone)}
              </time>
              <button
                type="button"
                className="sd-note-action focus-ring"
                aria-label="Edit"
                title="Edit"
                onClick={() => {
                  setEditing(note);
                  setDraft(note.text);
                }}
              >
                <Pencil size={16} />
              </button>
              <button
                type="button"
                className="sd-note-action focus-ring"
                aria-label="Delete"
                title="Delete"
                onClick={() => {
                  void requestConfirm({
                    title: "Delete note",
                    description: "Delete this note? This cannot be undone.",
                    confirmLabel: "Delete",
                    tone: "danger",
                  }).then((ok) => {
                    if (!ok) return;
                    remove(symbol, note.id);
                    if (editing?.id === note.id) close();
                  });
                }}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <p className="sd-note-text" data-no-translate>
              {note.text}
            </p>
          </article>
        ))}
      </div>
      <form
        className="sd-notes-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <textarea
          value={draft}
          maxLength={MAX_NOTE_LENGTH}
          placeholder={translateDocumentText(language, "Type something")}
          aria-label={translateDocumentText(language, "Note")}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) submit();
          }}
        />
        <div className="sd-notes-buttons">
          <button type="button" className="tv-button" onClick={() => (draft || editing ? close() : onBack())}>
            Cancel
          </button>
          <button key={editing ? "save" : "add"} type="submit" className="tv-button tv-button-primary" disabled={!draft.trim()}>
            {editing ? "Save" : "Add"}
          </button>
        </div>
      </form>
      {dialog}
    </div>
  );
}
