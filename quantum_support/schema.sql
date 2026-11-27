-- Rode uma vez no SQL Editor do Supabase. O 384 é a dimensão do all-MiniLM-L6-v2 (config.EMBED_DIM).
create extension if not exists vector;

create table if not exists chunks (
  chunk_id     text primary key,
  doc_id       text not null,
  titulo       text,
  secao        text,
  texto        text not null,
  publico      text not null,
  vigencia_ini date,            -- null = sem data de início
  vigencia_fim date,            -- null = vigência aberta (ou sem data)
  versao       text,
  embedding    vector(384) not null
);

-- Filtra (público + vigência) e devolve o cosseno de cada chunk elegível.
-- as_of nulo = todas as versões (perguntas históricas). vigencia_fim é o ÚLTIMO dia válido (inclusivo).
create or replace function match_chunks(
  query_embedding vector(384),
  as_of date default null,
  publicos text[] default array['cliente']
)
returns table (
  chunk_id text, doc_id text, titulo text, secao text, texto text,
  publico text, vigencia_ini date, vigencia_fim date, versao text,
  similarity float
)
language sql stable as $$
  select c.chunk_id, c.doc_id, c.titulo, c.secao, c.texto,
         c.publico, c.vigencia_ini, c.vigencia_fim, c.versao,
         1 - (c.embedding <=> query_embedding) as similarity
  from chunks c
  where c.publico = any(publicos)
    and (as_of is null or (
          (c.vigencia_ini is null or c.vigencia_ini <= as_of)
      and (c.vigencia_fim is null or as_of <= c.vigencia_fim)))
  order by c.embedding <=> query_embedding;
$$;
