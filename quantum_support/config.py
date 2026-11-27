"""Constantes e ambiente do quantum_support."""

from __future__ import annotations

from pathlib import Path


ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
CHUNKS_PATH = DATA_DIR / "chunks.json"
RUNS_DIR = ROOT / "runs"                        # um JSON por execução (não versionar: tem texto de clientes)
EMBEDDINGS_PATH = DATA_DIR / "embeddings.npz"   # vetores + chunk_id, na mesma ordem de chunks.json

DATASET_URL = "https://raw.githubusercontent.com/thiagonogueira/datasets/main/quantum-commerce/"
ARQUIVOS = [
    "central-documentos.zip",
    "chamados-200.csv",
    "chamados-resolvidos-20.csv",
    "perguntas-problematicas.csv",
    "perguntas-referencia.csv",
]

# chunking (fase 2)
MIN_PALAVRAS = 200
MAX_PALAVRAS = 500

# índice vetorial (fase 2) e busca (fase 3)
EMBED_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
EMBED_DIM = 384          # precisa bater com vector(384) em schema.sql
PESO_DENSO = 0.5         # score = PESO_DENSO * cosseno + (1 - PESO_DENSO) * BM25
TOP_K = 3
# Origem dos dados da busca: "local" (chunks.json + embeddings.npz, sem serviço externo) ou "supabase".
# Método de ranking: "tfidf" (só scikit-learn) ou "hibrido" (embeddings + BM25). Variáveis de ambiente
# RAG_BACKEND e RAG_METODO sobrescrevem estes padrões.
BACKEND_PADRAO = "local"
METODO_PADRAO = "tfidf"
# "revogada" entra porque a v2 da POL DEV 03 (teto R$ 2.000) está marcada assim no manifest.
# O filtro de vigência só a deixa passar quando a data da compra cai dentro do período dela.
PUBLICO_PADRAO = ("cliente", "revogada")

# frontend (fase 10)
HOST = "127.0.0.1"
PORT = 5010
MAX_TEXTO_CHARS = 4_000   # limite do texto da reclamação

# modelo (fase 4)
MODEL = "gpt-5.6-luna"
MODEL_TIMEOUT_S = 30
LIMIAR_CONFIANCA = 0.6   # abaixo disso o classificador manda para "esclarecer"


def configured_model() -> str:
    import os

    return os.getenv("OPENAI_MODEL", MODEL).strip() or MODEL


def load_environment() -> None:
    """Ambiente do processo > .env da raiz do projeto > .env dentro de quantum_support."""
    from dotenv import load_dotenv

    load_dotenv(ROOT.parent / ".env", override=False)
    load_dotenv(ROOT / ".env", override=False)
