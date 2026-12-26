import { parse, type HTMLElement } from "node-html-parser";
import TurndownService from "turndown";

export type PageFormat = "markdown" | "text";

export interface ExtractedPage {
  title: string;
  content: string;
}

const CLUTTER_SELECTORS = [
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "canvas",
  "iframe",
  "object",
  "embed",
  "form",
  "button",
  "input",
  "select",
  "textarea",
  "nav",
  "footer",
  "aside",
  "[role='navigation']",
  "[role='banner']",
  "[role='contentinfo']",
  "[role='complementary']",
  "[role='search']",
  "[aria-hidden='true']",
  "[hidden]",
  ".advertisement",
  ".advertising",
  ".ads",
  ".ad",
  ".cookie-banner",
  ".cookie-consent",
  ".cookie-notice",
  ".consent-banner",
  ".newsletter",
  ".newsletter-signup",
  ".social-share",
  ".share-buttons",
  ".related-posts",
  ".related-articles",
  ".comments",
  ".comment-section",
  ".sidebar",
  ".site-header",
  ".site-footer",
  ".navbar",
  ".breadcrumb",
  ".breadcrumbs",
];

export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function stripHtml(html: string): string {
  if (!html) return "";
  return collapseWhitespace(parse(html).textContent);
}

export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizeMarkdown(markdown: string): string {
  return markdown
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function truncateText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) return { text, truncated: false };

  let cut = text.slice(0, maxChars);
  const lastNewline = cut.lastIndexOf("\n");
  const lastSpace = cut.lastIndexOf(" ");

  if (lastNewline > maxChars * 0.8) {
    cut = cut.slice(0, lastNewline);
  } else if (lastSpace > maxChars * 0.8) {
    cut = cut.slice(0, lastSpace);
  }

  // Do not leave a dangling high surrogate at the end of the string.
  if (/[\uD800-\uDBFF]$/.test(cut)) {
    cut = cut.slice(0, -1);
  }

  return { text: cut.trimEnd(), truncated: true };
}

function getMetaContent(root: HTMLElement, selector: string): string | undefined {
  const value = root.querySelector(selector)?.getAttribute("content");
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function extractTitle(root: HTMLElement): string {
  const metaTitle =
    getMetaContent(root, 'meta[property="og:title"]') ??
    getMetaContent(root, 'meta[name="twitter:title"]');
  if (metaTitle) return collapseWhitespace(metaTitle);

  const titleTag = root.querySelector("title")?.textContent;
  if (titleTag?.trim()) return collapseWhitespace(titleTag);

  const h1 = root.querySelector("h1")?.textContent;
  return h1 ? collapseWhitespace(h1) : "";
}

function chooseContentRoot(root: HTMLElement): HTMLElement {
  const body = root.querySelector("body") ?? root;
  const candidates = [
    ...root.querySelectorAll("article"),
    ...root.querySelectorAll("main"),
    ...root.querySelectorAll('[role="main"]'),
  ];

  let best: HTMLElement | undefined;
  let bestLength = 0;

  for (const candidate of candidates) {
    const length = collapseWhitespace(candidate.textContent).length;
    if (length > bestLength) {
      best = candidate;
      bestLength = length;
    }
  }

  const bodyLength = collapseWhitespace(body.textContent).length;
  if (best && bestLength >= 200 && bestLength >= bodyLength * 0.25) {
    return best;
  }
  return body;
}

function absolutizeUrls(root: HTMLElement, baseUrl: string): void {
  for (const element of root.querySelectorAll("a[href]")) {
    const href = element.getAttribute("href");
    if (!href) continue;
    if (/^(#|javascript:|mailto:|tel:)/i.test(href)) continue;

    try {
      element.setAttribute("href", new URL(href, baseUrl).toString());
    } catch {
      // Leave malformed links untouched.
    }
  }

  for (const element of root.querySelectorAll("img[src]")) {
    const src = element.getAttribute("src");
    if (!src) continue;

    if (src.startsWith("data:")) {
      element.remove();
      continue;
    }

    try {
      element.setAttribute("src", new URL(src, baseUrl).toString());
    } catch {
      // Leave malformed image URLs untouched.
    }
  }
}

function createTurndownService(): TurndownService {
  return new TurndownService({
    headingStyle: "atx",
    hr: "---",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    emDelimiter: "_",
    strongDelimiter: "**",
    linkStyle: "inlined",
  });
}

export function extractHtml(
  html: string,
  baseUrl: string,
  format: PageFormat = "markdown",
): ExtractedPage {
  const root = parse(html, { comment: false });
  const title = extractTitle(root);

  for (const selector of CLUTTER_SELECTORS) {
    for (const element of root.querySelectorAll(selector)) {
      element.remove();
    }
  }

  const contentRoot = chooseContentRoot(root);
  absolutizeUrls(contentRoot, baseUrl);

  if (format === "text") {
    return {
      title,
      content: normalizeText(contentRoot.structuredText),
    };
  }

  try {
    const markdown = createTurndownService().turndown(contentRoot.innerHTML);
    const normalized = normalizeMarkdown(markdown);
    if (normalized) {
      return { title, content: normalized };
    }
  } catch {
    // Fall back to plain text below if Turndown cannot handle the markup.
  }

  return {
    title,
    content: normalizeText(contentRoot.structuredText),
  };
}
