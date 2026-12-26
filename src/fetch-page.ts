import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import type { AppConfig } from "./config.js";
import { extractHtml, normalizeText, truncateText, type PageFormat } from "./html.js";
import { decodeBody, fetchWithTimeout, readBodyWithLimit } from "./http.js";

const MAX_REDIRECTS = 5;

export interface FetchPageOptions {
  url: string;
  maxChars: number;
  format: PageFormat;
}

export interface PageResult {
  url: string;
  finalUrl: string;
  title: string;
  content: string;
  contentType: string;
  truncated: boolean;
}

export function isPublicAddress(address: string): boolean {
  try {
    let parsed = ipaddr.parse(address);
    if (parsed.kind() === "ipv6") {
      const ipv6 = parsed as ipaddr.IPv6;
      if (ipv6.isIPv4MappedAddress()) {
        parsed = ipv6.toIPv4Address();
      }
    }
    return parsed.range() === "unicast";
  } catch {
    return false;
  }
}

export async function assertPublicUrl(url: URL, allowPrivateUrls: boolean): Promise<void> {
  if (allowPrivateUrls) return;

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (!hostname) {
    throw new Error("URL has no hostname");
  }

  let addresses: string[];
  if (isIP(hostname)) {
    addresses = [hostname];
  } else {
    try {
      const records = await lookup(hostname, { all: true, verbatim: true });
      addresses = records.map((record) => record.address);
    } catch (error) {
      const detail = error instanceof Error ? `: ${error.message}` : "";
      throw new Error(`Could not resolve host "${hostname}"${detail}`);
    }
  }

  if (addresses.length === 0) {
    throw new Error(`Could not resolve host "${hostname}"`);
  }

  for (const address of addresses) {
    if (!isPublicAddress(address)) {
      throw new Error(
        `Blocked private or reserved address for "${hostname}" (${address}). Set WEBSEARCH_ALLOW_PRIVATE_URLS=true to allow local URLs.`,
      );
    }
  }
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function fetchPublicUrl(
  initialUrl: URL,
  config: AppConfig,
): Promise<{ response: Response; finalUrl: string }> {
  let current = initialUrl;

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    await assertPublicUrl(current, config.allowPrivateUrls);

    const response = await fetchWithTimeout(
      current,
      {
        method: "GET",
        redirect: "manual",
        headers: {
          "User-Agent": config.userAgent,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,application/json;q=0.7,*/*;q=0.5",
          "Accept-Language": "en-US,en;q=0.9",
        },
      },
      config.timeoutMs,
    );

    if (!isRedirect(response.status)) {
      return { response, finalUrl: current.toString() };
    }

    const location = response.headers.get("location");
    if (!location) {
      return { response, finalUrl: current.toString() };
    }

    await response.body?.cancel();

    if (redirects === MAX_REDIRECTS) {
      throw new Error(`Too many redirects (maximum ${MAX_REDIRECTS})`);
    }

    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      throw new Error(`Invalid redirect URL: ${location}`);
    }

    if (next.protocol !== "http:" && next.protocol !== "https:") {
      throw new Error(`Redirected to an unsupported protocol: ${next.protocol}`);
    }

    current = next;
  }

  throw new Error(`Too many redirects (maximum ${MAX_REDIRECTS})`);
}

function isHtmlContentType(mime: string, text: string): boolean {
  if (mime === "text/html" || mime === "application/xhtml+xml") return true;
  if (mime) return false;
  return /^\s*(?:<!doctype html|<html[\s>])/i.test(text.slice(0, 512));
}

function isTextContentType(mime: string): boolean {
  return (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime.endsWith("+json") ||
    mime === "application/xml" ||
    mime.endsWith("+xml") ||
    mime === "application/javascript" ||
    mime === "application/x-javascript"
  );
}

function formatPlainText(text: string, mime: string): string {
  if (mime === "application/json" || mime.endsWith("+json")) {
    try {
      return JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      return normalizeText(text);
    }
  }
  return normalizeText(text);
}

export async function fetchPage(options: FetchPageOptions, config: AppConfig): Promise<PageResult> {
  let requested: URL;
  try {
    requested = new URL(options.url);
  } catch {
    throw new Error(`Invalid URL: ${options.url}`);
  }

  if (requested.protocol !== "http:" && requested.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported");
  }
  if (requested.username || requested.password) {
    throw new Error("URLs with embedded credentials are not supported");
  }

  const { response, finalUrl } = await fetchPublicUrl(requested, config);

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Request failed with HTTP ${response.status} ${response.statusText}`.trim());
  }

  const contentTypeHeader = response.headers.get("content-type") ?? "";
  const mime = contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";

  if (mime === "application/pdf") {
    await response.body?.cancel();
    throw new Error("PDF pages are not supported. Try an HTML version of the page.");
  }
  if (mime && !isHtmlContentType(mime, "") && !isTextContentType(mime)) {
    await response.body?.cancel();
    throw new Error(`Unsupported content type: ${mime}`);
  }

  const bytes = await readBodyWithLimit(response, config.maxResponseBytes);
  const text = decodeBody(bytes, contentTypeHeader);

  let title = "";
  let content: string;

  if (isHtmlContentType(mime, text)) {
    const extracted = extractHtml(text, finalUrl, options.format);
    title = extracted.title;
    content = extracted.content;
  } else if (isTextContentType(mime)) {
    content = formatPlainText(text, mime);
  } else {
    throw new Error(`Unsupported content type: ${mime || "unknown"}`);
  }

  if (!title) {
    try {
      title = new URL(finalUrl).hostname;
    } catch {
      title = "";
    }
  }

  const { text: truncatedContent, truncated } = truncateText(content, options.maxChars);

  return {
    url: requested.toString(),
    finalUrl,
    title,
    content: truncatedContent,
    contentType: mime || "unknown",
    truncated,
  };
}
