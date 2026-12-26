import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { assertPublicUrl, fetchPage, isPublicAddress } from "../src/fetch-page.js";

const config = loadConfig({ SEARCH_PROVIDER: "yahoo" });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isPublicAddress", () => {
  it.each([
    ["8.8.8.8", true],
    ["1.1.1.1", true],
    ["2606:4700:4700::1111", true],
    ["::ffff:8.8.8.8", true],
    ["127.0.0.1", false],
    ["10.0.0.1", false],
    ["172.16.0.1", false],
    ["192.168.1.1", false],
    ["169.254.169.254", false],
    ["100.64.0.1", false],
    ["0.0.0.0", false],
    ["224.0.0.1", false],
    ["::1", false],
    ["::", false],
    ["fc00::1", false],
    ["fe80::1", false],
    ["2001:db8::1", false],
    ["::ffff:127.0.0.1", false],
    ["not-an-ip", false],
  ])("classifies %s as public=%s", (address, expected) => {
    expect(isPublicAddress(address)).toBe(expected);
  });
});

describe("assertPublicUrl", () => {
  it("rejects localhost and private IP literals", async () => {
    await expect(assertPublicUrl(new URL("http://localhost:3000"), false)).rejects.toThrow(
      /Blocked private or reserved address/,
    );
    await expect(assertPublicUrl(new URL("http://127.0.0.1/"), false)).rejects.toThrow(
      /Blocked private or reserved address/,
    );
    await expect(assertPublicUrl(new URL("http://[::1]/"), false)).rejects.toThrow(
      /Blocked private or reserved address/,
    );
  });

  it("allows private URLs when explicitly enabled", async () => {
    await expect(assertPublicUrl(new URL("http://127.0.0.1/"), true)).resolves.toBeUndefined();
  });
});

describe("fetchPage", () => {
  it("rejects non-http protocols and embedded credentials", async () => {
    await expect(
      fetchPage({ url: "file:///etc/passwd", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/Only http/);

    await expect(
      fetchPage({ url: "https://user:pass@example.com/", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/credentials/);
  });

  it("blocks private URLs before making a request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchPage({ url: "http://127.0.0.1:8080/secret", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/Blocked private or reserved address/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("follows redirects and extracts HTML as Markdown", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = input.toString();
      if (url.endsWith("/start")) {
        return new Response(null, { status: 302, headers: { location: "/final" } });
      }
      return new Response(
        "<html><head><title>Final page</title></head><body><article><h1>Hello</h1><p>World</p></article></body></html>",
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const page = await fetchPage(
      { url: "http://93.184.216.34/start", maxChars: 5000, format: "markdown" },
      config,
    );

    expect(page.finalUrl).toBe("http://93.184.216.34/final");
    expect(page.title).toBe("Final page");
    expect(page.content).toContain("# Hello");
    expect(page.content).toContain("World");
    expect(page.truncated).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("blocks redirects to private addresses", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(null, { status: 302, headers: { location: "http://127.0.0.1/secret" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchPage({ url: "http://93.184.216.34/start", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/Blocked private or reserved address/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("truncates long content and reports it", async () => {
    const longText = "word ".repeat(1000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(longText, { headers: { "content-type": "text/plain" } })),
    );

    const page = await fetchPage(
      { url: "http://93.184.216.34/", maxChars: 500, format: "markdown" },
      config,
    );

    expect(page.truncated).toBe(true);
    expect(page.content.length).toBeLessThanOrEqual(500);
  });

  it("pretty-prints JSON responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response('{"hello":"world"}', {
            headers: { "content-type": "application/json; charset=utf-8" },
          }),
      ),
    );

    const page = await fetchPage(
      { url: "http://93.184.216.34/data.json", maxChars: 5000, format: "markdown" },
      config,
    );

    expect(page.content).toBe('{\n  "hello": "world"\n}');
    expect(page.title).toBe("93.184.216.34");
  });

  it("rejects PDFs and unsupported binary content", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("%PDF-1.7", { headers: { "content-type": "application/pdf" } })),
    );
    await expect(
      fetchPage({ url: "http://93.184.216.34/file.pdf", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/PDF pages are not supported/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/png" } })),
    );
    await expect(
      fetchPage({ url: "http://93.184.216.34/image.png", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/Unsupported content type/);
  });

  it("reports HTTP errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("missing", { status: 404, statusText: "Not Found" })),
    );

    await expect(
      fetchPage({ url: "http://93.184.216.34/missing", maxChars: 1000, format: "markdown" }, config),
    ).rejects.toThrow(/HTTP 404 Not Found/);
  });
});
