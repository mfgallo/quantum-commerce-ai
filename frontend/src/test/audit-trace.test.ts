import { describe, expect, it } from "vitest";
import { deriveTrace } from "@/services/traceMapper";
import type { AgentEvent } from "@/types/agent";
import completo from "./fixtures/run-completo.json";
import memoria from "./fixtures/run-memoria.json";
import vazio from "./fixtures/run-vazio.json";

/**
 * Auditoria do trace: para CADA nó de CADA execução real (fixtures gravadas pelo backend) o painel tem de
 * receber uma Entrada e uma Saída não vazias. Se um nó novo entrar no grafo sem entrada/saída, este teste falha.
 */
const runs = { completo, memoria, vazio } as Record<string, { eventos: AgentEvent[]; caminho: string[] }>;

describe.each(Object.keys(runs))("trace de auditoria: execução %s", (nome) => {
  const run = runs[nome]!;
  const { steps, running } = deriveTrace(run.eventos, nome);

  it("percorre exatamente os nós do caminho gravado e nenhum fica aberto", () => {
    expect(running).toEqual([]);
    expect(steps.map((s) => s.node)).toEqual(run.caminho);
  });

  it("todo nó tem Entrada e Saída preenchidas", () => {
    for (const s of steps) {
      expect(Object.keys(s.input).length, `entrada vazia em ${s.node}`).toBeGreaterThan(0);
      expect(Object.keys(s.output).length, `saída vazia em ${s.node}`).toBeGreaterThan(0);
    }
  });
});

describe("trace de auditoria: o porquê das decisões", () => {
  const por = (run: { eventos: AgentEvent[] }) => Object.fromEntries(deriveTrace(run.eventos).steps.map((s) => [s.node, s]));

  it("o nó compor_resposta explica o status com um motivo", () => {
    for (const run of [completo, memoria, vazio] as unknown as { eventos: AgentEvent[] }[]) {
      const decisao = por(run)["compor_resposta"]?.output["decisao"] as { status?: string; motivo?: string };
      expect(decisao.status).toBeTruthy();
      expect(decisao.motivo, "decisão sem motivo").toBeTruthy();
    }
  });

  it("fluxo completo: modelo (prompt e saída), busca RAG e ferramenta aparecem", () => {
    const p = por(completo as unknown as { eventos: AgentEvent[] });
    expect(p["classificar"]?.input["prompts"]).toBeTruthy();
    expect(p["classificar"]?.output["classificacao"]).toBeTruthy();
    expect(p["encaminhar"]?.toolCalls?.length).toBeGreaterThan(0);
    expect(p["subagente"]?.input["busca"]).toBeTruthy();
    expect(p["subagente"]?.output["trechos"]).toBeTruthy();
  });

  it("memória: consulta e gravação explicam o resultado", () => {
    const m = por(memoria as unknown as { eventos: AgentEvent[] });
    expect((m["consultar_memoria"]?.output["memoria"] as { encontrou?: boolean }).encontrou).toBe(true);
    expect((m["gravar_memoria"]?.output["memoria"] as { motivo?: string }).motivo).toBeTruthy();
  });

  it("execução sem id_cliente diz por que a memória não foi usada", () => {
    const v = por(vazio as unknown as { eventos: AgentEvent[] });
    expect((v["consultar_memoria"]?.output["memoria"] as { motivo?: string }).motivo).toMatch(/id_cliente/);
  });
});
