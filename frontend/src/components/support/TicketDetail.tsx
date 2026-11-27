import { ArrowLeft, Bot, CheckCircle2, Headset, Info, Loader2, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { sendFeedback } from "@/services/agentApi";
import { fmtDate, fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Ticket } from "@/types/agent";
import { StatusBadge } from "./badges";

export function TicketDetail({ ticket, onBack }: { ticket: Ticket; onBack: () => void }) {
  const running = ticket.trace.status === "running";
  const meta = [
    ticket.category,
    ticket.plan && `plano ${ticket.plan}`,
    ticket.price && `R$ ${ticket.price}`,
    ticket.purchaseDate && `compra ${ticket.purchaseDate}`,
    fmtDate(ticket.createdAt),
  ].filter(Boolean);
  return (
    <div className="space-y-4">
      <button onClick={onBack} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-3" /> Voltar para a lista
      </button>
      <div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-sm text-muted-foreground">#{ticket.orderId}</span>
          <StatusBadge s={ticket.status} />
        </div>
        <h2 className="mt-1 text-lg font-semibold">{ticket.productName || "Chamado de atendimento"}</h2>
        <p className="text-xs text-muted-foreground">{meta.join(" • ")}</p>
      </div>

      <div className="space-y-3 rounded-lg border bg-surface p-3">
        {ticket.messages.map((m, i) => (
          <div key={i} className={cn("flex gap-2", m.role === "user" && "flex-row-reverse")}>
            <div className={cn("flex size-7 shrink-0 items-center justify-center rounded-full border", m.role === "agent" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
              {m.role === "agent" ? <Bot className="size-4" /> : m.role === "user" ? <User className="size-4" /> : <Info className="size-4" />}
            </div>
            <div className={cn("max-w-[85%] rounded-lg px-3 py-2 text-sm", m.role === "user" ? "bg-primary text-primary-foreground" : m.role === "agent" ? "border bg-card" : "border border-dashed text-xs text-muted-foreground")}>
              <p className="whitespace-pre-wrap">{m.content}</p>
              <p className="mt-1 text-right font-mono text-[10px] opacity-60">{fmtTime(m.at)}</p>
            </div>
          </div>
        ))}
        {running && (
          <div className="flex items-center gap-2 text-xs text-status-running">
            <Loader2 className="size-3.5 animate-spin" /> O agente está analisando seu chamado...
          </div>
        )}
      </div>

      {!running && !ticket.feedback && ticket.status !== "erro" && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={() => sendFeedback(ticket.id, "resolved")}>
            <CheckCircle2 className="size-4 text-status-done" /> Resolveu meu problema
          </Button>
          <Button variant="outline" onClick={() => sendFeedback(ticket.id, "needs_human")}>
            <Headset className="size-4 text-status-warn" /> Preciso de um atendente
          </Button>
        </div>
      )}
    </div>
  );
}
