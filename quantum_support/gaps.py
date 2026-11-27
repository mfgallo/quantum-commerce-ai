"""Lacunas e conflitos, verificados em CÓDIGO (determinístico). O modelo só redige a mensagem ao cliente."""

from __future__ import annotations

import math
from datetime import date

ANO_MINIMO = 2020   # compra/abertura antes disso é tratada como data absurda

# O que cada área precisa ter para decidir (campo -> como pedir ao cliente)
OBRIGATORIOS = {
    "devolucao_ressarcimento": {"preco": "o valor da compra",
                                "tipo_cliente": "o seu plano (padrão, premium ou Clube Q+)",
                                "data_compra": "a data da compra"},
    "defeito":                 {"data_compra": "a data da compra", "categoria_produto": "a categoria do produto"},
    "entrega":                 {"data_compra": "a data da compra"},
    "divergente":              {"data_compra": "a data da compra"},
    "artigo_proibido":         {"data_compra": "a data da compra"},
    "encaminhamento_humano":   {},
}


def vazio(v) -> bool:
    if v is None:
        return True
    try:
        if v != v:                      # NaN e NaT são diferentes de si mesmos
            return True
    except Exception:
        pass
    return isinstance(v, str) and not v.strip()


def parse_data(v) -> date | None:
    if vazio(v):
        return None
    if hasattr(v, "date") and callable(v.date):      # Timestamp / datetime
        return v.date()
    if isinstance(v, date):
        return v
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def checar_entrada(chamado) -> dict:
    """Antes de classificar: texto e datas. Conflito de data BLOQUEIA e pede confirmação."""
    faltando, conflitos = [], []
    if vazio(chamado.get("texto_reclamacao")):
        faltando.append("a descrição do problema")
    compra, abertura = parse_data(chamado.get("data_compra")), parse_data(chamado.get("data_abertura"))
    for rotulo, bruto, d in (("compra", chamado.get("data_compra"), compra),
                             ("abertura", chamado.get("data_abertura"), abertura)):
        if not vazio(bruto) and d is None:
            conflitos.append(f"a data de {rotulo} está em formato inválido")
        elif d is not None and d.year < ANO_MINIMO:
            conflitos.append(f"a data de {rotulo} ({d.isoformat()}) parece incorreta")
    if compra and abertura and abertura < compra:
        conflitos.append("a data de abertura do chamado é anterior à data da compra")
    return {"faltando": faltando, "conflitos": conflitos}


def checar_area(chamado, rota: str) -> list[str]:
    """Depois de classificar: o que ESTA área precisa para decidir e não veio."""
    return [rotulo for campo, rotulo in OBRIGATORIOS.get(rota, {}).items() if vazio(chamado.get(campo))]


def conflito_de_versoes(hits: list[dict]) -> dict:
    """Se os trechos misturam versões da mesma política (ex.: v2 e v3), devolve quais."""
    familias: dict[str, set] = {}
    for h in hits:
        if h["doc_id"].startswith(("pol-", "rev-")):
            familias.setdefault(h["doc_id"].split("-")[1], set()).add(h["versao"])
    return {fam: sorted(map(str, v)) for fam, v in familias.items() if len(v) > 1}
