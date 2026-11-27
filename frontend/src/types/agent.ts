/** Tipos do front, espelhando o JSON do backend Flask (quantum-commerce-ai/quantum_support/app.py). */

export type TicketCategory = "brinquedo" | "game" | "livro" | "maquiagem" | "outros";
export type CustomerPlan = "padrao" | "premium";
export type SellerType = "loja_oficial" | "vendedor";

/** Status final devolvido pelo agente (derivar_status em graph.py). */
export type AgentStatus = "resolvido" | "aguardando_dados" | "encaminhado_humano" | "impossivel" | "erro";
/** Status do chamado na interface: "analisando" enquanto o grafo roda. */
export type TicketStatus = "analisando" | AgentStatus;
export type RunStatus = "running" | AgentStatus;

/** Nós reais do grafo LangGraph (graph.py). */
export type NodeId =
  | "__start__"
  | "consultar_memoria"
  | "validar"
  | "classificar"
  | "checar_lacunas"
  | "encaminhar"
  | "subagente"
  | "compor_resposta"
  | "gravar_memoria"
  | "__end__";

export type NodeVisualStatus = "pending" | "running" | "done" | "error" | "skipped";

export interface GraphNode {
  id: NodeId;
  label: string;
  kind: "terminal" | "llm" | "retriever" | "tool" | "router" | "action";
  position: { x: number; y: number };
}

export interface GraphEdge {
  id: string;
  source: NodeId;
  target: NodeId;
  label?: string;
  conditional?: boolean;
  sourceHandle?: string;
  targetHandle?: string;
}

/** Evento bruto do trace, como o backend emite (llm.emit). Cada tipo usa só alguns campos. */
export interface AgentEvent {
  seq: number;
  ts: number; // segundos (epoch)
  run_id: string | null;
  tipo: string;
  node?: string;
  /** Nó que emitiu o evento (preenchido pelo backend; necessário quando dois nós rodam em paralelo). */
  no?: string | null;
  role?: string;
  duracao_ms?: number;
  usage?: { input_tokens?: number; output_tokens?: number } | null;
  messages?: unknown[];
  tool_names?: string[];
  saida?: unknown;
  text?: string;
  tool_calls?: unknown[];
  rota?: string;
  rota_modelo?: string;
  confianca?: number;
  motivo?: string;
  categoria?: string;
  detalhe?: unknown;
  query?: string;
  as_of?: string | null;
  hits?: { chunk_id: string; doc_id: string; secao: string; versao: string | null; score: number }[];
  status?: string;
  name?: string;
  arguments?: unknown;
  result?: unknown;
  versoes?: string[];
  mensagem?: string | null;
  fontes?: string[];
  pendencias?: unknown;
  id_reclamacao?: string;
  /** Estado que o nó recebeu (evento node_start). */
  entrada?: unknown;
  /** O que o nó produziu (evento node_end). */
  saida?: unknown;
  /** Evento `memoria` (consulta / gravação da memória de longo prazo). */
  operacao?: string;
  id_cliente?: string | null;
  encontrou?: boolean;
  gravou?: boolean;
  motivo?: string;
  chamado_anterior?: string | null;
  similaridade?: number | null;
  resumo_recuperado?: string | null;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  durationMs: number;
}

/** Um nó executado, montado a partir dos eventos entre node_start e node_end. */
export interface TraceStep {
  id: string;
  node: NodeId;
  startedAt: string; // ISO
  /** Ordem (seq) do node_start e do node_end: base para saber quais nós rodaram em paralelo. */
  seqStart: number;
  seqEnd: number;
  durationMs: number;
  tokens: number;
  model?: string; // papel do modelo (classificador, orquestrador, subagente, compositor)
  status: "done" | "error";
  input: Record<string, unknown>;
  output: Record<string, unknown>;
  toolCalls?: ToolCall[];
}

export interface Trace {
  runId?: string;
  status: RunStatus;
  events: AgentEvent[];
}

export interface ChatMessage {
  role: "user" | "agent" | "system";
  content: string;
  at: string;
}

/** Resposta ao cliente (evento SSE "resultado"). Sem rota, ids internos nem scores. */
export interface AgentResult {
  run_id: string;
  status: AgentStatus;
  mensagem: string | null;
  proximos_passos: string[];
  fontes: string[];
  o_que_falta: string[];
}

export interface Ticket {
  /** Chave local única (um mesmo número de pedido pode ser enviado mais de uma vez). */
  id: string;
  /** id_reclamacao enviado ao agente. */
  orderId: string;
  /** id_cliente: identifica quem abriu (memória de longo prazo). */
  customerId?: string;
  description: string;
  productName?: string;
  category?: TicketCategory;
  price?: string;
  plan?: CustomerPlan;
  purchaseDate?: string;
  openedDate?: string;
  productDescription?: string;
  seller?: string;
  sellerType?: SellerType;
  status: TicketStatus;
  createdAt: string;
  messages: ChatMessage[];
  result?: AgentResult;
  feedback?: "resolved" | "needs_human";
  trace: Trace;
}

/** Campos do formulário; tudo opcional exceto a descrição (o backend normaliza). */
export interface NewTicketInput {
  orderId?: string;
  customerId?: string;
  description: string;
  productName?: string;
  category?: TicketCategory;
  price?: string;
  plan?: CustomerPlan;
  purchaseDate?: string;
  openedDate?: string;
  productDescription?: string;
  seller?: string;
  sellerType?: SellerType;
}

export interface ExampleSummary {
  id: string;
  resumo: string;
}

/** Corpo aceito por POST /api/chamado/stream. */
export interface ChamadoPayload {
  id_reclamacao?: string;
  /** Chave da memória de longo prazo do backend. */
  id_cliente?: string;
  texto_reclamacao: string;
  nome_produto?: string;
  categoria_produto?: string;
  preco?: string;
  tipo_cliente?: string;
  data_compra?: string;
  data_abertura?: string;
  descricao_produto?: string;
  vendedor?: string;
  tipo_vendedor?: string;
}
