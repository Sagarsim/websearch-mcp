import { describe, expect, it } from "vitest";
import { extractHtml, stripHtml, truncateText } from "../src/html.js";

const SAMPLE_HTML = `
<!doctype html>
<html>
  <head>
    <title>Fallback title</title>
    <meta property="og:title" content="OG Title">
  </head>
  <body>
    <nav>Navigation links</nav>
    <article>
      <h1>Article heading</h1>
      <p>Hello <a href="/docs">docs</a> and <a href="https://other.example/x">other</a>.</p>
      <script>window.bad = true;</script>
      <img src="/image.png" alt="A picture">
      <img src="data:image/png;base64,AAAA" alt="Inline image">
    </article>
    <aside>Sidebar content</aside>
    <footer>Footer content</footer>
  </body>
</html>
`;

describe("extractHtml", () => {
  it("extracts the main article as Markdown with absolute URLs", () => {
    const page = extractHtml(SAMPLE_HTML, "https://example.com/blog/post", "markdown");

    expect(page.title).toBe("OG Title");
    expect(page.content).toContain("# Article heading");
    expect(page.content).toContain("[docs](https://example.com/docs)");
    expect(page.content).toContain("[other](https://other.example/x)");
    expect(page.content).toContain("![A picture](https://example.com/image.png)");
    expect(page.content).not.toContain("Navigation links");
    expect(page.content).not.toContain("Sidebar content");
    expect(page.content).not.toContain("Footer content");
    expect(page.content).not.toContain("window.bad");
    expect(page.content).not.toContain("data:image");
  });

  it("extracts plain text when requested", () => {
    const page = extractHtml(SAMPLE_HTML, "https://example.com/blog/post", "text");

    expect(page.title).toBe("OG Title");
    expect(page.content).toContain("Article heading");
    expect(page.content).toContain("Hello docs and other.");
    expect(page.content).not.toContain("Navigation links");
    expect(page.content).not.toContain("Footer content");
  });

  it("falls back to the title tag and body when no article is present", () => {
    const html = "<html><head><title>Plain page</title></head><body><p>Just some text.</p></body></html>";
    const page = extractHtml(html, "https://example.com/", "markdown");

    expect(page.title).toBe("Plain page");
    expect(page.content).toContain("Just some text.");
  });
});

describe("stripHtml", () => {
  it("removes tags and collapses whitespace", () => {
    expect(stripHtml("  Hello <b>world</b>\n &amp; friends  ")).toBe("Hello world & friends");
  });
});

describe("truncateText", () => {
  it("returns short text unchanged", () => {
    expect(truncateText("short", 10)).toEqual({ text: "short", truncated: false });
  });

  it("truncates at a word boundary when possible", () => {
    const result = truncateText("one two three four five", 14);
    expect(result.truncated).toBe(true);
    expect(result.text).toBe("one two three");
  });

  it("does not split a surrogate pair", () => {
    const result = truncateText("abc😀def", 4);
    expect(result.truncated).toBe(true);
    expect(result.text).toBe("abc");
  });
});
