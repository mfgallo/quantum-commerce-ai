"""Fase 12: avaliação do atendimento com os chamados do CSV.

    python quantum_support/evaluate.py                      # só mostra o plano (não chama o modelo)
    python quantum_support/evaluate.py --n 10 --executar    # roda 10 chamados (GASTA API)
    python quantum_support/evaluate.py --n 200 --executar   # amplia: reaproveita os já feitos
    python quantum_support/evaluate.py --n 10 --so-relatorio

Saídas em quantum_support/avaliacao/<nome>/: resultados.jsonl, resumo.json, relatorio.md, erros.csv
(resultados e erros têm texto de clientes: não versionar nem pôr no zip).

Depois de mudar prompt, grafo ou busca, use outro --nome: os resultados salvos são reaproveitados por chamado.
A coluna `classe` (gabarito) é usada SÓ aqui, para comparar; ela nunca entra no fluxo.
"""

from __future__ import annotations

import argparse
import csv
import json

# >>> NUCLEO (a mesma lógica vai para o notebook, célula 12.1)
import json
import random
from collections import Counter
from pathlib import Path
from statistics import mean, median

# Classe do CSV (gabarito) -> rotas consideradas corretas. O CSV tem 7 classes e o grafo tem outras rotas.
ROTAS_ESPERADAS = {
    "artigo_proibido":         {"artigo_proibido"},
    "devolucao_ressarcimento": {"devolucao_ressarcimento"},
    "entrega":                 {"entrega"},
    "divergente_defeito":      {"divergente", "defeito"},
    "falsificado":             {"encaminhamento_humano"},
    "fraude_vendedor":         {"encaminhamento_humano"},
    "outros":                  {"encaminhamento_humano"},
}

# O que o fluxo recebe. Ficam de fora: classe e categoria_informada_cliente (gabarito / não confiável) e
# id_cliente: sem ele a memória não é lida nem gravada, e cada chamado é avaliado isoladamente.
CAMPOS_AVALIACAO = ("id_reclamacao", "texto_reclamacao", "nome_produto", "descricao_produto", "categoria_produto",
                    "preco", "vendedor", "tipo_vendedor", "tipo_cliente", "data_compra", "data_abertura")

PUBLICOS_PERMITIDOS = ("cliente", "revogada")
MAX_ERROS_SEGUIDOS = 3      # chave errada ou modelo fora do ar: parar antes de varrer a amostra toda


def amostrar(linhas: list[dict], n: int, semente: int = 42) -> list[dict]:
    """Amostra equilibrada: um chamado de cada classe por rodada. Com a mesma semente, a amostra de 10 está
    contida na de 50, então ampliar reaproveita o que já foi pago."""
    sorteio = random.Random(semente)
    grupos: dict[str, list] = {}
    for linha in sorted(linhas, key=lambda x: str(x["id_reclamacao"])):
        grupos.setdefault(linha["classe"], []).append(linha)
    for classe in sorted(grupos):
        sorteio.shuffle(grupos[classe])
    escolhidos = []
    while len(escolhidos) < n and any(grupos.values()):
        for classe in sorted(grupos):
            if grupos[classe] and len(escolhidos) < n:
                escolhidos.append(grupos[classe].pop())
    return escolhidos


def _limpo(valor):
    """Tipos simples: NaN/NaT/'' -> None, datas -> 'AAAA-MM-DD', números do numpy -> Python."""
    if valor is None or valor != valor or (isinstance(valor, str) and not valor.strip()):
        return None
    if hasattr(valor, "strftime"):
        return valor.strftime("%Y-%m-%d")
    return valor.item() if hasattr(valor, "item") else valor


def preparar_chamado(linha: dict) -> dict:
    chamado = {campo: _limpo(linha.get(campo)) for campo in CAMPOS_AVALIACAO}
    if isinstance(chamado["preco"], str):                       # no CSV cru o decimal é vírgula
        chamado["preco"] = float(chamado["preco"].replace(",", "."))
    return chamado


def analisar_run(linha: dict, registro: dict, chunks_por_id: dict) -> dict:
    """Tira as medidas de UMA execução lendo só o trace gravado (runs/<run_id>.json)."""
    eventos = registro["eventos"]

    def de(tipo):
        return [e for e in eventos if e["tipo"] == tipo]

    classificacao = (de("classificacao") or [{}])[-1]
    rota = classificacao.get("rota")
    buscas, resultados_busca = de("rag_query"), de("rag_hits")
    as_of = buscas[-1]["as_of"] if buscas else None
    hits = [h for e in resultados_busca for h in e["hits"]]

    # integridade da busca: todo trecho recuperado é de público permitido e estava vigente na data da compra?
    violacoes = []
    for h in hits:
        c = chunks_por_id.get(h["chunk_id"])
        if c is None:
            violacoes.append(f"{h['chunk_id']}: trecho desconhecido")
            continue
        if c["publico"] not in PUBLICOS_PERMITIDOS:
            violacoes.append(f"{h['chunk_id']}: público {c['publico']}")
        ini, fim = c["vigencia_ini"], c["vigencia_fim"]
        if as_of and ((ini and as_of < ini) or (fim and as_of > fim)):
            violacoes.append(f"{h['chunk_id']}: fora da vigência em {as_of}")

    modelo = de("model_end")
    lacunas = [item for e in modelo if str(e.get("role", "")).startswith("subagente_")
               for item in (e.get("saida") or {}).get("lacunas", [])]
    classe = linha["classe"]
    return {
        "id_reclamacao": str(linha["id_reclamacao"]),
        "run_id": registro["run_id"],
        "classe": classe,
        "rota": rota,                                             # None = não chegou a classificar
        "confianca": classificacao.get("confianca"),
        "motivo": classificacao.get("motivo"),
        "acertou": rota in ROTAS_ESPERADAS[classe],
        "status": registro["status"],
        "caminho": [e["node"] for e in de("node_start")],
        "ferramenta_ok": any(e.get("status") == "ok" for e in de("tool_end")),
        "rag_ok": any(e["status"] == "ok" and e["hits"] for e in resultados_busca),
        "documentos": sorted({h["doc_id"] for h in hits}),
        "fontes": (de("resposta") or [{}])[-1].get("fontes") or [],
        "violacoes": violacoes,
        "lacunas_subagente": lacunas,
        "erro": "; ".join(f"{e.get('categoria')}: {e.get('detalhe')}" for e in de("erro")) or None,
        "chamadas_modelo": len(modelo),
        "tokens_entrada": sum((e.get("usage") or {}).get("input_tokens", 0) for e in modelo),
        "tokens_saida": sum((e.get("usage") or {}).get("output_tokens", 0) for e in modelo),
        "duracao_s": round(eventos[-1]["ts"] - eventos[0]["ts"], 2) if eventos else 0,
        "texto_reclamacao": linha.get("texto_reclamacao"),
    }


def carregar_resultados(arquivo: Path) -> dict[str, dict]:
    """Um JSON por linha. Se o mesmo chamado aparecer de novo (reexecução), vale a última linha."""
    if not arquivo.exists():
        return {}
    linhas = (json.loads(x) for x in arquivo.read_text(encoding="utf-8").splitlines() if x.strip())
    return {r["id_reclamacao"]: r for r in linhas}


def pendentes_de(amostra: list[dict], feitos: dict) -> list[dict]:
    """Chamados ainda sem resultado, ou que terminaram em erro."""
    return [x for x in amostra
            if feitos.get(str(x["id_reclamacao"]), {"status": "erro"})["status"] == "erro"]


def avaliar(amostra, executar_chamado, ler_run, chunks_por_id, arquivo: Path, modelo: str) -> list[dict]:
    """Roda os chamados pendentes e grava cada resultado na hora: se parar no meio, nada pago se perde."""
    feitos = carregar_resultados(arquivo)
    pendentes = pendentes_de(amostra, feitos)
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    erros_seguidos = 0
    for i, linha in enumerate(pendentes, 1):
        _, run_id = executar_chamado(preparar_chamado(linha))
        r = analisar_run(linha, ler_run(run_id), chunks_por_id) | {"modelo": modelo}
        with arquivo.open("a", encoding="utf-8") as saida:
            saida.write(json.dumps(r, ensure_ascii=False, default=str) + "\n")
        feitos[r["id_reclamacao"]] = r
        print(f"[{i:>3}/{len(pendentes)}] {r['id_reclamacao']} {r['classe']:<24} -> {str(r['rota']):<24} "
              f"{'ok ' if r['acertou'] else 'ERR'} status={r['status']}")
        erros_seguidos = erros_seguidos + 1 if r["status"] == "erro" else 0
        if erros_seguidos >= MAX_ERROS_SEGUIDOS:
            print(f"Parando: {erros_seguidos} erros seguidos. Último: {r['erro']}")
            break
    return [feitos[str(x["id_reclamacao"])] for x in amostra if str(x["id_reclamacao"]) in feitos]


def _pct(parte: int, todo: int) -> str:
    return f"{parte}/{todo} ({100 * parte / todo:.1f}%)" if todo else "n/d"


def agregar(resultados: list[dict]) -> dict:
    classificados = [r for r in resultados if r["rota"]]
    decididos = [r for r in classificados if r["rota"] != "esclarecer"]
    encaminhados = [r for r in resultados if "encaminhar" in r["caminho"]]
    com_ferramenta = [r for r in resultados if r["ferramenta_ok"]]
    com_rag = [r for r in resultados if r["rag_ok"]]
    n = len(resultados)
    return {
        "chamados": n,
        "modelos": sorted({r["modelo"] for r in resultados}),
        "rota_correta": _pct(sum(r["acertou"] for r in classificados), len(classificados)),
        "rota_correta_sem_esclarecer": _pct(sum(r["acertou"] for r in decididos), len(decididos)),
        "pediu_esclarecimento": _pct(len(classificados) - len(decididos), len(classificados)),
        "sem_classificacao": n - len(classificados),
        "function_call_nos_encaminhados": _pct(sum(r["ferramenta_ok"] for r in encaminhados), len(encaminhados)),
        "function_call_no_total": _pct(len(com_ferramenta), n),
        "rag_apos_function_call": _pct(sum(r["rag_ok"] for r in com_ferramenta), len(com_ferramenta)),
        "resposta_com_fonte_apos_rag": _pct(sum(bool(r["fontes"]) for r in com_rag), len(com_rag)),
        "chamados_com_violacao_de_busca": sum(bool(r["violacoes"]) for r in resultados),
        "resolvidos_com_lacunas": _pct(
            sum(bool(r["lacunas_subagente"]) for r in resultados if r["status"] == "resolvido"),
            sum(r["status"] == "resolvido" for r in resultados)),
        "status": dict(Counter(r["status"] for r in resultados).most_common()),
        "por_classe": {c: _pct(sum(r["acertou"] for r in classificados if r["classe"] == c),
                               sum(r["classe"] == c for r in classificados)) for c in sorted(ROTAS_ESPERADAS)},
        "chamadas_ao_modelo": sum(r["chamadas_modelo"] for r in resultados),
        "tokens_entrada": sum(r["tokens_entrada"] for r in resultados),
        "tokens_saida": sum(r["tokens_saida"] for r in resultados),
        "tokens_por_chamado": round(mean(r["tokens_entrada"] + r["tokens_saida"] for r in resultados)) if n else 0,
        "duracao_mediana_s": round(median(r["duracao_s"] for r in resultados), 2) if n else 0,
    }


def matriz_confusao(resultados: list[dict]) -> str:
    """Tabela Markdown: linhas = classe do CSV, colunas = rota escolhida."""
    contagem = Counter((r["classe"], r["rota"] or "sem rota") for r in resultados)
    rotas = sorted({rota for _, rota in contagem})
    tabela = ["| classe \\ rota | " + " | ".join(rotas) + " |", "|---|" + "---|" * len(rotas)]
    for classe in sorted({c for c, _ in contagem}):
        tabela.append(f"| {classe} | " + " | ".join(str(contagem[(classe, r)]) for r in rotas) + " |")
    return "\n".join(tabela)


def relatorio_md(resultados: list[dict]) -> str:
    if not resultados:
        return "# Avaliação\n\nNenhum resultado ainda."
    s = agregar(resultados)
    linhas = ["# Avaliação com chamados do CSV", "", "| medida | valor |", "|---|---|"]
    linhas += [f"| {k.replace('_', ' ')} | {v} |" for k, v in s.items() if k not in ("por_classe", "status")]
    linhas += ["", "## Status final", ""] + [f"- {k}: {v}" for k, v in s["status"].items()]
    linhas += ["", "## Acerto de rota por classe", ""] + [f"- {k}: {v}" for k, v in s["por_classe"].items()]
    linhas += ["", "## Matriz de confusão", "", matriz_confusao(resultados), "", "## Rotas erradas", ""]
    erradas = [r for r in resultados if r["rota"] and not r["acertou"]]
    linhas += [f"- {r['id_reclamacao']}: {r['classe']} -> {r['rota']}. {r['motivo']}" for r in erradas] or ["Nenhuma."]
    problemas = [r for r in resultados if r["violacoes"] or r["status"] == "erro"]
    linhas += ["", "## Erros de execução e violações de busca", ""]
    linhas += [f"- {r['id_reclamacao']}: {r['erro'] or '; '.join(r['violacoes'])}" for r in problemas] or ["Nenhum."]
    return "\n".join(linhas) + "\n"
# <<< NUCLEO


def _salvar(pasta: Path, resultados: list[dict]) -> None:
    pasta.mkdir(parents=True, exist_ok=True)
    (pasta / "resumo.json").write_text(
        json.dumps(agregar(resultados) if resultados else {}, ensure_ascii=False, indent=2), encoding="utf-8")
    (pasta / "relatorio.md").write_text(relatorio_md(resultados), encoding="utf-8")
    campos = ["id_reclamacao", "run_id", "classe", "rota", "confianca", "motivo", "status", "erro", "texto_reclamacao"]
    with (pasta / "erros.csv").open("w", encoding="utf-8-sig", newline="") as arquivo:   # -sig: abre certo no Excel
        escritor = csv.DictWriter(arquivo, fieldnames=campos, delimiter=";", extrasaction="ignore")
        escritor.writeheader()
        escritor.writerows(r for r in resultados if not r["acertou"] or r["status"] == "erro")


def main(argv: list[str] | None = None) -> None:
    from config import DATA_DIR, ROOT, configured_model, load_environment
    from retrieval import _chunks
    from tracing import carregar_run, executar_com_trace

    parser = argparse.ArgumentParser(description="Avalia o atendimento com os chamados do CSV.")
    parser.add_argument("--n", type=int, default=10, help="quantos chamados (padrão: 10)")
    parser.add_argument("--semente", type=int, default=42)
    parser.add_argument("--nome", default="padrao", help="subpasta de avaliacao/ (troque ao mudar o sistema)")
    parser.add_argument("--executar", action="store_true", help="chama o modelo de verdade (gasta API)")
    parser.add_argument("--so-relatorio", action="store_true", help="refaz o relatório com o que já foi salvo")
    args = parser.parse_args(argv)

    load_environment()
    with (DATA_DIR / "chamados-200.csv").open(encoding="utf-8") as arquivo:
        linhas = list(csv.DictReader(arquivo, delimiter=";"))
    amostra = amostrar(linhas, args.n, args.semente)
    pasta = ROOT / "avaliacao" / args.nome
    feitos = carregar_resultados(pasta / "resultados.jsonl")
    pendentes = pendentes_de(amostra, feitos)

    print(f"amostra: {len(amostra)} chamados | já feitos: {len(amostra) - len(pendentes)} | "
          f"a executar: {len(pendentes)} | modelo: {configured_model()}")
    print(f"até {4 * len(pendentes)} chamadas ao modelo (4 por chamado que percorre o fluxo todo)")

    if args.so_relatorio:
        resultados = [feitos[str(x["id_reclamacao"])] for x in amostra if str(x["id_reclamacao"]) in feitos]
    elif not args.executar:
        print("Nada foi executado. Acrescente --executar para chamar o modelo.")
        return
    else:
        por_id = {c["chunk_id"]: c for c in _chunks()}
        resultados = avaliar(amostra, executar_com_trace, carregar_run, por_id,
                             pasta / "resultados.jsonl", configured_model())

    _salvar(pasta, resultados)
    print(json.dumps(agregar(resultados) if resultados else {}, ensure_ascii=False, indent=2))
    print(f"relatório em {pasta / 'relatorio.md'}")


if __name__ == "__main__":
    main()
