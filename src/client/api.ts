// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to the action endpoint and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.
//
// Endpoint resolution (first non-empty wins):
//   1. `window.__GAMES_API_BASE__` — set by `config.js` next to index.html on
//      static hosts (GitHub Pages), pointing at the free Cloudflare Worker
//      backend, e.g. "https://madinatak-azka-api.<account>.workers.dev".
//   2. localStorage "games-api-base" — manual override for testing.
//   3. `<meta name="games-api-base" content="...">` in index.html.
//   4. "./actions" — same-origin default (Muse artifact, Vercel rewrite).
// A base without a trailing "/actions" gets "/actions" appended.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

declare global {
  interface Window {
    __GAMES_API_BASE__?: string;
  }
}

function resolveEndpoint(): string {
  let base = "";
  try {
    base =
      window.__GAMES_API_BASE__?.trim() ||
      window.localStorage.getItem("games-api-base")?.trim() ||
      document
        .querySelector<HTMLMetaElement>('meta[name="games-api-base"]')
        ?.content.trim() ||
      "";
  } catch {
    base = "";
  }
  if (!base) return "./actions";
  const clean = base.replace(/\/+$/, "");
  return clean.endsWith("/actions") ? clean : `${clean}/actions`;
}

export const API_ENDPOINT = resolveEndpoint();

export const api = createActionClient<typeof Actions>({ endpoint: API_ENDPOINT });

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "@hatch/space-sdk/client".
export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
