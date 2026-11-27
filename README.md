# Quantum Commerce · Suporte multi-agente

Sistema de atendimento que recebe uma reclamação, descobre a área responsável, encaminha o caso por **function calling**, responde com base em políticas recuperadas por **RAG** e registra cada passo em um **trace**.

| Parte | Tecnologia | Pasta |
|---|---|---|
| Agente e API | Python, LangGraph, LangChain (`ChatOpenAI`), Flask | `quantum_support/` |
| Interface | React, TanStack Start, Vite, React Flow | `frontend/` |
| Estudo passo a passo | Jupyter | `quantum_commerce.ipynb` |

---

## 1. Como subir o ambiente

Os comandos são para **PowerShell**, executados na raiz do projeto (a pasta deste arquivo).

### 1.1 Pré-requisitos

- **Python** 3.11 ou 3.12 (recomendado no `requirements.txt`; o projeto também roda com 3.13.7)
- **Node.js** com npm (usado: Node 22.18, npm 11.7)
- **Chave da API da OpenAI**

### 1.2 Instalação (só na primeira vez)

```powershell
# ambiente Python
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# dependências do frontend
cd frontend
npm install
cd ..
```

Use sempre o Python da `.venv`. O Python global não tem as dependências.

### 1.3 Arquivo `.env`

Crie um arquivo `.env` na raiz:

```
OPENAI_API_KEY=sua-chave
```

Nunca versione nem compartilhe esse arquivo.

| Variável | Obrigatória | Padrão | Para que serve |
|---|---|---|---|
| `OPENAI_API_KEY` | sim | | chamadas ao modelo |
| `OPENAI_MODEL` | não | `gpt-5.6-luna` | trocar o modelo |
| `RAG_METODO` | não | `tfidf` | `tfidf` ou `hibrido` (embeddings + BM25) |
| `RAG_BACKEND` | não | `local` | `local` ou `supabase` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | só com Supabase | | acesso ao banco vetorial |
| `AGENT_MEMORIA_PATH` | não | `memoria\memoria_clientes.json` | arquivo da memória de clientes |
| `AGENT_CORS_ORIGINS` | não | nenhuma | origens liberadas quando o front chama a API direto |
| `AGENT_API_PROXY` | não (frontend) | `http://127.0.0.1:5010` | destino do proxy `/api` do Vite |
| `VITE_AGENT_API_URL` | não (frontend) | vazio | o navegador chama a API direto, sem proxy |

### 1.4 Dados e índice

Se `quantum_support\data\chunks.json` já existe, pule esta etapa.

```powershell
.\.venv\Scripts\python.exe quantum_support\download_data.py   # baixa o dataset (precisa de internet)
.\.venv\Scripts\python.exe quantum_support\ingest.py          # gera data\chunks.json
```

Só para a busca híbrida:

```powershell
.\.venv\Scripts\python.exe quantum_support\vectorstore.py local      # gera data\embeddings.npz
.\.venv\Scripts\python.exe quantum_support\vectorstore.py supabase   # grava no seu banco Supabase
```

Para o Supabase, crie antes a tabela e a função de `quantum_support\schema.sql`.

### 1.5 Subir o sistema

**Um comando (API e frontend):**

```powershell
.\subir.ps1                 # o frontend abre em outra janela
.\subir.ps1 -ApenasApi      # só a API
```

Se o PowerShell bloquear o script:

```powershell
powershell -ExecutionPolicy Bypass -File .\subir.ps1
```

**Ou em dois terminais:**

```powershell
# terminal 1: API
$env:PYTHONIOENCODING = "utf-8"
.\.venv\Scripts\python.exe quantum_support\app.py

# terminal 2: frontend
cd frontend
npm run dev
```

| Serviço | Endereço |
|---|---|
| Frontend | http://localhost:8080 |
| API | http://127.0.0.1:5010 |

O Vite também anuncia endereços de rede local. Quem estiver na mesma rede consegue acessar o front e, pelo proxy, a API. Evite rodar em rede pública.

Para parar, use `Ctrl+C` em cada terminal.

### 1.6 Conferir se está funcionando

1. No topo da tela aparece **Agente online**.
2. `http://127.0.0.1:5010/api/grafo` devolve os nós e as arestas do grafo (não chama o modelo).
3. Envie um chamado e acompanhe o diagrama. **Isso usa a API da OpenAI.**

### 1.7 Problemas comuns

| Sintoma | O que verificar |
|---|---|
| `ModuleNotFoundError` | o comando usou o Python global em vez do `.venv` |
| **Agente offline** na tela | a API não está rodando na porta 5010 |
| Chamado termina em `erro` | chave no `.env`, nome do modelo, cota ou tempo limite (30 s); o evento `erro` do trace mostra o motivo |
| Erro lendo `chunks.json` | rode a etapa 1.4 |
| Acentos quebrados no terminal | defina `$env:PYTHONIOENCODING = "utf-8"` |
| Resposta repetida de um chamado anterior | é a memória por cliente (seção 2.8); deixe o ID do cliente vazio |

---

## 2. Como funciona o workflow do LangGraph

O grafo está em `quantum_support\graph.py`. Cada **nó** é uma função que lê o estado, faz um trabalho e devolve só o que mudou. As **arestas condicionais** decidem o próximo nó.

### 2.1 Diagrama

```mermaid
flowchart TD
    START([início]) --> M[consultar_memoria]
    M -->|chamado parecido encontrado| R[compor_resposta]
    M -->|não encontrado| V[validar]
    V -->|falta o texto ou há data incoerente| R
    V -->|ok| C[classificar]
    C -->|esclarecer| R
    C -->|área definida| L[checar_lacunas]
    L -->|falta dado obrigatório da área| R
    L -->|ok| E[encaminhar]
    E -->|erro na ferramenta| R
    E -->|ok| S[subagente com RAG]
    S --> R
    R --> G[gravar_memoria]
    G --> FIM([fim])
```

### 2.2 Estado compartilhado

| Campo | Preenchido por | Conteúdo |
|---|---|---|
| `chamado` | entrada | texto, produto, valor, plano, datas, ID do cliente |
| `memoria` | `consultar_memoria` | chamado anterior parecido, se houver |
| `lacunas` | `validar`, `checar_lacunas` | dados faltantes e conflitos |
| `classificacao` | `classificar` | rota, confiança, motivo |
| `encaminhamento` | `encaminhar` | retorno da ferramenta |
| `resultado_area` | `subagente` | decisão, passos, fontes, trechos recuperados |
| `status`, `resposta_final` | `compor_resposta` | o que o cliente vê |
| `memoria_gravada` | `gravar_memoria` | se o desfecho foi salvo |

### 2.3 Os nós

| Nó | O que faz | Usa o modelo? |
|---|---|---|
| `consultar_memoria` | procura um chamado parecido do mesmo cliente | não |
| `validar` | confere o texto e a coerência das datas | não |
| `classificar` | escolhe a rota, com saída estruturada | sim |
| `checar_lacunas` | confere os dados obrigatórios da área | não |
| `encaminhar` | o modelo é obrigado a chamar `encaminhar_chamado` | sim |
| `subagente` | busca os trechos de política e decide o caso | sim |
| `compor_resposta` | define o status em código e redige a mensagem | sim, exceto quando a resposta vem da memória |
| `gravar_memoria` | salva o desfecho do cliente | não |

#### `consultar_memoria`
Só age quando há `id_cliente`. Se encontra um chamado parecido, o grafo **pula direto para a resposta**. Se a leitura falhar, o atendimento segue normalmente e a falha fica no trace.

#### `validar`
Bloqueia quando o texto está vazio, quando uma data tem formato inválido ou é anterior a 2020, ou quando a abertura do chamado é anterior à compra. O sistema pede confirmação em vez de adivinhar.

#### `classificar`

| Rota | Quando |
|---|---|
| `artigo_proibido` | denúncia de item de venda proibida |
| `devolucao_ressarcimento` | desistência, devolução, reembolso, teto |
| `divergente` | produto diferente do anunciado, sem estar quebrado |
| `defeito` | falha de funcionamento ou de fabricação |
| `entrega` | atraso, extravio, rastreio, frete |
| `encaminhamento_humano` | falsificação, golpe do vendedor, outros assuntos |
| `esclarecer` | texto vago ou ambíguo |

Com confiança abaixo de **0,6**, a rota vira `esclarecer`. A coluna `classe` do CSV (gabarito) e a categoria informada pelo cliente nunca entram no fluxo.

#### `checar_lacunas`

| Área | Dados obrigatórios |
|---|---|
| devolução e ressarcimento | valor, plano e data da compra |
| defeito | data da compra e categoria do produto |
| entrega, divergente, artigo proibido | data da compra |
| encaminhamento humano | nenhum |

#### `encaminhar` (function calling)
O modelo recebe uma única ferramenta, `encaminhar_chamado(area, resumo)`, e precisa chamá-la. A ferramenta é recriada a cada chamado e **rejeita uma área diferente da classificada**. Quem monta o contexto enviado à área é o código (`CAMPOS_POR_AREA`), não o modelo.

#### `subagente` (RAG)
Há um molde único de subagente, com foco, campos e documentos próprios por área.

| Área | Documentos consultados |
|---|---|
| `artigo_proibido` | `pol-pro-05` |
| `devolucao_ressarcimento` | `pol-dev-03`, `pol-clu-01`, `com-*` |
| `divergente` | `pol-dev-03`, `pol-gar-01`, `pol-atd-01` |
| `defeito` | `pol-gar-01`, `pol-dev-03` |
| `entrega` | `pol-ent-02` |
| `encaminhamento_humano` | `pol-aut-02`, `pol-dis-04`, `pol-atd-01` |

Versões antigas da mesma política (`rev-*`) também são consideradas.

1. Monta a consulta com o texto do cliente e os fatos do caso.
2. Busca os **4 melhores trechos**.
3. O modelo responde usando somente esses trechos e cita cada um.
4. Citações a trechos que não foram entregues são descartadas e geram aviso.

Se nenhum documento for elegível, o subagente **não chama o modelo** e o chamado vai para um atendente.

#### `compor_resposta`
O status é calculado em código (2.5). O modelo só redige a mensagem, sem mostrar identificadores internos. O cliente recebe: status, mensagem, próximos passos, títulos das fontes e o que falta.

### 2.4 Busca e vigência

`quantum_support\retrieval.py` **filtra antes de ordenar**:

1. **Público:** apenas documentos `cliente` ou `revogada`.
2. **Vigência:** o documento precisa valer na **data da compra** (início e fim inclusivos). Documento revogado só entra se valia naquela data.
3. **Área:** apenas os documentos da área.
4. **Ordenação:** TF-IDF por padrão, ou híbrido.

Exemplo: no plano padrão, uma compra em 10/03/2026 recebe o teto de **R$ 2.000** (versão 2); em 01/08/2026, **R$ 4.000** (versão 3).

Os documentos são divididos por seção (`##`). Quando o texto de um documento contradiz a vigência do cadastro (`manifest.json`), vale o cadastro. O dataset não é alterado.

### 2.5 Status final

As regras são avaliadas nesta ordem:

| Condição | Status |
|---|---|
| há dado faltante ou conflito | `aguardando_dados` |
| rota `esclarecer` | `aguardando_dados` |
| a ferramenta devolveu erro | `erro` |
| nenhuma política vigente | `encaminhado_humano` |
| rota `encaminhamento_humano` | `encaminhado_humano` |
| o subagente concluiu que não é possível | `impossivel` |
| demais casos | `resolvido` |

Quando a resposta vem da memória, o status é o do chamado anterior. Se o modelo falhar ou demorar demais, a execução termina em `erro`, sem mensagem inventada.

### 2.6 Chamadas ao modelo por caminho

| Caminho | Chamadas |
|---|---|
| completo | 4 |
| sem política vigente, ou erro na ferramenta | 3 |
| `esclarecer`, ou falta dado da área | 2 |
| bloqueado em `validar` | 1 |
| respondido pela memória | 0 |

### 2.7 Trace

Cada execução recebe um `run_id` e é gravada em `quantum_support\runs\<run_id>.json`, com os eventos em ordem: início e fim de cada nó (com entrada, saída e duração), classificação, lacunas, busca e trechos, chamada da ferramenta, chamadas ao modelo (prompts e tokens), decisão e resposta.

Durante a execução, os eventos chegam ao navegador em tempo real (Server-Sent Events). As execuções acontecem **uma de cada vez**.

### 2.8 Memória por cliente

Implementada em `quantum_support\memoria.py`, sem modelo.

- Grava só os status `resolvido`, `impossivel` e `encaminhado_humano`, até 20 registros por cliente.
- Considera parecido o chamado do mesmo cliente, sem produto diferente e com semelhança de palavras de pelo menos **0,35**.
- A resposta reaproveita o resumo, os próximos passos e as fontes anteriores.

---

## 3. API

| Rota | O que faz |
|---|---|
| `POST /api/chamado/stream` | executa o grafo e transmite os eventos (`aberto`, `evento`, `resultado`, `falha`) |
| `POST /api/chamado` | executa e devolve só o resultado |
| `GET /api/grafo` | nós e arestas do grafo |
| `GET /api/trace/<run_id>` | auditoria de uma execução |
| `GET /api/exemplos` | lista de chamados do CSV |
| `GET /api/exemplo/<id>` | um chamado de exemplo, sem o gabarito |

Campos aceitos no `POST`: `texto_reclamacao`, `id_reclamacao`, `id_cliente`, `nome_produto`, `categoria_produto` (`brinquedo`, `game`, `livro`, `maquiagem`, `outros`), `preco`, `tipo_cliente` (`padrao`, `premium`), `data_compra` e `data_abertura` (`AAAA-MM-DD`), `descricao_produto`, `vendedor` e `tipo_vendedor` (`loja_oficial`, `vendedor`). O texto aceita até 4.000 caracteres.

---

## 4. Avaliação

A avaliação **não faz parte do grafo**: ela roda o grafo sobre os chamados do CSV e compara a rota escolhida com o gabarito.

```powershell
# mostra o plano, sem chamar o modelo
.\.venv\Scripts\python.exe -X utf8 quantum_support\evaluate.py --n 10

# executa (usa a API da OpenAI)
.\.venv\Scripts\python.exe -X utf8 quantum_support\evaluate.py --n 10 --executar
```

Os resultados ficam em `quantum_support\avaliacao\<nome>\` (`--nome`, padrão `padrao`). Chamados já avaliados são reaproveitados; use outro nome depois de mudar prompt, grafo ou busca. No notebook, a avaliação está na Fase 12.

---

## 5. Estrutura de pastas

```
quantum-commerce-ai/
├── README.md
├── requirements.txt
├── subir.ps1                 sobe API e frontend
├── quantum_commerce.ipynb    estudo passo a passo
├── quantum_support/
│   ├── app.py                API Flask
│   ├── graph.py              grafo LangGraph e status
│   ├── classifier.py         classificação
│   ├── tools.py              function calling e contexto por área
│   ├── agents.py             subagentes com RAG
│   ├── retrieval.py          busca com filtros
│   ├── gaps.py               lacunas e conflitos
│   ├── memoria.py            memória por cliente
│   ├── llm.py                acesso ao modelo e eventos
│   ├── tracing.py            gravação do trace
│   ├── config.py             constantes
│   ├── ingest.py             documentos em trechos
│   ├── vectorstore.py        embeddings (opcional)
│   ├── download_data.py      download do dataset
│   ├── evaluate.py           avaliação
│   └── data/                 dataset (somente leitura) e índice
└── frontend/
    └── src/
        ├── routes/           tela principal
        ├── components/       formulário, lista, trace
        └── services/         chamada à API e eventos
```

Agente e frontend ficam neste mesmo repositório.

O diagrama do frontend (`src/services/graphDefinition.ts`) espelha `graph.py`. Ao mudar o grafo, atualize os dois.

---

## 6. Limitações conhecidas

- **Memória:** não compara data, valor nem plano. Um chamado parecido pode receber a resposta antiga mesmo que a regra aplicável tenha mudado.
- **Complemento de dados:** não há como retomar o mesmo chamado em `aguardando_dados`; é preciso abrir outro.
- **Lacunas do subagente:** um chamado pode sair como `resolvido` mesmo com lacunas ou avisos registrados.
- **Relevância:** a busca não tem nota mínima; "sem política" só ocorre quando nenhum documento passa pelos filtros.
- **Atendente:** o botão "Preciso de um atendente" muda apenas a interface.
- **Notebook:** o prompt do subagente no notebook não tem a regra de prevalência da vigência do cabeçalho, presente nos scripts.
- **Escala:** uma execução por vez.

---

## 7. Dados e segurança

- Não versione nem compartilhe: `.env`, `runs/`, `memoria/` e as pastas de avaliação. Elas contêm chaves ou texto de clientes.
- O texto da reclamação, os dados do caso e os trechos de política são enviados à OpenAI.
- O dataset em `quantum_support\data` é somente leitura.
