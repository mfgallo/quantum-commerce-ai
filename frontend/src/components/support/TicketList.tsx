import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { fmtDate } from "@/lib/format";
import type { Ticket, TicketStatus } from "@/types/agent";
import { STATUS_LABEL, StatusBadge } from "./badges";

export function TicketList({ tickets, selectedId, onSelect }: { tickets: Ticket[]; selectedId?: string; onSelect: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("todos");
  const filtered = useMemo(
    () =>
      tickets.filter(
        (t) =>
          (status === "todos" || t.status === status) &&
          `${t.orderId} ${t.description} ${t.productName ?? ""}`.toLowerCase().includes(q.toLowerCase()),
      ),
    [tickets, q, status],
  );
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por pedido, produto, texto..." className="pl-8" />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os status</SelectItem>
            {(Object.keys(STATUS_LABEL) as TicketStatus[]).map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="divide-y overflow-hidden rounded-lg border">
        {filtered.length === 0 && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            {tickets.length === 0 ? "Nenhum chamado ainda. Abra um em “Novo chamado”." : "Nenhum chamado encontrado."}
          </p>
        )}
        {filtered.map((t) => (
          <button
            key={t.id}
            onClick={() => onSelect(t.id)}
            className={cn("flex w-full flex-col gap-1.5 px-3 py-2.5 text-left transition-colors hover:bg-accent/60", selectedId === t.id && "bg-accent")}
          >
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-muted-foreground">#{t.orderId}</span>
              <span className="flex-1 truncate text-sm font-medium">{t.productName || t.description}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{fmtDate(t.createdAt)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {t.category && <span className="text-[11px] text-muted-foreground">{t.category}</span>}
              <StatusBadge s={t.status} />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
