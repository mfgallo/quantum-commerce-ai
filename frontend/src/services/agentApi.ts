/**
 * Camada de dados do agente: conversa com o backend Flask do quantum-commerce-ai
 * (quantum_support/app.py). Os chamados ficam em memória nesta sessão; o histórico de cada
 * execução também é gravado pelo backend em runs/<run_id>.json (GET /api/trace/<run_id>).
 *
 * Endereço do backend: VITE_AGENT_API_URL (ex.: http://127.0.0.1:5010). Vazio = mesma origem,
 * e o `vite dev` encaminha /api para o Flask (ver vite.config.ts).
 */
import type {
  AgentEvent,
  AgentResult,
  ChamadoPayload,
  ExampleSummary,
  NewTicketInput,
  Ticket,
} from "@/types/agent";
import { GRAPH_EDGES, GRAPH_NODES } from "./graphDefinition";
import { postSse } from "./sse";

const API = (import.meta.env.VITE_AGENT_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";

let store: Ticket[] = [];
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}
function update(id: string, fn: (t: Ticket) => Ticket) {
  store = store.map((t) => (t.id === id ? fn(t) : t));
  notify();
}
const uid = () => Math.random().toString(36).slice(2, 10);

export function subscribeTickets(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
export async function listTickets(): Promise<Ticket[]> {
  return store;
}
export async function getTicket(id: string): Promise<Ticket | undefined> {
  return store.find((t) => t.id === id);
}

// ---------- backend ----------
async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** Verdadeiro se o Flask responde. */
export async function checkAgent(): Promise<boolean> {
  try {
    await getJson("/api/grafo");
    return true;
  } catch {
    return false;
  }
}

export const listExamples = () => getJson<ExampleSummary[]>("/api/exemplos");

/** Chamado de exemplo do CSV (sem a coluna `classe`, que é o gabarito). */
export async function loadExample(id: string): Promise<NewTicketInput> {
  const c = await getJson<Record<string, string | number | null>>(`/api/exemplo/${encodeURIComponent(id)}`);
  const s = (v: unknown) => (v == null ? undefined : String(v));
  return {
    orderId: s(c.id_reclamacao),
    customerId: s(c.id_cliente),
    description: s(c.texto_reclamacao) ?? "",
    productName: s(c.nome_produto),
    category: s(c.categoria_produto) as NewTicketInput["category"],
    price: s(c.preco),
    plan: s(c.tipo_cliente) as NewTicketInput["plan"],
    purchaseDate: s(c.data_compra),
    openedDate: s(c.data_abertura),
    productDescription: s(c.descricao_produto),
    seller: s(c.vendedor),
    sellerType: s(c.tipo_vendedor) as NewTicketInput["sellerType"],
  };
}

/** Compara o diagrama local com a topologia real do LangGraph; devolve as diferenças (vazio = ok). */
export async function verifyTopology(): Promise<string[]> {
  const g = await getJson<{ nos: string[]; arestas: { origem: string; destino: string }[] }>("/api/grafo");
  const diffs: string[] = [];
  const local = new Set(GRAPH_NODES.map((n) => n.id as string));
  for (const n of g.nos) if (!local.has(n)) diffs.push(`nó ausente no front: ${n}`);
  for (const n of local) if (!g.nos.includes(n)) diffs.push(`nó inexistente no backend: ${n}`);
  const localEdges = new Set(GRAPH_EDGES.map((e) => `${e.source}>${e.target}`));
  const remote = new Set(g.arestas.map((e) => `${e.origem}>${e.destino}`));
  for (const e of remote) if (!localEdges.has(e)) diffs.push(`aresta ausente no front: ${e}`);
  for (const e of localEdges) if (!remote.has(e)) diffs.push(`aresta inexistente no backend: ${e}`);
  return diffs;
}

function toPayload(t: Ticket): ChamadoPayload {
  return {
    id_reclamacao: t.orderId,
    id_cliente: t.customerId,
    texto_reclamacao: t.description,
    nome_produto: t.productName,
    categoria_produto: t.category,
    preco: t.price,
    tipo_cliente: t.plan,
    data_compra: t.purchaseDate,
    data_abertura: t.openedDate,
    descricao_produto: t.productDescription,
    vendedor: t.seller,
    tipo_vendedor: t.sellerType,
  };
}

function formatAnswer(r: AgentResult): string {
  const parts: string[] = [r.mensagem ?? "Não foi possível concluir o atendimento agora. Tente novamente em instantes."];
  if (r.o_que_falta.length) parts.push("Informações necessárias:\n" + r.o_que_falta.map((x) => `• ${x}`).join("\n"));
  if (r.proximos_passos.length) parts.push("Próximos passos:\n" + r.proximos_passos.map((x, i) => `${i + 1}. ${x}`).join("\n"));
  if (r.fontes.length) parts.push("Fontes: " + r.fontes.join("; "));
  return parts.join("\n\n");
}

export async function createTicket(input: NewTicketInput): Promise<Ticket> {
  const now = new Date().toISOString();
  const ticket: Ticket = {
    id: uid(),
    orderId: input.orderId?.trim() || `WEB-${uid().slice(0, 6)}`,
    customerId: input.customerId?.trim() || undefined,
    description: input.description,
    productName: input.productName || undefined,
    category: input.category || undefined,
    price: input.price || undefined,
    plan: input.plan || undefined,
    purchaseDate: input.purchaseDate || undefined,
    openedDate: input.openedDate || undefined,
    productDescription: input.productDescription || undefined,
    seller: input.seller || undefined,
    sellerType: input.sellerType || undefined,
    status: "analisando",
    createdAt: now,
    messages: [{ role: "user", content: input.description, at: now }],
    trace: { status: "running", events: [] },
  };
  store = [ticket, ...store];
  notify();
  void runAgent(ticket);
  return ticket;
}

async function runAgent(ticket: Ticket) {
  let finished = false;
  const fail = (msg: string) => {
    finished = true;
    update(ticket.id, (t) => ({
      ...t,
      status: "erro",
      messages: [...t.messages, { role: "system", content: `Falha ao executar o agente: ${msg}`, at: new Date().toISOString() }],
      trace: { ...t.trace, status: "erro" },
    }));
  };
  try {
    for await (const frame of postSse(`${API}/api/chamado/stream`, toPayload(ticket))) {
      if (frame.event === "evento") {
        const e = frame.data as AgentEvent;
        update(ticket.id, (t) => ({ ...t, trace: { ...t.trace, runId: e.run_id ?? t.trace.runId, events: [...t.trace.events, e] } }));
      } else if (frame.event === "resultado") {
        const r = frame.data as AgentResult;
        finished = true;
        update(ticket.id, (t) => ({
          ...t,
          status: r.status,
          result: r,
          messages: [...t.messages, { role: "agent", content: formatAnswer(r), at: new Date().toISOString() }],
          trace: { ...t.trace, runId: r.run_id, status: r.status },
        }));
      } else if (frame.event === "falha") {
        fail((frame.data as { erro?: string }).erro ?? "erro desconhecido");
      }
    }
    if (!finished) fail("a conexão com o agente foi encerrada antes do resultado.");
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

/** Feedback do usuário. O backend não tem endpoint para isso: fica só na sessão. */
export async function sendFeedback(id: string, feedback: "resolved" | "needs_human") {
  update(id, (t) => ({
    ...t,
    feedback,
    status: feedback === "needs_human" ? "encaminhado_humano" : t.status,
    messages: [
      ...t.messages,
      {
        role: "system",
        content: feedback === "resolved" ? "Cliente confirmou que o problema foi resolvido." : "Chamado encaminhado para um atendente humano.",
        at: new Date().toISOString(),
      },
    ],
  }));
}
