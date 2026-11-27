import type { GraphEdge, GraphNode } from "@/types/agent";

/**
 * Topologia do grafo LangGraph de quantum_support/graph.py. As posições são só de layout:
 * os nós e arestas devem bater com `GET /api/grafo` (ver verifyTopology em agentApi.ts).
 */
export const GRAPH_NODES: GraphNode[] = [
  { id: "__start__", label: "__start__", kind: "terminal", position: { x: 260, y: 0 } },
  { id: "consultar_memoria", label: "consultar_memoria", kind: "retriever", position: { x: 220, y: 90 } },
  { id: "validar", label: "validar", kind: "router", position: { x: 220, y: 190 } },
  { id: "classificar", label: "classificar (LLM)", kind: "llm", position: { x: 220, y: 290 } },
  { id: "checar_lacunas", label: "checar_lacunas", kind: "router", position: { x: 220, y: 390 } },
  { id: "encaminhar", label: "encaminhar (ferramenta)", kind: "tool", position: { x: 220, y: 490 } },
  { id: "subagente", label: "subagente (RAG + LLM)", kind: "retriever", position: { x: 220, y: 600 } },
  { id: "compor_resposta", label: "compor_resposta (LLM)", kind: "action", position: { x: 220, y: 720 } },
  { id: "gravar_memoria", label: "gravar_memoria", kind: "action", position: { x: 220, y: 820 } },
  { id: "__end__", label: "__end__", kind: "terminal", position: { x: 260, y: 920 } },
];

const skip = (source: GraphNode["id"], label: string): GraphEdge => ({
  id: `${source}>compor_resposta`,
  source,
  target: "compor_resposta",
  label,
  conditional: true,
  sourceHandle: "r-s",
  targetHandle: "r-t",
});

export const GRAPH_EDGES: GraphEdge[] = [
  { id: "__start__>consultar_memoria", source: "__start__", target: "consultar_memoria" },
  { id: "consultar_memoria>validar", source: "consultar_memoria", target: "validar", conditional: true },
  skip("consultar_memoria", "já respondido (memória)"),
  { id: "validar>classificar", source: "validar", target: "classificar", conditional: true },
  skip("validar", "dado ausente / data incoerente"),
  { id: "classificar>checar_lacunas", source: "classificar", target: "checar_lacunas", conditional: true },
  skip("classificar", "esclarecer"),
  { id: "checar_lacunas>encaminhar", source: "checar_lacunas", target: "encaminhar", conditional: true },
  skip("checar_lacunas", "dado da área ausente"),
  { id: "encaminhar>subagente", source: "encaminhar", target: "subagente", conditional: true },
  skip("encaminhar", "erro na ferramenta"),
  { id: "subagente>compor_resposta", source: "subagente", target: "compor_resposta" },
  { id: "compor_resposta>gravar_memoria", source: "compor_resposta", target: "gravar_memoria" },
  { id: "gravar_memoria>__end__", source: "gravar_memoria", target: "__end__" },
];

export function edgeBetween(a: string, b: string) {
  return GRAPH_EDGES.find((e) => e.source === a && e.target === b);
}
