"""API Flask do atendimento. O frontend (TanStack Start) fica em ../frontend e roda à parte (npm run dev).

    python quantum_support/app.py   ->   http://127.0.0.1:5010

Rotas:
    POST /api/chamado/stream   executa o grafo e TRANSMITE os eventos em tempo real (Server-Sent Events)
    POST /api/chamado          executa o grafo e devolve só o resultado final
    GET  /api/grafo            topologia do grafo (nós e arestas), lida do próprio LangGraph
    GET  /api/trace/<run_id>   visão de auditoria de uma execução já gravada
    GET  /api/exemplos, /api/exemplo/<id>   chamados do CSV para o botão "carregar exemplo"

A resposta do cliente não traz rota, ids internos nem scores.
"""

from __future__ import annotations

import csv
import json
import os
import queue
import threading
import uuid
from functools import lru_cache

from flask import Flask, Response, jsonify, request, stream_with_context

from config import DATA_DIR, HOST, MAX_TEXTO_CHARS, PORT
from graph import grafo
from tracing import carregar_run, duracoes_por_no, evento_publico, executar_com_trace, linhas_do_trace

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024     # corpo de requisição pequeno

PLANOS = ("padrao", "premium")
CATEGORIAS = ("brinquedo", "game", "livro", "maquiagem", "outros")
TIPOS_VENDEDOR = ("loja_oficial", "vendedor")
# Campos do chamado que o grafo conhece. Nunca entram: classe (gabarito) e categoria_informada_cliente.
CAMPOS_CHAMADO = ("id_reclamacao", "id_cliente", "texto_reclamacao", "nome_produto", "descricao_produto", "categoria_produto",
                  "preco", "vendedor", "tipo_vendedor", "tipo_cliente", "data_compra", "data_abertura")


# ---------- CORS (só para o frontend separado, central-de-suporte-ia, quando ele chama este servidor direto) ----------
# Em desenvolvimento o `vite dev` encaminha /api por proxy e CORS nem é necessário. Para chamar de outra origem,
# liste-a em AGENT_CORS_ORIGINS (separadas por vírgula). Padrão: nenhuma origem (comportamento anterior).
ORIGENS_PERMITIDAS = {o.strip() for o in os.environ.get("AGENT_CORS_ORIGINS", "").split(",") if o.strip()}


@app.after_request
def _cors(resposta):
    origem = request.headers.get("Origin")
    if origem and origem in ORIGENS_PERMITIDAS:
        resposta.headers["Access-Control-Allow-Origin"] = origem
        resposta.headers["Access-Control-Allow-Headers"] = "Content-Type"
        resposta.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        resposta.headers["Vary"] = "Origin"
    return resposta


@app.route("/api/<path:_>", methods=["OPTIONS"])
def _preflight(_):
    return "", 204


# ---------- entrada ----------
def _texto(valor, limite: int = 120) -> str | None:
    if valor is None:
        return None
    s = str(valor).strip()[:limite]
    return s or None


def _preco(valor) -> float | None:
    try:
        numero = float(str(valor).strip().replace(",", "."))
    except (TypeError, ValueError):
        return None
    return numero if numero > 0 else None


def normalizar_chamado(dados) -> tuple[dict | None, str | None]:
    """Transforma o corpo recebido em um chamado completo (campo ausente = None). Devolve (chamado, erro)."""
    if not isinstance(dados, dict):
        return None, "Corpo da requisição inválido."
    texto = dados.get("texto_reclamacao")
    texto = texto.strip() if isinstance(texto, str) else None
    if texto and len(texto) > MAX_TEXTO_CHARS:
        return None, f"O texto passa de {MAX_TEXTO_CHARS} caracteres."
    plano = _texto(dados.get("tipo_cliente"))
    categoria = _texto(dados.get("categoria_produto"))
    tipo_vendedor = _texto(dados.get("tipo_vendedor"))
    chamado ={campo: None for campo in CAMPOS_CHAMADO}
    chamado.update({
        "id_reclamacao": _texto(dados.get("id_reclamacao"), 20) or f"WEB-{uuid.uuid4().hex[:6]}",
        "id_cliente": _texto(dados.get("id_cliente"), 40),     # chave da memória de longo prazo (opcional)
        "texto_reclamacao": texto,
        "nome_produto": _texto(dados.get("nome_produto")),
        "categoria_produto": categoria if categoria in CATEGORIAS else None,
        "preco": _preco(dados.get("preco")),
        "tipo_cliente": plano if plano in PLANOS else None,
        "data_compra": _texto(dados.get("data_compra"), 20),
        "data_abertura": _texto(dados.get("data_abertura"), 20),
        "descricao_produto": _texto(dados.get("descricao_produto"), 500),
        "vendedor": _texto(dados.get("vendedor")),
        "tipo_vendedor": tipo_vendedor if tipo_vendedor in TIPOS_VENDEDOR else None,
    })
    return chamado, None


@lru_cache(maxsize=1)
def _exemplos() -> dict[str, dict]:
    """Chamados do CSV para o botão 'carregar exemplo'. A coluna classe (gabarito) NÃO é carregada."""
    with (DATA_DIR / "chamados-200.csv").open(encoding="utf-8") as arquivo:
        linhas = list(csv.DictReader(arquivo, delimiter=";"))
    saida = {}
    for linha in linhas:
        chamado = {campo: linha.get(campo) or None for campo in CAMPOS_CHAMADO}
        chamado["preco"] = _preco(linha.get("preco"))
        saida[linha["id_reclamacao"]] = chamado
    return saida


# ---------- saída ----------
def _resposta_cliente(estado: dict, run_id: str) -> dict:
    """Visão do CLIENTE: sem rota, sem ids internos, sem scores."""
    resposta = estado["resposta_final"]
    lacunas = estado.get("lacunas") or {"faltando": [], "conflitos": []}
    return {
        "run_id": run_id,
        "status": resposta["status"],
        "mensagem": resposta["mensagem"],
        "proximos_passos": resposta["proximos_passos"],
        "fontes": resposta["fontes"],
        "o_que_falta": lacunas["faltando"] + lacunas["conflitos"],
    }


def _sse(evento: str, dados: dict) -> str:
    """Um quadro do protocolo Server-Sent Events: 'event: nome' + 'data: json' + linha em branco."""
    return f"event: {evento}\ndata: {json.dumps(dados, ensure_ascii=False, default=str)}\n\n"


def _transmitir(chamado: dict):
    """Roda o grafo numa thread e entrega os eventos, um a um, à medida que acontecem."""
    fila: queue.Queue = queue.Queue()

    def trabalhar() -> None:
        try:
            estado, run_id = executar_com_trace(chamado, ouvinte=lambda e: fila.put(("evento", evento_publico(e))))
            fila.put(("resultado", _resposta_cliente(estado, run_id)))
        except Exception as erro:                 # falha fora do grafo: o navegador precisa saber que acabou
            fila.put(("falha", {"erro": f"{type(erro).__name__}: {erro}"[:200]}))
        finally:
            fila.put(None)

    threading.Thread(target=trabalhar, daemon=True).start()
    yield _sse("aberto", {"mensagem": "conectado"})
    while True:
        try:
            item = fila.get(timeout=10)
        except queue.Empty:
            yield ": ping\n\n"                     # comentário SSE: mantém a conexão viva enquanto o modelo pensa
            continue
        if item is None:
            return
        yield _sse(*item)


# ---------- rotas da API ----------
@app.get("/api/exemplos")
def listar_exemplos():
    return jsonify([{"id": i, "resumo": (c["texto_reclamacao"] or "")[:70]} for i, c in sorted(_exemplos().items())])


@app.get("/api/exemplo/<id_reclamacao>")
def pegar_exemplo(id_reclamacao: str):
    chamado = _exemplos().get(id_reclamacao)
    if chamado is None:
        return jsonify({"erro": "Exemplo não encontrado."}), 404
    return jsonify(chamado)


@app.get("/api/grafo")
def topologia():
    """Nós e arestas do grafo, lidos do LangGraph: o diagrama do frontend nunca fica defasado em relação ao graph.py."""
    g = grafo.get_graph()
    return jsonify({
        "nos": list(g.nodes),
        "arestas": [{"origem": e.source, "destino": e.target, "condicional": bool(e.conditional)} for e in g.edges],
    })


@app.post("/api/chamado/stream")
def abrir_chamado_stream():
    chamado, erro = normalizar_chamado(request.get_json(silent=True))
    if erro:
        return jsonify({"erro": erro}), 400
    return Response(stream_with_context(_transmitir(chamado)), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.post("/api/chamado")
def abrir_chamado():
    chamado, erro = normalizar_chamado(request.get_json(silent=True))
    if erro:
        return jsonify({"erro": erro}), 400
    estado, run_id = executar_com_trace(chamado)
    return jsonify(_resposta_cliente(estado, run_id))


@app.get("/api/trace/<run_id>")
def pegar_trace(run_id: str):
    registro = carregar_run(run_id)
    if registro is None:
        return jsonify({"erro": "Execução não encontrada."}), 404
    return jsonify({                       # visão de AUDITORIA
        "run_id": registro["run_id"], "status": registro["status"], "caminho": registro["caminho"],
        "no_com_falha": registro.get("no_com_falha"),
        "metricas": registro["metricas"], "duracoes": duracoes_por_no(registro), "linhas": linhas_do_trace(registro),
    })


if __name__ == "__main__":
    app.run(host=HOST, port=PORT, debug=False)
