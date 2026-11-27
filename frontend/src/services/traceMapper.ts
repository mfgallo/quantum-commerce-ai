import type { AgentEvent, NodeId, ToolCall, TraceStep } from "@/types/agent";

import { GRAPH_EDGES } from "./graphDefinition";

export interface RunningNode {
  node: NodeId;
  seqStart: number;
}

export interface DerivedTrace {
  /** Nós já concluídos, na ordem em que terminaram. */
  steps: TraceStep[];
  /** Nós em execução agora (node_start sem node_end). Mais de um quando há ramos em paralelo. */
  running: RunningNode[];
}

/**
 * Converte a lista de eventos do backend (node_start, model_end, rag_hits, tool_end, ...) em passos por nó.
 * Cada evento pertence ao nó indicado em `no`; sem esse campo (traces antigos), ao único nó aberto.
 * Função pura: recalcula tudo a cada chamada, então serve tanto para o stream ao vivo quanto para o replay.
 */
export function deriveTrace(events: AgentEvent[], runId = "run"): DerivedTrace {
  const steps: TraceStep[] = [];
  const open = new Map<string, { node: NodeId; startedAt: number; seqStart: number; events: AgentEvent[]; entrada?: unknown; saida?: unknown }>();

  for (const e of events) {
    if (e.tipo === "node_start" && e.node) {
      open.set(e.node, { node: e.node as NodeId, startedAt: e.ts, seqStart: e.seq, events: [], entrada: e.entrada });
    } else if (e.tipo === "node_end" && e.node && open.has(e.node)) {
      const cur = open.get(e.node)!;
      open.delete(e.node);
      steps.push(buildStep(cur.node, cur.startedAt, e.duracao_ms ?? 0, cur.events, `${runId}-${steps.length}`, cur.seqStart, e.seq, cur.entrada, e.saida));
    } else {
      const owner = (e.no && open.get(e.no)) || (open.size === 1 ? [...open.values()][0] : undefined);
      owner?.events.push(e);
    }
  }
  return { steps, running: [...open.values()].map((o) => ({ node: o.node, seqStart: o.seqStart })) };
}

const START = "__start__";
const END = "__end__";

/**
 * Quais arestas do grafo foram percorridas (e quais levam a um nó rodando agora).
 * Uma aresta a→b conta quando a terminou antes de b começar e nenhum outro nó terminou entre os dois
 * (assim o desvio validar→compor_resposta não acende quando o fluxo passou por classificar).
 * Nós em paralelo não se bloqueiam: um só termina depois que o outro já começou.
 */
export function edgesFor(steps: TraceStep[], running: RunningNode[], reachedEnd: boolean): { traversed: Set<string>; active: Set<string> } {
  type Item = { node: string; s: number; e: number | null };
  const items: Item[] = steps.map((x) => ({ node: x.node, s: x.seqStart, e: x.seqEnd }));
  for (const r of running) items.push({ node: r.node, s: r.seqStart, e: null });
  const traversed = new Set<string>();
  const active = new Set<string>();
  if (!items.length) return { traversed, active };
  items.push({ node: START, s: 0, e: 0 });
  if (reachedEnd) items.push({ node: END, s: Number.MAX_SAFE_INTEGER, e: Number.MAX_SAFE_INTEGER });

  for (const edge of GRAPH_EDGES) {
    const a = items.find((i) => i.node === edge.source);
    const b = items.find((i) => i.node === edge.target);
    if (!a || !b || a.e === null || a.e > b.s) continue;
    const bloqueada = items.some((c) => c !== a && c !== b && c.e !== null && c.s > (a.e as number) && c.e < b.s);
    if (bloqueada) continue;
    (b.e === null ? active : traversed).add(edge.id);
  }
  return { traversed, active };
}

function buildStep(node: NodeId, startedAt: number, durationMs: number, events: AgentEvent[], id: string, seqStart: number, seqEnd: number, entrada?: unknown, saida?: unknown): TraceStep {
  // `entrada`: o que o nó recebeu do estado (vem no node_start); os prompts e a busca RAG entram por cima, abaixo
  const input: Record<string, unknown> = entrada && typeof entrada === "object" ? { ...(entrada as Record<string, unknown>) } : {};
  const output: Record<string, unknown> = {};
  const lacunas: { categoria?: string; detalhe?: unknown }[] = [];
  const toolCalls: ToolCall[] = [];
  const roles: string[] = [];
  const prompts: unknown[] = [];
  let tokens = 0;
  let failed = false;
  let pendingTool: AgentEvent | null = null;

  for (const e of events) {
    switch (e.tipo) {
      case "model_start":
        if (e.role) roles.push(e.role);
        prompts.push({ role: e.role, messages: e.messages, ...(e.tool_names ? { tools: e.tool_names } : {}) });
        break;
      case "model_end": {
        tokens += (e.usage?.input_tokens ?? 0) + (e.usage?.output_tokens ?? 0);
        const out = e.saida ?? { text: e.text, tool_calls: e.tool_calls };
        output[e.role ? `modelo:${e.role}` : "modelo"] = out;
        break;
      }
      case "classificacao":
        output.classificacao = { rota: e.rota, rota_modelo: e.rota_modelo, confianca: e.confianca, motivo: e.motivo };
        break;
      case "lacuna":
        lacunas.push({ categoria: e.categoria, detalhe: e.detalhe });
        break;
      case "rag_query":
        input.busca = { query: e.query, data_da_compra: e.as_of };
        break;
      case "rag_hits":
        output.trechos = { status: e.status, hits: e.hits };
        break;
      case "tool_start":
        pendingTool = e;
        break;
      case "tool_end": {
        if (e.status === "error") failed = true;
        toolCalls.push({
          name: e.name ?? pendingTool?.name ?? "ferramenta",
          args: (pendingTool?.arguments as Record<string, unknown>) ?? {},
          result: e.result,
          durationMs: e.duracao_ms ?? 0,
        });
        pendingTool = null;
        break;
      }
      case "decisao":
        output.decisao = { status: e.status, motivo: e.motivo, rota: e.rota, data_da_compra: e.as_of, versoes: e.versoes, pendencias: e.pendencias };
        break;
      case "memoria": {
        const { operacao, id_cliente, encontrou, gravou, motivo, chamado_anterior, similaridade, resumo_recuperado } = e;
        output.memoria = { operacao, id_cliente, encontrou, gravou, motivo, chamado_anterior, similaridade, resumo_recuperado };
        break;
      }
      case "resposta":
        output.resposta = { mensagem: e.mensagem, fontes: e.fontes };
        break;
      case "erro":
        failed = true;
        output.erro = { categoria: e.categoria, detalhe: e.detalhe };
        break;
    }
  }

  // `saida`: o que o nó devolveu ao estado (vem no node_end); os eventos específicos acima entram junto
  if (saida && typeof saida === "object" && Object.keys(saida as object).length) output.resultado_do_no = saida;
  if (prompts.length) input.prompts = prompts;
  if (lacunas.length) output.lacunas = lacunas;

  return {
    id,
    node,
    startedAt: new Date(startedAt * 1000).toISOString(),
    seqStart,
    seqEnd,
    durationMs,
    tokens,
    model: roles.length ? roles.join(", ") : undefined,
    status: failed ? "error" : "done",
    input,
    output,
    toolCalls: toolCalls.length ? toolCalls : undefined,
  };
}
