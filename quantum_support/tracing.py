"""Trace e auditoria: cada execução recebe um run_id e grava runs/<run_id>.json com todos os eventos."""

from __future__ import annotations

import json
import re
import threading
import uuid

from config import RUNS_DIR
from graph import executar_seguro
from llm import EVENTOS, emit, iniciar_run

RUN_ID_RE = re.compile(r"^run-[0-9a-f]{8}$")
_TRAVA = threading.Lock()   # o trace usa estado global: as execuções acontecem uma por vez


def _metricas(eventos: list[dict]) -> dict:
    fins = [e for e in eventos if e["tipo"] == "model_end"]
    return {
        "chamadas_ao_modelo": len(fins),
        "tokens_entrada": sum((e.get("usage") or {}).get("input_tokens", 0) for e in fins),
        "tokens_saida": sum((e.get("usage") or {}).get("output_tokens", 0) for e in fins),
        "duracao_modelo_ms": sum(e.get("duracao_ms", 0) for e in fins),
    }


def executar_com_trace(chamado: dict, ouvinte=None) -> tuple[dict, str]:
    """Roda o grafo com um run_id novo e grava runs/<run_id>.json. Devolve (estado final, run_id).
    ouvinte: recebe cada evento em tempo real (usado pelo streaming do frontend)."""
    with _TRAVA:
        run_id = f"run-{uuid.uuid4().hex[:8]}"
        iniciar_run(run_id, ouvinte)
        id_rec = str(chamado.get("id_reclamacao"))
        emit("run_start", id_reclamacao=id_rec)
        estado, _ = executar_seguro(chamado)
        status = estado["resposta_final"]["status"]
        emit("run_end", status=status)
        # o caminho vem dos eventos (e não do retorno): se um nó falhar, o trecho percorrido continua registrado
        caminho = [e["node"] for e in EVENTOS if e["tipo"] == "node_start"]
        registro = {"run_id": run_id, "id_reclamacao": id_rec, "status": status, "caminho": caminho,
                    "no_com_falha": no_com_falha(EVENTOS), "metricas": _metricas(EVENTOS), "eventos": list(EVENTOS)}
        RUNS_DIR.mkdir(exist_ok=True)
        (RUNS_DIR / f"{run_id}.json").write_text(
            json.dumps(registro, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
        iniciar_run(run_id)          # solta o ouvinte: depois do fim, ninguém mais escuta esta execução
    return estado, run_id


def evento_publico(evento: dict) -> dict:
    """Versão do evento que vai para o navegador. Inclui os prompts (messages) e a saída do modelo (saida):
    o painel mostra o JSON enviado a cada agente. Roda localmente; o texto do cliente é tratado como dado."""
    return dict(evento)


def carregar_run(run_id: str) -> dict | None:
    """Lê um run gravado. O run_id é validado: nada de caminhos arbitrários."""
    if not RUN_ID_RE.match(run_id or ""):
        return None
    caminho = RUNS_DIR / f"{run_id}.json"
    return json.loads(caminho.read_text(encoding="utf-8")) if caminho.exists() else None


def no_com_falha(eventos: list[dict]) -> str | None:
    """O nó em que a execução falhou: exceção (evento 'erro') ou ferramenta que devolveu erro."""
    atual = None
    for e in eventos:
        if e["tipo"] == "node_start":
            atual = e["node"]
        elif e["tipo"] == "erro" or (e["tipo"] == "tool_end" and e.get("status") == "error"):
            return atual
    return None


def duracoes_por_no(registro: dict) -> dict[str, int]:
    """Tempo gasto em cada nó (ms), para o diagrama."""
    return {e["node"]: e["duracao_ms"] for e in registro["eventos"] if e["tipo"] == "node_end"}


def linhas_do_trace(registro: dict) -> list[str]:
    """A história da execução em texto, lida SÓ do registro gravado (sem abrir o código)."""
    linhas = [f"RUN {registro['run_id']} | chamado {registro['id_reclamacao']} | status final: {registro['status']}"]
    for e in registro["eventos"]:
        t = e["tipo"]
        if t == "node_start":
            linhas.append(f"[{e['seq']:>2}] >> {e['node']}")
        elif t == "classificacao":
            linhas.append(f"     classificou como {e['rota']} (confiança {e['confianca']:.2f}). Motivo: {e['motivo']}")
        elif t == "lacuna":
            linhas.append(f"     lacuna [{e['categoria']}]: {e['detalhe']}")
        elif t == "rag_query":
            linhas.append(f"     busca | data da compra (as_of) = {e['as_of']} | consulta: {e['query'][:90]}...")
        elif t == "rag_hits":
            trechos = ", ".join(f"{h['doc_id']} v{h['versao']} (score {h['score']})" for h in e["hits"])
            linhas.append(f"     trechos [{e['status']}]: {trechos}")
        elif t == "tool_start":
            linhas.append(f"     chamou {e['name']}({e['arguments']})")
        elif t == "tool_end":
            linhas.append(f"     retorno [{e['status']}]: " + json.dumps(e["result"], ensure_ascii=False)[:150])
        elif t == "model_end":
            uso = e.get("usage") or {}
            linhas.append(f"     modelo '{e['role']}': {e['duracao_ms']} ms, tokens {uso.get('input_tokens')}/{uso.get('output_tokens')}")
        elif t == "decisao":
            linhas.append(f"     DECISÃO: status={e['status']} | rota={e['rota']} | data da compra={e['as_of']} | versões usadas={e['versoes']}")
        elif t == "resposta":
            linhas.append(f"     resposta ao cliente: {(e['mensagem'] or '')[:220]}")
        elif t == "erro":
            linhas.append(f"     ERRO {e['categoria']}: {e['detalhe']}")
    return linhas


def mostrar_run(run_id: str) -> None:
    registro = carregar_run(run_id)
    print("\n".join(linhas_do_trace(registro)) if registro else f"run não encontrado: {run_id}")
