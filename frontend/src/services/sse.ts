// Leitor de Server-Sent Events para POST (o EventSource do navegador só faz GET).
// Formato de cada quadro: "event: nome\ndata: {json}\n\n". Linhas iniciadas por ":" são comentários (": ping").

export type SseFrame = { event: string; data: unknown };

/** Devolve os quadros completos do buffer e o resto (quadro incompleto) para somar ao próximo pedaço. */
export function parseSseFrames(buffer: string): { frames: SseFrame[]; rest: string } {
  const parts = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const rest = parts.pop() ?? "";
  const frames: SseFrame[] = [];
  for (const part of parts) {
    let event = "message";
    const data: string[] = [];
    for (const line of part.split("\n")) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!data.length) continue;
    try {
      frames.push({ event, data: JSON.parse(data.join("\n")) });
    } catch {
      // quadro com JSON inválido: ignora sem derrubar o resto do stream
    }
  }
  return { frames, rest };
}

/** Faz o POST e entrega cada quadro SSE à medida que chega. */
export async function* postSse(url: string, body: unknown, signal?: AbortSignal): AsyncGenerator<SseFrame> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let msg = `HTTP ${res.status}`;
    try {
      const j = (await res.json()) as { erro?: string };
      if (j.erro) msg = j.erro;
    } catch {
      /* corpo não era JSON */
    }
    throw new Error(msg);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { frames, rest } = parseSseFrames(buffer);
    buffer = rest;
    for (const f of frames) yield f;
  }
}
