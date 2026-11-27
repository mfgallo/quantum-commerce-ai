"""Embeddings dos chunks: salvos em arquivo (modo local) ou enviados ao Supabase (pgvector).

    python quantum_support/vectorstore.py local      # gera data/embeddings.npz
    python quantum_support/vectorstore.py supabase   # envia os chunks ao Supabase

Recursos pesados (modelo, cliente Supabase) são criados sob demanda: o modo TF-IDF não precisa deles.
"""

from __future__ import annotations

import json
import os
import sys
from functools import lru_cache

import numpy as np

from config import CHUNKS_PATH, EMBED_MODEL, EMBEDDINGS_PATH, load_environment


@lru_cache(maxsize=1)
def get_model():
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(EMBED_MODEL)


@lru_cache(maxsize=1)
def get_client():
    from supabase import create_client

    load_environment()
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        raise RuntimeError("Defina SUPABASE_URL e SUPABASE_SERVICE_KEY no .env")
    return create_client(url, key)


def embed(textos):
    """Uma linha por texto, na mesma ordem."""
    return get_model().encode(textos, show_progress_bar=False, convert_to_numpy=True)


def _ler_chunks() -> list[dict]:
    return json.loads(CHUNKS_PATH.read_text(encoding="utf-8"))


# ---------- modo local ----------
def gerar_embeddings_local(chunks: list[dict] | None = None) -> None:
    chunks = chunks or _ler_chunks()
    ids = np.array([c["chunk_id"] for c in chunks])
    np.savez(EMBEDDINGS_PATH, ids=ids, vetores=embed([c["texto"] for c in chunks]))
    print(f"embeddings: {len(chunks)} vetores -> {EMBEDDINGS_PATH}")


def carregar_embeddings(chunks: list[dict]) -> np.ndarray:
    """Devolve a matriz de vetores, na ordem de `chunks`. Sem fallback silencioso se estiver desatualizada."""
    if not EMBEDDINGS_PATH.exists():
        raise FileNotFoundError(f"{EMBEDDINGS_PATH} não existe. Rode: python quantum_support/vectorstore.py local")
    dados = np.load(EMBEDDINGS_PATH)
    if list(dados["ids"]) != [c["chunk_id"] for c in chunks]:
        raise ValueError("embeddings.npz não bate com chunks.json. Rode: python quantum_support/vectorstore.py local")
    return dados["vetores"]


# ---------- modo Supabase ----------
def upload(chunks: list[dict], lote: int = 50) -> None:
    """Upsert em lotes: rodar de novo atualiza em vez de duplicar (chave = chunk_id)."""
    vetores = embed([c["texto"] for c in chunks])
    linhas = [{**c, "embedding": v.tolist()} for c, v in zip(chunks, vetores)]
    client = get_client()
    for i in range(0, len(linhas), lote):
        client.table("chunks").upsert(linhas[i:i + lote], on_conflict="chunk_id").execute()


def main(modo: str) -> None:
    chunks = _ler_chunks()
    if modo == "local":
        gerar_embeddings_local(chunks)
    elif modo == "supabase":
        upload(chunks)
        total = get_client().table("chunks").select("chunk_id", count="exact").execute().count
        print(f"chunks no Supabase: {total} | esperado: {len(chunks)}")
    else:
        raise SystemExit("Uso: python quantum_support/vectorstore.py local|supabase")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
