import { describe, expect, it } from "vitest";
import { parseSseFrames } from "@/services/sse";
import { deriveTrace, edgesFor } from "@/services/traceMapper";
import { GRAPH_EDGES, GRAPH_NODES, edgeBetween } from "@/services/graphDefinition";
import type { AgentEvent } from "@/types/agent";

const ev = (seq: number, tipo: string, extra: Partial<AgentEvent> = {}): AgentEvent => ({ seq, ts: 1000 + seq, run_id: "run-test", tipo, ...extra });

describe("parseSseFrames", () => {
  it("lê quadros completos, ignora ping e guarda o quadro incompleto", () => {
    const { frames, rest } = parseSseFrames(
      'event: aberto\ndata: {"mensagem":"conectado"}\n\n: ping\n\nevent: evento\ndata: {"tipo":"node_start"}\n\nevent: resultado\ndata: {"a"',
    );
    expect(frames.map((f) => f.event)).toEqual(["aberto", "evento"]);
    expect(rest).toBe('event: resultado\ndata: {"a"');
  });
});

describe("deriveTrace", () => {
  const events = [
    ev(1, "run_start"),
    ev(2, "node_start", { node: "validar" }),
    ev(3, "node_end", { node: "validar", duracao_ms: 2 }),
    ev(4, "node_start", { node: "classificar" }),
    ev(5, "model_start", { role: "classificador", messages: [{ content: "oi" }] }),
    ev(6, "model_end", { role: "classificador", saida: { rota: "entrega" }, usage: { input_tokens: 100, output_tokens: 20 }, duracao_ms: 500 }),
    ev(7, "classificacao", { rota: "entrega", confianca: 0.9, motivo: "atraso" }),
    ev(8, "node_end", { node: "classificar", duracao_ms: 510 }),
    ev(9, "node_start", { node: "checar_lacunas" }),
  ];

  it("agrupa eventos por nó, soma tokens e identifica o nó em execução", () => {
    const { steps, running } = deriveTrace(events);
    expect(steps.map((s) => s.node)).toEqual(["validar", "classificar"]);
    expect(steps[1].tokens).toBe(120);
    expect(steps[1].model).toBe("classificador");
    expect(steps[1].output.classificacao).toMatchObject({ rota: "entrega", confianca: 0.9 });
    expect(running.map((r) => r.node)).toEqual(["checar_lacunas"]);
  });

  it("marca o passo como erro quando a ferramenta falha e registra a chamada", () => {
    const { steps } = deriveTrace([
      ev(1, "node_start", { node: "encaminhar" }),
      ev(2, "tool_start", { name: "encaminhar_chamado", arguments: { area: "entrega" } }),
      ev(3, "tool_end", { name: "encaminhar_chamado", status: "error", result: { error: "x" }, duracao_ms: 3 }),
      ev(4, "node_end", { node: "encaminhar", duracao_ms: 5 }),
    ]);
    expect(steps[0].status).toBe("error");
    expect(steps[0].toolCalls?.[0]).toMatchObject({ name: "encaminhar_chamado", args: { area: "entrega" } });
  });
});

describe("graphDefinition", () => {
  it("só liga nós que existem e cobre todos os caminhos de graph.py", () => {
    const ids = new Set(GRAPH_NODES.map((n) => n.id));
    for (const e of GRAPH_EDGES) {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    }
    for (const [a, b] of [["validar", "compor_resposta"], ["classificar", "compor_resposta"], ["checar_lacunas", "compor_resposta"], ["encaminhar", "compor_resposta"], ["subagente", "compor_resposta"], ["compor_resposta", "gravar_memoria"], ["gravar_memoria", "__end__"], ["__start__", "consultar_memoria"], ["consultar_memoria", "validar"], ["consultar_memoria", "compor_resposta"]]) {
      expect(edgeBetween(a, b)).toBeDefined();
    }
  });
});
