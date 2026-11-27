# Central de Suporte IA

## Conectado ao agente Quantum Commerce

O front (esta pasta, `frontend/`) consome o backend do mesmo repositório (Flask + LangGraph, `quantum_support/app.py`):

| Front | Backend |
|---|---|
| Abrir chamado + trace ao vivo | `POST /api/chamado/stream` (SSE: `aberto`, `evento`*, `resultado`, `falha`) |
| Exemplos do CSV no formulário | `GET /api/exemplos`, `GET /api/exemplo/<id>` |
| Indicador "Agente online" | `GET /api/grafo` |

Como rodar (dois terminais):

```powershell
# 1) backend (na raiz do repositório, usando o Python da .venv)
.\.venv\Scripts\python.exe quantum_support\app.py        # http://127.0.0.1:5010

# 2) front (pasta frontend/)
cd frontend
npm install
npm run dev     # /api é encaminhado ao Flask pelo proxy do Vite

# ou os dois de uma vez, na raiz: .\subir.ps1
```

- Backend em outro endereço: `AGENT_API_PROXY=http://host:porta npm run dev` (proxy) ou `VITE_AGENT_API_URL=http://host:porta` (chamada direta; nesse caso libere a origem do front no Flask com `AGENT_CORS_ORIGINS=http://localhost:8080`).
- Os nós do diagrama (`src/services/graphDefinition.ts`) espelham `graph.py`. Se o grafo mudar, `verifyTopology()` em `src/services/agentApi.ts` lista as diferenças em relação a `GET /api/grafo`.
- Os chamados ficam só na memória da sessão; cada execução também é gravada pelo backend em `runs/<run_id>.json`.

---


Crie um app web em português (pt-BR) de abertura e acompanhamento de chamados de suporte, respondidos por um agente de IA construído com LangGraph. Somente frontend por enquanto, com dados mockados, mas estruturado para depois conectar a uma API real.

## Layout principal (desktop, duas colunas)
- **Coluna esquerda (~45%) – Chamados**
  - Formulário "Novo chamado": título, descrição (textarea), categoria (Acesso/Login, Financeiro, Bug técnico, Dúvida geral), prioridade (Baixa, Média, Alta, Crítica), e-mail do solicitante, anexo opcional. Validação com zod + react-hook-form. Ao enviar, cria o chamado com status "Em análise" e inicia a simulação do trace do agente.
  - Lista de chamados abaixo do formulário (ou em abas "Novo" / "Meus chamados"): ID (#1024), título, categoria, prioridade (badge colorido), status (Aberto, Em análise, Respondido, Escalado para humano), data. Filtro por status e busca.
  - Ao clicar num chamado, mostra o detalhe: descrição, resposta final do agente (estilo conversa) e botões "Resolveu meu problema" / "Preciso de um atendente".
- **Coluna direita (~55%) – Trace do agente LangGraph**
  - Diagrama de grafo interativo usando **React Flow (@xyflow/react)** mostrando os nós do grafo do agente, com layout de cima para baixo:
    `__start__` → `classificar_chamado` → `recuperar_contexto (RAG)` → `gerar_resposta` → `avaliar_confianca` → (condicional) `responder_usuario` → `__end__` ou `escalar_humano` → `__end__`. Inclua também uma aresta de loop `avaliar_confianca` → `recuperar_contexto` (re-tentativa) e um nó de ferramenta `ferramentas` (ex.: consultar_base_conhecimento, buscar_pedido) ligado a `gerar_resposta` em ida e volta.
  - Nós com estados visuais: pendente (cinza), executando (azul com animação pulsante), concluído (verde), erro (vermelho), não percorrido (tracejado/opaco). Arestas percorridas ficam animadas e destacadas; arestas condicionais com rótulo (ex.: "confiança ≥ 0.8", "confiança < 0.8").
  - Abaixo do diagrama, uma **timeline de execução** (painel colapsável) com cada passo: nome do nó, horário, duração (ms), tokens usados, e botão para expandir o input/output (state do grafo em JSON formatado).
  - Ao clicar num nó do diagrama, abre um painel lateral/drawer com detalhes daquele passo: entrada, saída, chamadas de ferramenta, latência, modelo usado.
  - Cabeçalho do painel com: ID do run (thread_id), status geral, duração total, total de tokens, e controles "Reproduzir trace" (replay passo a passo), velocidade, e "Ao vivo".
  - O trace exibido corresponde ao chamado selecionado na coluna esquerda.

## Simulação / dados
- Crie mocks de 4–5 chamados com traces diferentes: um resolvido direto, um com loop de re-tentativa, um com uso de ferramenta, um escalado para humano, um com erro.
- Ao abrir um chamado novo, simule a execução nó a nó com delays (~800ms–1.5s), atualizando o diagrama em tempo real.
- Isole a camada de dados em um serviço (ex.: `src/services/agentApi.ts`) com funções `createTicket`, `listTickets`, `getTicket`, `streamTrace(ticketId)` — hoje retornando mocks, preparada para consumir uma API LangGraph (ex.: endpoint SSE `/runs/stream` do LangGraph Server, eventos do tipo `updates` por nó). Tipos TypeScript para Ticket, TraceStep, GraphNode, GraphEdge.

## Visual
- Estilo de ferramenta de observabilidade moderna (inspiração LangSmith/Linear): tema escuro por padrão com toggle claro, tipografia limpa, fonte mono para IDs e JSON, cores de status consistentes.
- Header com logo "Central de Chamados • AI Agent" e indicador do agente online.
- Responsivo: no mobile, as colunas viram abas ("Chamados" / "Trace").

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/804e8efd-25a3-4faa-8ccc-5a867cf99223).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
