export class HttpError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(message: string, status: number, url: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.url = url;
  }
}

export async function fetchWithTimeout(
  url: string | URL,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  // The timeout signal stays active while the response body is read, so a
  // server that sends headers quickly and then stalls cannot hang the tool.
  const signal = AbortSignal.timeout(timeoutMs);

  try {
    return await fetch(url, { ...init, signal });
  } catch (error) {
    if (signal.aborted) {
      throw new Error(`Request timed out after ${timeoutMs} ms`);
    }

    if (error instanceof Error) {
      const cause = (error as Error & { cause?: unknown }).cause;
      const detail = cause instanceof Error ? `: ${cause.message}` : "";
      throw new Error(`Request failed: ${error.message}${detail}`);
    }

    throw new Error("Request failed");
  }
}

export async function readBodyWithLimit(response: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLength = response.headers.get("content-length");
  if (contentLength) {
    const declaredLength = Number(contentLength);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await response.body?.cancel();
      throw new Error(`Response is too large (${declaredLength} bytes; limit is ${maxBytes} bytes)`);
    }
  }

  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`Response is too large (limit is ${maxBytes} bytes)`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("Request timed out while reading the response");
    }
    throw error;
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export function decodeBody(bytes: Uint8Array, contentType: string): string {
  const charsetMatch = /charset\s*=\s*["']?([^;"'\s]+)/i.exec(contentType);
  const charset = charsetMatch?.[1]?.trim().toLowerCase() || "utf-8";

  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

export async function readTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const bytes = await readBodyWithLimit(response, maxBytes);
  return decodeBody(bytes, response.headers.get("content-type") ?? "");
}

export async function readErrorBody(response: Response, maxBytes = 8_192): Promise<string> {
  try {
    return await readTextWithLimit(response, maxBytes);
  } catch {
    return "";
  }
}

export function extractApiError(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "empty response";

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const error = record.error;

      if (typeof error === "string") return error;
      if (error && typeof error === "object") {
        const nested = error as Record<string, unknown>;
        if (typeof nested.message === "string") return nested.message;
        if (typeof nested.code === "string") return nested.code;
      }
      if (typeof record.message === "string") return record.message;
      if (typeof record.detail === "string") return record.detail;
    }
  } catch {
    // Not JSON; fall through to the raw body.
  }

  return trimmed.slice(0, 300);
}
