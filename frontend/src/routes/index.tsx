import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Moon, Sun, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTickets } from "@/hooks/use-tickets";
import { TicketForm } from "@/components/support/TicketForm";
import { TicketList } from "@/components/support/TicketList";
import { TicketDetail } from "@/components/support/TicketDetail";
import { TracePanel } from "@/components/support/TracePanel";
import { checkAgent } from "@/services/agentApi";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Central de Suporte • Quantum Commerce" },
      { name: "description", content: "Abra chamados atendidos pelo agente multi-agente da Quantum Commerce (LangGraph + RAG), com trace de execução em tempo real." },
      { property: "og:title", content: "Central de Suporte • Quantum Commerce" },
      { property: "og:description", content: "Chamados de suporte com agente multi-agente e trace LangGraph ao vivo." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const tickets = useTickets();
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    const ping = () => void checkAgent().then(setOnline);
    ping();
    const t = setInterval(ping, 15000);
    return () => clearInterval(t);
  }, []);
  const [showDetail, setShowDetail] = useState(false);
  const [leftTab, setLeftTab] = useState("novo");
  const [mobileTab, setMobileTab] = useState("chamados");
  const [dark, setDark] = useState(true);
  const selected = tickets.find((t) => t.id === selectedId) ?? tickets[0];

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
  };
  const select = (id: string) => { setSelectedId(id); setShowDetail(true); };

  const left = (
    <Tabs value={leftTab} onValueChange={setLeftTab} className="flex h-full flex-col">
      <TabsList className="mx-4 mt-3 w-fit">
        <TabsTrigger value="novo">Novo chamado</TabsTrigger>
        <TabsTrigger value="lista">Meus chamados</TabsTrigger>
      </TabsList>
      <div className="flex-1 overflow-auto p-4">
        <TabsContent value="novo" className="mt-0">
          <TicketForm onCreated={(t) => { select(t.id); setLeftTab("lista"); setMobileTab("trace"); }} />
        </TabsContent>
        <TabsContent value="lista" className="mt-0">
          {showDetail && selected ? (
            <TicketDetail ticket={selected} onBack={() => setShowDetail(false)} />
          ) : (
            <TicketList tickets={tickets} selectedId={selected?.id} onSelect={select} />
          )}
        </TabsContent>
      </div>
    </Tabs>
  );
  const right = selected ? <TracePanel ticket={selected} dark={dark} /> : null;

  return (
    <div className="flex h-screen flex-col bg-background">
      <header className="flex items-center gap-3 border-b px-4 py-2.5">
        <div className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground"><Workflow className="size-4" /></div>
        <h1 className="text-sm font-semibold">Central de Suporte <span className="text-muted-foreground">• Quantum Commerce</span></h1>
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs text-muted-foreground">
            <span className="relative flex size-2">
              {online && <span className="absolute inset-0 animate-ping rounded-full bg-status-done opacity-60" />}
              <span className={`size-2 rounded-full ${online ? "bg-status-done" : online === false ? "bg-status-error" : "bg-status-pending"}`} />
            </span>
            {online ? "Agente online" : online === false ? "Agente offline" : "Conectando…"}
          </span>
          <Button size="icon" variant="ghost" onClick={toggleTheme} aria-label="Alternar tema">
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>
      </header>

      <main className="hidden flex-1 overflow-hidden md:flex">
        <section className="w-[45%] border-r">{left}</section>
        <section className="w-[55%] overflow-auto">{right}</section>
      </main>

      <Tabs value={mobileTab} onValueChange={setMobileTab} className="flex flex-1 flex-col overflow-hidden md:hidden">
        <TabsList className="mx-4 mt-2 grid grid-cols-2">
          <TabsTrigger value="chamados">Chamados</TabsTrigger>
          <TabsTrigger value="trace">Trace</TabsTrigger>
        </TabsList>
        <TabsContent value="chamados" className="flex-1 overflow-auto">{left}</TabsContent>
        <TabsContent value="trace" className="flex-1 overflow-auto">{right}</TabsContent>
      </Tabs>
    </div>
  );
}
