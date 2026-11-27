"""Baixa os arquivos do dataset para data/ e descompacta o zip (reproduzível)."""

from __future__ import annotations

import urllib.request
import zipfile

from config import ARQUIVOS, DATA_DIR, DATASET_URL


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for nome in ARQUIVOS:
        destino = DATA_DIR / nome
        urllib.request.urlretrieve(DATASET_URL + nome, destino)
        print(f"baixado: {destino.name} ({destino.stat().st_size} bytes)")

    with zipfile.ZipFile(DATA_DIR / "central-documentos.zip") as zip_file:
        zip_file.extractall(DATA_DIR)   # o zip já traz a pasta central-documentos/
        print(f"extraidos: {len(zip_file.namelist())} arquivos em {DATA_DIR / 'central-documentos'}")


if __name__ == "__main__":
    main()
