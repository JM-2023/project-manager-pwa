import { describe, expect, it } from "vitest";
import type { AppContext } from "./api/_utils/types";
import { isSideAddress, onRequest } from "./_middleware";

function contextFor(url: string): { context: AppContext; reached: () => boolean } {
  let reached = false;
  const context = {
    request: new Request(url),
    next: async () => {
      reached = true;
      return new Response("app", { status: 200 });
    }
  } as unknown as AppContext;
  return { context, reached: () => reached };
}

describe("side addresses", () => {
  it("tells the project's own address from deployment and branch aliases", () => {
    expect(isSideAddress("project-manager-pwa.pages.dev")).toBe(false);
    expect(isSideAddress("b082466f.project-manager-pwa.pages.dev")).toBe(true);
    expect(isSideAddress("settle-preview.project-manager-pwa.pages.dev")).toBe(true);
    expect(isSideAddress("localhost")).toBe(false);
    expect(isSideAddress("tasks.example.com")).toBe(false);
  });

  it("answers 404 on a side address without reaching the app", async () => {
    for (const path of ["/", "/api/auth/status", "/api/bootstrap", "/sw.js"]) {
      const { context, reached } = contextFor(`https://b082466f.project-manager-pwa.pages.dev${path}`);
      const response = await onRequest(context);
      expect(response.status).toBe(404);
      expect(reached()).toBe(false);
    }
  });

  it("serves the project's own address with the security headers", async () => {
    const { context, reached } = contextFor("https://project-manager-pwa.pages.dev/");
    const response = await onRequest(context);
    expect(response.status).toBe(200);
    expect(reached()).toBe(true);
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(response.headers.get("X-Frame-Options")).toBe("DENY");
  });
});

describe("content-hashed assets", () => {
  function contextAnswering(url: string, body: string, type: string): AppContext {
    return {
      request: new Request(url),
      next: async () => new Response(body, { status: 200, headers: { "Content-Type": type } })
    } as unknown as AppContext;
  }

  it("keeps a real asset for a year", async () => {
    const response = await onRequest(
      contextAnswering("https://project-manager-pwa.pages.dev/assets/index-abc123.css", ":root{}", "text/css; charset=utf-8")
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("Content-Type")).toContain("text/css");
  });

  it("answers a missing asset with a 404 nobody may store, not the app's HTML", async () => {
    // Pages falls back to index.html for a path it doesn't have.
    const response = await onRequest(
      contextAnswering("https://project-manager-pwa.pages.dev/assets/index-gone99.css", "<!doctype html>", "text/html; charset=utf-8")
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).not.toContain("text/html");
  });

  it("leaves the app's own HTML outside /assets alone", async () => {
    const response = await onRequest(
      contextAnswering("https://project-manager-pwa.pages.dev/", "<!doctype html>", "text/html; charset=utf-8")
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
  });
});
