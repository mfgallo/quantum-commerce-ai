"""Memória de longo prazo por cliente.

O que faz
---------
Quando um cliente abre um chamado, guardamos (em disco) um registro curto do que foi respondido. Se o MESMO
cliente abrir depois um chamado parecido, o grafo reconhece a repetição e a resposta nova começa pela resposta
anterior, resumida em uma frase.

Como funciona (tudo em código, sem chamar o modelo -> barato, determinístico e testável):
  1. chave        : `id_cliente` do chamado. Sem id_cliente não há memória (não dá para saber de quem é).
  2. "já abriu?"  : mesmo produto (quando os dois chamados trazem o produto) E texto parecido. A semelhança é o
                    índice de Jaccard entre os conjuntos de palavras relevantes dos dois textos (0 a 1).
  3. resumo       : a primeira frase da mensagem que o cliente recebeu, cortada em RESUMO_MAX caracteres.
                    Junto vão os próximos passos e as fontes da resposta, para reconstruí-la depois.
  5. quando acha  : o grafo PULA todo o fluxo (validar, classificar, RAG...) e a resposta é montada só com o que
                    estava na memória (`resposta_da_memoria`), sem chamar o modelo.
  4. o que grava  : só desfechos reais (resolvido, impossivel, encaminhado_humano). "aguardando_dados" e "erro"
                    não entram: a resposta deles não é uma decisão que valha repetir.

Onde fica: um JSON em `memoria/memoria_clientes.json` (pasta ao lado de runs/). Tem texto de cliente: não versionar.
Troque o caminho com a variável de ambiente AGENT_MEMORIA_PATH (os testes usam isso para não sujar a memória real).
"""

from __future__ import annotations

import json
import os
import re
import threading
import unicodedata
from datetime import datetime
from pathlib import Path

from config import ROOT

MEMORIA_PATH = Path(os.environ.get("AGENT_MEMORIA_PATH") or ROOT.parent / "memoria" / "memoria_clientes.json")

LIMIAR_SIMILARIDADE = 0.35     # abaixo disso os textos são considerados assuntos diferentes
RESUMO_MAX = 220               # tamanho máximo do resumo conciso (caracteres)
MAX_POR_CLIENTE = 20           # os mais antigos saem primeiro: a memória não cresce sem limite
STATUS_MEMORIZAVEIS = {"resolvido", "impossivel", "encaminhado_humano"}

_TRAVA = threading.Lock()      # evita duas gravações simultâneas corromperem o arquivo

# Palavras muito comuns que não dizem nada sobre o assunto (ficam de fora da comparação).
_STOP = {"para", "com", "que", "uma", "uns", "umas", "por", "mais", "mas", "como", "foi", "fui", "tem", "ter",
         "nao", "não", "meu", "minha", "meus", "minhas", "esse", "essa", "isso", "este", "esta", "isto", "ele",
         "ela", "dos", "das", "nos", "nas", "pelo", "pela", "ate", "já", "ja", "muito", "muita", "sobre", "ainda",
         "quando", "onde", "quero", "preciso", "gostaria", "favor", "boa", "bom", "tarde", "noite", "dia"}


def _sem_acento(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")


def palavras(texto: str | None) -> list[str]:
    """Palavras relevantes do texto: minúsculas, sem acento, só letras/números, 4+ letras, sem stopwords."""
    base = _sem_acento((texto or "").lower())
    achadas = re.findall(r"[a-z0-9]{4,}", base)
    stop = {_sem_acento(s) for s in _STOP}
    return sorted({p for p in achadas if p not in stop})


def similaridade(a: list[str], b: list[str]) -> float:
    """Jaccard: |interseção| / |união|. 1.0 = mesmas palavras, 0.0 = nada em comum."""
    sa, sb = set(a), set(b)
    return len(sa & sb) / len(sa | sb) if sa and sb else 0.0


def resumir(mensagem: str | None) -> str:
    """Versão concisa da resposta: a 1ª frase, cortada em RESUMO_MAX caracteres (sem inventar nada)."""
    texto = re.sub(r"\s+", " ", mensagem or "").strip()
    if not texto:
        return ""
    frase = re.split(r"(?<=[.!?])\s", texto, maxsplit=1)[0]
    if len(frase) > RESUMO_MAX:
        frase = frase[:RESUMO_MAX].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return frase


# ---------- armazenamento ----------
def _ler() -> dict:
    try:
        return json.loads(MEMORIA_PATH.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}          # arquivo ausente ou corrompido: começa vazio, nunca derruba o atendimento


def _gravar(dados: dict) -> None:
    MEMORIA_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporario = MEMORIA_PATH.with_suffix(".tmp")
    temporario.write_text(json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(temporario, MEMORIA_PATH)      # troca atômica: o arquivo nunca fica pela metade


def _produto(chamado: dict) -> str:
    return _sem_acento(str(chamado.get("nome_produto") or "")).lower().strip()


# ---------- API usada pelo grafo ----------
def buscar_anterior(chamado: dict) -> dict | None:
    """Devolve a memória do chamado anterior mais parecido do mesmo cliente, ou None se não houver."""
    cliente = chamado.get("id_cliente")
    if not cliente:
        return None
    novas = palavras(chamado.get("texto_reclamacao"))
    produto = _produto(chamado)
    melhor, melhor_score = None, 0.0
    for reg in _ler().get(str(cliente), []):
        if produto and reg.get("produto") and produto != reg["produto"]:
            continue                                  # produto diferente = outro assunto
        score = similaridade(novas, reg.get("palavras", []))
        if score >= LIMIAR_SIMILARIDADE and score > melhor_score:
            melhor, melhor_score = reg, score
    return {**melhor, "similaridade": round(melhor_score, 2)} if melhor else None


def registrar(chamado: dict, resposta_final: dict, run_id: str | None = None) -> bool:
    """Grava o desfecho do chamado na memória do cliente. Devolve True se gravou."""
    cliente = chamado.get("id_cliente")
    if not cliente or resposta_final.get("status") not in STATUS_MEMORIZAVEIS or not resposta_final.get("mensagem"):
        return False
    registro = {
        "id_reclamacao": chamado.get("id_reclamacao"),
        "run_id": run_id,
        "quando": datetime.now().isoformat(timespec="seconds"),
        "status": resposta_final["status"],
        "produto": _produto(chamado),
        "palavras": palavras(chamado.get("texto_reclamacao")),
        "resumo": resumir(resposta_final["mensagem"]),
        "proximos_passos": list(resposta_final.get("proximos_passos") or []),
        "fontes": list(resposta_final.get("fontes") or []),
    }
    with _TRAVA:
        dados = _ler()
        lista = [r for r in dados.get(str(cliente), []) if r.get("id_reclamacao") != registro["id_reclamacao"]]
        dados[str(cliente)] = (lista + [registro])[-MAX_POR_CLIENTE:]    # mesmo chamado regravado substitui o antigo
        _gravar(dados)
    return True


def resposta_da_memoria(anterior: dict) -> dict:
    """Monta a resposta ao cliente SÓ com o que estava na memória (sem modelo): o resumo conciso da resposta
    anterior, mais os próximos passos e as fontes que foram dados na época. Mantém o status do desfecho antigo."""
    return {
        "status": anterior["status"],
        "mensagem": f"Você já abriu uma solicitação parecida antes. {anterior['resumo']}",
        "proximos_passos": list(anterior.get("proximos_passos") or []),
        "fontes": list(anterior.get("fontes") or []),
    }