import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { fmtMs, fmtTime } from "@/lib/format";
import type { NodeId, TraceStep } from "@/types/agent";
import { Json } from "./badges";

export function NodeDrawer({ node, steps, onClose }: { node: NodeId | null; steps: TraceStep[]; onClose: () => void }) {
  const runs = steps.filter((s) => s.node === node);
  return (
    <Sheet open={!!node} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="font-mono">{node}</SheetTitle>
          <SheetDescription>{runs.length ? `${runs.length} execução(ões) neste run` : "Este nó não foi executado neste run."}</SheetDescription>
        </SheetHeader>
        <div className="space-y-6 px-4 pb-6">
          {runs.map((s, i) => (
            <div key={s.id} className="space-y-3">
              {runs.length > 1 && <p className="font-mono text-xs text-primary">Execução {i + 1}</p>}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  ["Status", s.status === "error" ? "Erro" : "Concluído"],
                  ["Latência", fmtMs(s.durationMs)],
                  ["Modelo (papel)", s.model ?? "—"],
                  ["Tokens", s.tokens || "—"],
                  ["Início", fmtTime(s.startedAt)],
                ].map(([k, v]) => (
                  <div key={k as string} className="rounded-md border bg-surface p-2">
                    <p className="text-[10px] uppercase text-muted-foreground">{k}</p>
                    <p className="font-mono">{v}</p>
                  </div>
                ))}
              </div>
              <div><p className="mb-1 text-[10px] uppercase text-muted-foreground">Entrada</p><Json value={s.input} /></div>
              <div><p className="mb-1 text-[10px] uppercase text-muted-foreground">Saída</p><Json value={s.output} /></div>
              {s.toolCalls?.length ? (
                <div>
                  <p className="mb-1 text-[10px] uppercase text-muted-foreground">Chamadas de ferramenta</p>
                  <div className="space-y-2">
                    {s.toolCalls.map((t, j) => (
                      <div key={`${t.name}-${j}`}className="rounded-md border p-2">
                        <p className="mb-1 flex justify-between font-mono text-xs"><span className="text-primary">{t.name}</span><span className="text-muted-foreground">{fmtMs(t.durationMs)}</span></p>
                        <Json value={{ args: t.args, result: t.result }} />
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
