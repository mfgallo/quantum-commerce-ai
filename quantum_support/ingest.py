"""Lê manifest.json + .md e gera data/chunks.json (texto completo + metadados)."""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

from config import CHUNKS_PATH, DATA_DIR, MAX_PALAVRAS, MIN_PALAVRAS


def parse_vigencia(valor: str) -> tuple[str | None, str | None]:
    """'a/b' -> (a, b); 'a/' -> (a, None) = aberta; '' -> (None, None) = sem data."""
    if not valor:
        return None, None
    ini, _, fim = valor.partition("/")
    return ini or None, fim or None


def parse_versao(doc_id: str, titulo: str) -> str | None:
    """O manifest não tem versão: vem de 'versão 3' no título ou de '-v2' no doc_id."""
    match = re.search(r"vers[aã]o\s*(\d+)", titulo, re.I) or re.search(r"-v(\d+)$", doc_id)
    return match.group(1) if match else None


def n_palavras(texto: str) -> int:
    return len(texto.split())


def blocos(linhas: list[str]) -> list[str]:
    """Quebra em blocos por linha em branco. Tabela fica inteira; 'Situação comum' cola no bloco anterior."""
    saida, atual = [], []
    for linha in linhas + [""]:
        if linha.strip():
            atual.append(linha)
        elif atual:
            bloco = "\n".join(atual)
            if saida and bloco.lower().startswith("situação comum"):
                saida[-1] += "\n\n" + bloco
            else:
                saida.append(bloco)
            atual = []
    return saida


def secoes(md: str, titulo_doc: str) -> list[tuple[str, list[str]]]:
    """Divide por '## '; '###' fica dentro da seção como bloco de título."""
    atual, preambulo, resultado = None, [], []
    for linha in md.splitlines():
        if linha.startswith("# "):
            continue
        if linha.strip() == "---":
            continue
        if linha.startswith("## "):
            if atual:
                resultado.append(atual)
            atual = [linha[3:].strip(), preambulo + [""]]
            preambulo = []
        elif atual is None:
            preambulo.append(linha)
        else:
            atual[1].append(linha)
    if atual:
        resultado.append(atual)
    if not resultado:  # doc sem '##' (comunicados): uma seção só
        resultado = [[titulo_doc, preambulo]]
    return [(secao, blocos(linhas)) for secao, linhas in resultado]


def agrupar(bls: list[str]) -> list[str]:
    """Junta blocos até ~MAX_PALAVRAS; um título '###' sempre fica com o bloco seguinte."""
    unidades, i = [], 0
    while i < len(bls):
        bloco = bls[i]
        if bloco.startswith("#") and i + 1 < len(bls):
            bloco += "\n\n" + bls[i + 1]
            i += 1
        unidades.append(bloco)
        i += 1

    chunks, atual = [], []
    for unidade in unidades:
        if (atual
                and n_palavras("\n\n".join(atual + [unidade])) > MAX_PALAVRAS
                and n_palavras("\n\n".join(atual)) >= MIN_PALAVRAS):
            chunks.append("\n\n".join(atual))
            atual = []
        atual.append(unidade)
    if atual:
        chunks.append("\n\n".join(atual))
    return chunks


def construir_chunks(docs_dir: Path) -> list[dict]:
    manifest = json.loads((docs_dir / "manifest.json").read_text(encoding="utf-8"))
    chunks = []
    for doc_id, meta in manifest.items():
        md = (docs_dir / f"{doc_id}.md").read_text(encoding="utf-8")
        ini, fim = parse_vigencia(meta["vigencia"])
        versao = parse_versao(doc_id, meta["titulo"])
        n = 0
        for secao, bls in secoes(md, meta["titulo"]):
            for texto in agrupar(bls):
                n += 1
                chunks.append({
                    "chunk_id": f"{doc_id}#{n:03d}",
                    "doc_id": doc_id,
                    "titulo": meta["titulo"],
                    "secao": secao,
                    "texto": texto.strip(),
                    "publico": meta["publico"],
                    "vigencia_ini": ini,
                    "vigencia_fim": fim,
                    "versao": versao,
                })
    return chunks


def main() -> None:
    docs_dir = next(p.parent for p in DATA_DIR.rglob("manifest.json"))
    chunks = construir_chunks(docs_dir)
    CHUNKS_PATH.write_text(json.dumps(chunks, ensure_ascii=False, indent=2), encoding="utf-8")

    # checkpoint da fase 2
    for doc_id, n in Counter(c["doc_id"] for c in chunks).items():
        print(f"{doc_id}: {n}")
    print(f"total: {len(chunks)} chunks -> {CHUNKS_PATH}")

    secao3 = [c for c in chunks if c["doc_id"] == "pol-dev-03" and c["secao"].startswith("Seção 3.")]
    tem_tabela = any("| ---" in c["texto"] or "|---" in c["texto"] for c in secao3)
    print(f"pol-dev-03 Seção 3: {len(secao3)} chunk(s), com tabela: {tem_tabela}")


if __name__ == "__main__":
    main()
