import { cn } from "@/lib/utils";
import type { RunStatus, TicketStatus } from "@/types/agent";

const base = "inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap";

export const STATUS_LABEL: Record<TicketStatus, string> = {
  analisando: "Analisando",
  resolvido: "Resolvido",
  aguardando_dados: "Aguardando dados",
  encaminhado_humano: "Encaminhado para humano",
  impossivel: "Não é possível atender",
  erro: "Erro",
};

const st: Record<TicketStatus, string> = {
  analisando: "border-status-running/30 text-status-running",
  resolvido: "border-status-done/30 text-status-done",
  aguardando_dados: "border-status-pending/40 text-status-pending",
  encaminhado_humano: "border-status-warn/30 text-status-warn",
  impossivel: "border-status-warn/30 text-status-warn",
  erro: "border-status-error/30 text-status-error",
};
const dot: Record<TicketStatus, string> = {
  analisando: "bg-status-running animate-pulse",
  resolvido: "bg-status-done",
  aguardando_dados: "bg-status-pending",
  encaminhado_humano: "bg-status-warn",
  impossivel: "bg-status-warn",
  erro: "bg-status-error",
};
export function StatusBadge({ s }: { s: TicketStatus }) {
  return (
    <span className={cn(base, st[s])}>
      <span className={cn("size-1.5 rounded-full", dot[s])} />
      {STATUS_LABEL[s]}
    </span>
  );
}

const run: Record<RunStatus, string> = {
  running: "text-status-running border-status-running/30 bg-status-running/10",
  resolvido: "text-status-done border-status-done/30 bg-status-done/10",
  aguardando_dados: "text-status-pending border-status-pending/30 bg-status-pending/10",
  encaminhado_humano: "text-status-warn border-status-warn/30 bg-status-warn/10",
  impossivel: "text-status-warn border-status-warn/30 bg-status-warn/10",
  erro: "text-status-error border-status-error/30 bg-status-error/10",
};
export function RunBadge({ s }: { s: RunStatus }) {
  return <span className={cn(base, run[s])}>{s === "running" ? "Executando" : STATUS_LABEL[s]}</span>;
}

export function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-72 overflow-auto rounded-md border bg-surface p-3 font-mono text-[11px] leading-relaxed text-muted-foreground">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}
