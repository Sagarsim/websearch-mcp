import type { PageResult } from "./fetch-page.js";
import type { SearchResult } from "./providers/types.js";

export function formatSearchResults(
  query: string,
  provider: string,
  results: SearchResult[],
): string {
  if (results.length === 0) {
    return `No results found for "${query}" (provider: ${provider}).`;
  }

  const lines = [
    `Search results for "${query}" (provider: ${provider}, ${results.length} result${results.length === 1 ? "" : "s"}):`,
    "",
  ];

  results.forEach((result, index) => {
    lines.push(`${index + 1}. ${result.title}`);
    lines.push(`   URL: ${result.url}`);
    if (result.source) lines.push(`   Source: ${result.source}`);
    if (result.publishedAt) lines.push(`   Published: ${result.publishedAt}`);
    if (result.snippet) lines.push(`   ${result.snippet}`);
    lines.push("");
  });

  return lines.join("\n").trimEnd();
}

export function formatPage(page: PageResult): string {
  const lines = [
    `Title: ${page.title || "(untitled)"}`,
    `URL: ${page.finalUrl}`,
    `Content-Type: ${page.contentType}`,
  ];

  if (page.truncated) {
    lines.push(`Note: Content truncated to ${page.content.length} characters.`);
  }

  lines.push("", page.content);
  return lines.join("\n");
}
