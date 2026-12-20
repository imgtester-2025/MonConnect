// Small CORS and JSON helpers shared by browser-facing Edge Functions.
export const env = (name: string) => Deno.env.get(name) ?? "";

export function cors(origin: string | null): Record<string, string> {
  const allowed = env("ALLOWED_ORIGINS").split(",").map((o) => o.trim()).filter(Boolean);
  const allow = origin && allowed.includes(origin) ? origin : allowed[0] ?? "";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    Vary: "Origin",
  };
}

export function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}
