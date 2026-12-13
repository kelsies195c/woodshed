// Share links: the screen's OpenUI Lang program and its state, deflated into the URL fragment (#s=...).
// The fragment never reaches a server. Opening a link costs no model call; the program is guarded first,
// because a link is input from anyone.

export interface Shared {
  v: 1;
  title: string;
  program: string;
  state: Record<string, unknown>;
}

/** Longest link we make or accept (chars after #s=); real screens are 1-3 KB deflated. */
export const MAX_SHARE = 12000;

const toB64url = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodeShare(s: Omit<Shared, "v">): Promise<string> {
  const json = JSON.stringify({ v: 1, title: s.title, program: s.program, state: s.state } satisfies Shared);
  return toB64url(await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw")));
}

/** Null for anything that isn't a well-formed share (the caller still guards the program). */
export async function decodeShare(code: string): Promise<Shared | null> {
  if (!code || code.length > MAX_SHARE || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
  try {
    const raw = await pipe(fromB64url(code), new DecompressionStream("deflate-raw"));
    if (raw.length > 200000) return null;
    const o = JSON.parse(new TextDecoder().decode(raw));
    if (o?.v !== 1 || typeof o.program !== "string" || typeof o.title !== "string") return null;
    const state = o.state && typeof o.state === "object" && !Array.isArray(o.state) ? o.state : {};
    // state values are plain data only ($bpm, $pattern...): drop anything else
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(state)) {
      if (!/^\$?[A-Za-z_][\w]{0,40}$/.test(k)) continue;
      if (["number", "string", "boolean"].includes(typeof v) || v === null) clean[k] = typeof v === "string" ? v.slice(0, 200) : v;
      else if (Array.isArray(v) && v.length <= 64 && v.every((x) => ["number", "string"].includes(typeof x))) clean[k] = v;
    }
    return { v: 1, title: o.title.slice(0, 120), program: o.program.slice(0, 40000), state: clean };
  } catch {
    return null;
  }
}
