"""Busca com filtro de público e vigência ANTES do ranking. Origem local ou Supabase; ranking TF-IDF ou híbrido."""

from __future__ import annotations

import json
import os
import re
from functools import lru_cache

import numpy as np

from config import (BACKEND_PADRAO, CHUNKS_PATH, METODO_PADRAO, PESO_DENSO, PUBLICO_PADRAO, TOP_K,
                    load_environment)


def tokeniza(texto: str) -> list[str]:
    return re.findall(r"\w+", texto.lower())


def minmax(valores) -> np.ndarray:
    """Leva os scores para 0..1. Se todos forem iguais, devolve zeros."""
    valores = np.asarray(valores, dtype=float)
    if len(valores) == 0 or valores.max() == valores.min():
        return np.zeros_like(valores)
    return (valores - valores.min()) / (valores.max() - valores.min())


def vigente(chunk: dict, as_of: str | None) -> bool:
    """vigencia_fim é o ÚLTIMO dia válido (inclusivo). None = aberta/sem data. as_of None = todas as versões."""
    if as_of is None:
        return True
    ini, fim = chunk["vigencia_ini"], chunk["vigencia_fim"]
    return (ini is None or ini <= as_of) and (fim is None or as_of <= fim)   # 'AAAA-MM-DD' compara como texto


@lru_cache(maxsize=1)
def _chunks() -> list[dict]:
    return json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))


def _elegiveis_local(query: str, as_of: str | None, publicos, precisa_cosseno: bool, docs=None):
    """Filtra em Python (chunks.json). O cosseno só é calculado se o método híbrido pedir.
    docs: tupla de prefixos de doc_id (documentos-alvo da área). None = todos."""
    chunks = _chunks()
    idx = [i for i, c in enumerate(chunks)
           if c["publico"] in publicos and vigente(c, as_of) and (docs is None or c["doc_id"].startswith(docs))]
    rows = [chunks[i] for i in idx]
    cos = None
    if precisa_cosseno and rows:
        from vectorstore import carregar_embeddings, embed

        vetores = carregar_embeddings(chunks)[idx]
        q = embed(query)
        cos = vetores @ q / (np.linalg.norm(vetores, axis=1) * np.linalg.norm(q) + 1e-8)
    return rows, cos


def _elegiveis_supabase(query: str, as_of: str | None, publicos, precisa_cosseno: bool, docs=None):
    """Filtra no banco (função match_chunks) e já recebe o cosseno de cada elegível.
    O filtro por documentos-alvo é aplicado aqui em Python, ainda antes do ranking."""
    from vectorstore import embed, get_client

    rows = get_client().rpc("match_chunks", {
        "query_embedding": embed(query).tolist(),
        "as_of": as_of,
        "publicos": list(publicos),
    }).execute().data
    if docs is not None:
        rows = [r for r in rows if r["doc_id"].startswith(docs)]
    cos = np.array([r["similarity"] for r in rows]) if rows else None
    return rows, cos


def search(query: str, as_of: str | None, publico_permitido=PUBLICO_PADRAO, top_k: int = TOP_K,
           metodo: str | None = None, backend: str | None = None, docs: tuple | None = None) -> dict:
    """as_of: data da compra ('AAAA-MM-DD'), nunca 'hoje'. None = todas as versões (perguntas históricas).
    metodo: 'tfidf' ou 'hibrido'. backend: 'local' ou 'supabase'. Padrões em config.py / RAG_METODO / RAG_BACKEND.
    docs: prefixos de doc_id para restringir a busca aos documentos-alvo de uma área (filtro ANTES do ranking)."""
    load_environment()
    metodo = metodo or os.getenv("RAG_METODO", METODO_PADRAO)
    backend = backend or os.getenv("RAG_BACKEND", BACKEND_PADRAO)
    as_of = None if as_of is None else str(as_of)[:10]

    if not isinstance(query, str) or not query.strip():
        return {"status": "invalid_query", "as_of": as_of, "hits": []}

    elegiveis = {"local": _elegiveis_local, "supabase": _elegiveis_supabase}[backend]
    rows, cos = elegiveis(query, as_of, publico_permitido, metodo == "hibrido", docs)
    if not rows:
        return {"status": "no_results", "as_of": as_of, "hits": []}

    textos = [r["texto"] for r in rows]
    if metodo == "tfidf":
        from sklearn.feature_extraction.text import TfidfVectorizer

        vetorizador = TfidfVectorizer(strip_accents="unicode", ngram_range=(1, 2))
        matriz = vetorizador.fit_transform(textos)
        score = (matriz @ vetorizador.transform([query]).T).toarray().ravel()
    elif metodo == "hibrido":
        from rank_bm25 import BM25Okapi

        bm25 = np.array(BM25Okapi([tokeniza(t) for t in textos]).get_scores(tokeniza(query)))
        score = PESO_DENSO * minmax(cos) + (1 - PESO_DENSO) * minmax(bm25)
    else:
        raise ValueError(f"metodo desconhecido: {metodo!r} (use 'tfidf' ou 'hibrido')")

    ordem = np.argsort(score)[::-1][:top_k]
    hits = [{
        "chunk_id": rows[i]["chunk_id"],
        "doc_id": rows[i]["doc_id"],
        "titulo": rows[i]["titulo"],
        "secao": rows[i]["secao"],
        "versao": rows[i]["versao"],
        "vigencia_ini": rows[i]["vigencia_ini"],
        "vigencia_fim": rows[i]["vigencia_fim"],
        "score": round(float(score[i]), 4),
        "texto": rows[i]["texto"],
    } for i in ordem]
    return {
        "status": "ok",
        "as_of": as_of,
        "metodo": metodo,
        "backend": backend,
        "n_elegiveis": len(rows),
        "ranking_degenerado": bool(np.ptp(score) == 0),  # True = todos empatados, desconfie
        "hits": hits,
    }


def checkpoint() -> None:
    """Prova da fase 3: o teto do plano padrão muda com a data da compra."""
    pergunta = "qual o teto de ressarcimento do plano padrão?"
    for data, esperado in [("2026-03-10", "2.000"), ("2026-08-01", "4.000")]:
        resultado = search(pergunta, data, top_k=5)
        achou = any(esperado in h["texto"] for h in resultado["hits"])
        docs = [(h["doc_id"], h["versao"]) for h in resultado["hits"]]
        print(f"as_of={data}: R$ {esperado} nos hits? {achou} | {docs}")


if __name__ == "__main__":
    checkpoint()
