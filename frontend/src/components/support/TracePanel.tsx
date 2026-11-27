import { useEffect, useMemo, useState } from "react";
import { Copy, Pause, Play, Radio, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { fmtMs } from "@/lib/format";
import { deriveTrace, edgesFor, type RunningNode } from "@/services/traceMapper";
import { GRAPH_NODES } from "@/services/graphDefinition";
import type { NodeId, NodeVisualStatus, Ticket } from "@/types/agent";
import { RunBadge } from "./badges";
import { TraceGraph } from "./TraceGraph";
import { TraceTimeline } from "./TraceTimeline";
import { NodeDrawer } from "./NodeDrawer";

export function TracePanel({ ticket, dark }: { ticket: Ticket; dark: boolean }) {
  const derived = useMemo(() => deriveTrace(ticket.trace.events, ticket.trace.runId), [ticket.trace.events, ticket.trace.runId]);
  const all = derived.steps;
  const runComplete = ticket.trace.status !== "running";

  const [mode, setMode] = useState<"live" | "replay">("live");
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState("1");
  const [selected, setSelected] = useState<NodeId | null>(null);

  useEffect(() => { setMode("live"); setPlaying(false); setSelected(null); }, [ticket.id]);

  // Replay timer
  useEffect(() => {
    if (mode !== "replay" || !playing) return;
    if (cursor >= all.length) { setPlaying(false); return; }
    const d = Math.min(1500, Math.max(500, all[cursor].durationMs)) / Number(speed);
    const t = setTimeout(() => setCursor((c) => c + 1), d);
    return () => clearTimeout(t);
  }, [mode, playing, cursor, speed, all]);

  const steps = mode === "live" ? all : all.slice(0, cursor);
  // Em paralelo pode haver mais de um nó rodando; no replay mostramos o próximo passo.
  const nextStep = all[cursor];
  const running: RunningNode[] =
    mode === "live" ? derived.running : playing && nextStep ? [{ node: nextStep.node, seqStart: nextStep.seqStart }] : [];
  const finished = mode === "live" ? runComplete : cursor >= all.length;

  const { statuses, counts, traversed, activeEdges } = useMemo(() => {
    const statuses = {} as Record<NodeId, NodeVisualStatus>;
    const counts: Record<string, number> = {};
    for (const n of GRAPH_NODES) statuses[n.id] = finished ? "skipped" : "pending";
    for (const s of steps) {
      counts[s.node] = (counts[s.node] ?? 0) + 1;
      statuses[s.node] = s.status === "error" ? "error" : "done";
    }
    for (const r of running) statuses[r.node] = "running";

    // __start__ acende com o primeiro evento; __end__ só quando o fluxo termina em gravar_memoria.
    if (steps.length || running.length) statuses.__start__ = "done";
    const reachedEnd = finished && steps.at(-1)?.node === "gravar_memoria";
    if (reachedEnd) statuses.__end__ = "done";

    const { traversed, active } = edgesFor(steps, running, reachedEnd);
    return { statuses, counts, traversed, activeEdges: active };
  }, [steps, running, finished]);

  const totalMs = steps.reduce((a, s) => a + s.durationMs, 0);
  const totalTokens = steps.reduce((a, s) => a + s.tokens, 0);

  const startReplay = () => { setMode("replay"); setCursor(0); setPlaying(true); };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] uppercase text-muted-foreground">run_id</p>
          {ticket.trace.runId ? (
            <button className="flex items-center gap-1 font-mono text-xs hover:text-primary" onClick={() => navigator.clipboard?.writeText(ticket.trace.runId!)}>
              {ticket.trace.runId} <Copy className="size-3" />
            </button>
          ) : (
            <span className="font-mono text-xs text-muted-foreground">—</span>
          )}
        </div>
        <Stat label="Status"><RunBadge s={ticket.trace.status} /></Stat>
        <Stat label="Duração">{fmtMs(totalMs)}</Stat>
        <Stat label="Tokens">{totalTokens.toLocaleString("pt-BR")}</Stat>
        <div className="ml-auto flex items-center gap-1.5">
          {mode === "replay" && playing ? (
            <Button size="sm" variant="outline" onClick={() => setPlaying(false)}><Pause className="size-3.5" /> Pausar</Button>
          ) : mode === "replay" && cursor < all.length ? (
            <Button size="sm" variant="outline" onClick={() => setPlaying(true)}><Play className="size-3.5" /> Continuar</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={startReplay} disabled={!runComplete || !all.length}>
              <RotateCcw className="size-3.5" /> Reproduzir trace
            </Button>
          )}
          <Select value={speed} onValueChange={setSpeed}>
            <SelectTrigger className="h-8 w-[70px] font-mono text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{["0.5", "1", "2", "4"].map((s) => <SelectItem key={s} value={s}>{s}×</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" variant={mode === "live" ? "secondary" : "ghost"} onClick={() => { setMode("live"); setPlaying(false); }}>
            <Radio className={cn("size-3.5", mode === "live" && !runComplete && "animate-pulse text-status-running")} /> Ao vivo
          </Button>
        </div>
      </div>

      <div className="relative min-h-[420px] flex-1 bg-surface">
        <TraceGraph statuses={statuses} counts={counts} traversed={traversed} activeEdges={activeEdges} dark={dark} onNodeClick={setSelected} />
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-2 rounded-md border bg-card/90 px-2 py-1 text-[10px] text-muted-foreground backdrop-blur">
          {([["pending", "Pendente"], ["running", "Executando"], ["done", "Concluído"], ["error", "Erro"]] as const).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1">
              <span className={cn("size-2 rounded-full", { pending: "bg-status-pending", running: "bg-status-running", done: "bg-status-done", error: "bg-status-error" }[k])} />{l}
            </span>
          ))}
          <span className="flex items-center gap-1"><span className="size-2 rounded-full border border-dashed border-status-pending" />Não percorrido</span>
        </div>
      </div>

      <TraceTimeline steps={steps} running={running.map((r) => r.node)} onSelect={setSelected} />
      <NodeDrawer node={selected} steps={steps} onClose={() => setSelected(null)} />
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] uppercase text-muted-foreground">{label}</p>
      <div className="font-mono text-xs">{children}</div>
    </div>
  );
}
