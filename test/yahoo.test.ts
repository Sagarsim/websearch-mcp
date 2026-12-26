import { describe, expect, it } from "vitest";
import { parseYahooResults } from "../src/providers/yahoo.js";

function card(options: {
  href: string;
  title: string;
  snippet?: string;
  source?: string;
}): string {
  return `
    <div class="sw-CardBase">
      <div class="sw-Card Algo Algo-anotherSuggest">
        <section>
          <div class="sw-Card__title">
            <a href="${options.href}" class="sw-Card__titleInner">
              <h3><span>${options.title}</span></h3>
              ${options.source ? `<span class="sw-Cite__textSiteName">${options.source}</span>` : ""}
            </a>
          </div>
          ${options.snippet ? `<p class="sw-Card__summary">${options.snippet}</p>` : ""}
        </section>
      </div>
    </div>
  `;
}

describe("parseYahooResults", () => {
  it("extracts organic results, snippets, and source names", () => {
    const html = `
      <html><body>
        ${card({
          href: "https://example.com/one",
          title: "First <b>Result</b>",
          snippet: "First <b>snippet</b> text.",
          source: "Example",
        })}
        ${card({
          href: "https://example.com/two",
          title: "Second Result",
          snippet: "Second snippet.",
        })}
      </body></html>
    `;

    expect(parseYahooResults(html, 5)).toEqual([
      {
        title: "First Result",
        url: "https://example.com/one",
        snippet: "First snippet text.",
        source: "Example",
      },
      {
        title: "Second Result",
        url: "https://example.com/two",
        snippet: "Second snippet.",
      },
    ]);
  });

  it("respects the result limit and removes duplicates", () => {
    const html = `
      ${card({ href: "https://example.com/one", title: "One" })}
      ${card({ href: "https://example.com/one", title: "One again" })}
      ${card({ href: "https://example.com/two", title: "Two" })}
      ${card({ href: "https://example.com/three", title: "Three" })}
    `;

    const results = parseYahooResults(html, 2);
    expect(results.map((result) => result.title)).toEqual(["One", "Two"]);
  });

  it("unwraps Yahoo redirect links", () => {
    const target = "https://example.com/article?x=1";
    const href = `https://r.search.yahoo.co.jp/_ylt=abc/RV=2/RE=1/RO=10/RU=${encodeURIComponent(target)}/RK=2/RS=xyz`;
    const html = card({ href, title: "Redirected" });

    expect(parseYahooResults(html, 5)[0]?.url).toBe(target);
  });

  it("returns an empty list when there are genuinely no results", () => {
    const html = "<html><body><p>に一致する情報は見つかりませんでした。</p></body></html>";
    expect(parseYahooResults(html, 5)).toEqual([]);
  });

  it("throws a helpful error when Yahoo serves a challenge page", () => {
    const html = "<html><body><p>JavaScriptが無効です。ブラウザの設定でJavaScriptを有効にしてください。</p></body></html>";
    expect(() => parseYahooResults(html, 5)).toThrow(/bot challenge/i);
  });
});
