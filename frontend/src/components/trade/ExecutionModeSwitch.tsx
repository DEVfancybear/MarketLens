"use client";
import {
  executionModeAtom,
  mt5EnabledAtom,
  mt5ExecutionBlockReasonAtom,
  setExecutionModeAtom,
} from "@/store/mt5Store";
import { cn } from "@/utils/cn";
import { useAtomValue, useSetAtom } from "jotai";
import { Radio, Wifi } from "@/components/ui/icons";
import type { ExecutionMode } from "@/types/mt5";
import { useEffect } from "react";
import { useReplayClientProjection } from "@/store/replayClientStore";

const MODES: { value: ExecutionMode; label: string }[] = [
  { value: "simulator", label: "Sim" },
  { value: "mt5", label: "MT5" },
];

export function ExecutionModeSwitch() {
  const mode = useAtomValue(executionModeAtom);
  const enabled = useAtomValue(mt5EnabledAtom);
  const mt5AccessReason = useAtomValue(mt5ExecutionBlockReasonAtom);
  const setMode = useSetAtom(setExecutionModeAtom);
  const isolatedReplay = Boolean(useReplayClientProjection().snapshot);

  useEffect(() => {
    if (isolatedReplay && mode !== "simulator") setMode("simulator");
  }, [isolatedReplay, mode, setMode]);

  return (
    <div
      className="flex items-center gap-0.5 rounded-md bg-terminal-panel-3 p-0.5"
      role="group"
      aria-label="Execution mode"
    >
      {MODES.map((item) => {
        const active = mode === item.value;
        const disabled = item.value === "mt5" && (!enabled || isolatedReplay);
        return (
          <button
            key={item.value}
            disabled={disabled}
            onClick={() => setMode(item.value)}
            aria-pressed={active}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-[11px] font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand/50",
              active
                ? item.value === "mt5"
                  ? "bg-bear/15 text-bear"
                  : "bg-brand/15 text-brand"
                : "text-ink-muted hover:bg-terminal-hover hover:text-ink",
              disabled && "cursor-not-allowed opacity-45 hover:bg-transparent",
            )}
            title={
              disabled
                ? isolatedReplay
                  ? "MT5 execution is disabled during isolated replay trading"
                  : "Verify this user's MT5 credentials to enable MT5 mode"
                : item.value === "mt5" && mt5AccessReason
                  ? mt5AccessReason
                  : `${item.label} execution mode`
            }
          >
            {item.value === "mt5" ? <Wifi size={12} /> : <Radio size={12} />}
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
