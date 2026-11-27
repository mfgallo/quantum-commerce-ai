import { useState } from "react";
import { ChevronDown, ChevronRight, ListTree, Loader2 } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { fmtMs, fmtTime } from "@/lib/format";
import type { NodeId, TraceStep } from "@/types/agent";
import { Json } from "./badges";

export function TraceTimeline({ steps, running, onSelect }: { steps: TraceStep[]; running: NodeId[]; onSelect: (id: NodeId) => void }) {
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground">
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        <ListTree className="size-3.5" /> Timeline de execução
        <span className="ml-auto font-mono">{steps.length} passos</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="max-h-72 overflow-auto px-2 pb-2">
          <div className="grid grid-cols-[1fr_80px_64px_56px] gap-2 px-2 py-1 font-mono text-[10px] uppercase text-muted-foreground">
            <span>Nó</span><span>Horário</span><span className="text-right">Duração</span><span className="text-right">Tokens</span>
          </div>
          {steps.map((s, i) => (
            <div key={s.id} className="rounded-md hover:bg-accent/40">
              <button
                onClick={() => setExpanded(expanded === s.id ? null : s.id)}
                className="grid w-full grid-cols-[1fr_80px_64px_56px] items-center gap-2 px-2 py-1.5 text-left font-mono text-xs"
              >
                <span className="flex items-center gap-2 truncate">
                  {expanded === s.id ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                  <span className="text-muted-foreground">{i + 1}</span>
                  <span className={cn("size-1.5 rounded-full", s.status === "error" ? "bg-status-error" : "bg-status-done")} />
                  <span
                    className="truncate hover:underline"
                    onClick={(e) => { e.stopPropagation(); onSelect(s.node); }}
                  >{s.node}</span>
                </span>
                <span className="text-muted-foreground">{fmtTime(s.startedAt)}</span>
                <span className="text-right">{fmtMs(s.durationMs)}</span>
                <span className="text-right text-muted-foreground">{s.tokens || "—"}</span>
              </button>
              {expanded === s.id && (
                <div className="grid gap-2 px-2 pb-2 md:grid-cols-2">
                  <div><p className="mb-1 text-[10px] uppercase text-muted-foreground">Input</p><Json value={s.input} /></div>
                  <div><p className="mb-1 text-[10px] uppercase text-muted-foreground">Output</p><Json value={s.output} /></div>
                </div>
              )}
            </div>
          ))}
          {running.map((n) => (
            <div key={n} className="flex items-center gap-2 px-2 py-1.5 font-mono text-xs text-status-running">
              <Loader2 className="size-3 animate-spin" /> {n} executando...
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
