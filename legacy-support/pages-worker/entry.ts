interface Env {
  BACKEND: Fetcher;
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      if (!env.BACKEND) {
        return new Response(
          JSON.stringify({ error: "BACKEND binding unavailable" }),
          {
            status: 503,
            headers: { "Content-Type": "application/json; charset=utf-8" }
          }
        );
      }

      return env.BACKEND.fetch(request);
    }

    return env.ASSETS.fetch(request);
  }
};
