"""Cliente do modelo: único ponto de acesso, com contagem de chamadas, tokens e eventos de trace."""

from __future__ import annotations

import threading
import time

from langchain_openai import ChatOpenAI

from config import MODEL_TIMEOUT_S, configured_model, load_environment


load_environment()

EVENTOS: list[dict] = []   # o trace da execução em curso; trace.py grava em runs/<run_id>.json
METRICAS = {"model_calls": 0, "input_tokens": 0, "output_tokens": 0}
RUN = {"id": None, "seq": 0, "ouvinte": None}
_TRAVA_EVENTOS = threading.Lock()   # nós em paralelo (graph.py) emitem de threads diferentes
_NO = threading.local()             # qual nó a thread atual está executando


def definir_no(nome: str | None) -> None:
    """Chamada por graph.py ao entrar/sair de um nó. Todo evento emitido na thread leva o nome do nó em `no`,
    para o trace atribuir cada evento ao nó certo mesmo com dois nós rodando ao mesmo tempo."""
    _NO.nome = nome


def iniciar_run(run_id: str, ouvinte=None) -> None:
    """Começa uma execução nova: zera a lista de eventos e a ordem. Chamada só por tracing.py, sob trava.
    ouvinte: função opcional chamada com cada evento no instante em que ele acontece (tempo real no frontend)."""
    RUN["id"], RUN["seq"], RUN["ouvinte"] = run_id, 0, ouvinte
    EVENTOS.clear()


def emit(tipo: str, **dados) -> None:
    """Todo evento leva o run_id e a ordem em que aconteceu (seq). Use categoria=..., e não tipo=..., para subtipos."""
    with _TRAVA_EVENTOS:         # seq e a lista andam juntos: a ordem dos eventos continua coerente com threads
        RUN["seq"] += 1
        evento = {"ts": time.time(), "run_id": RUN["id"], "seq": RUN["seq"], "tipo": tipo,
                  "no": getattr(_NO, "nome", None), **dados}
        EVENTOS.append(evento)
        if RUN["ouvinte"] is not None:
            try:
                RUN["ouvinte"](evento)
            except Exception:    # quem escuta (o streaming) nunca pode derrubar a execução do atendimento
                RUN["ouvinte"] = None


def make_model() -> ChatOpenAI:
    """Mesmo molde de Aula_03/agents.py: cliente criado só na hora da chamada."""
    return ChatOpenAI(model=configured_model(), reasoning_effort="none", timeout=MODEL_TIMEOUT_S,
                      max_retries=0, max_tokens=900)


def model_call(role: str, messages: list, schema):
    """Único ponto de acesso ao modelo: conta, mede tokens e registra eventos."""
    METRICAS["model_calls"] += 1
    emit("model_start", role=role, messages=[m.model_dump() for m in messages])
    t0 = time.perf_counter()
    r = make_model().with_structured_output(schema, include_raw=True).invoke(messages)
    if r["parsed"] is None:                      # sem fallback silencioso
        raise ValueError(f"Resposta estruturada inválida: {r['parsing_error']}")
    uso = getattr(r["raw"], "usage_metadata", None) or {}
    METRICAS["input_tokens"] += uso.get("input_tokens", 0)
    METRICAS["output_tokens"] += uso.get("output_tokens", 0)
    emit("model_end", role=role, saida=r["parsed"].model_dump(), usage=uso,
         duracao_ms=round((time.perf_counter() - t0) * 1000))
    return r["parsed"]


def tool_call_model(role: str, messages: list, tools: list):
    """Como model_call, mas com ferramentas. tool_choice='required': o modelo TEM que chamar uma."""
    METRICAS["model_calls"] += 1
    emit("model_start", role=role, messages=[m.model_dump() for m in messages],
         tool_names=[t.name for t in tools])
    t0 = time.perf_counter()
    resp = make_model().bind_tools(tools, tool_choice="required").invoke(messages)
    uso = getattr(resp, "usage_metadata", None) or {}
    METRICAS["input_tokens"] += uso.get("input_tokens", 0)
    METRICAS["output_tokens"] += uso.get("output_tokens", 0)
    emit("model_end", role=role, text=str(resp.content or ""), tool_calls=resp.tool_calls,
         usage=uso, duracao_ms=round((time.perf_counter() - t0) * 1000))
    return resp
