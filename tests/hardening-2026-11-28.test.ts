import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  downloads: [] as string[],
  signed: [] as string[],
  tag: null as Record<string, unknown> | null,
  ownTag: null as Record<string, unknown> | null,
  upserts: 0,
  isCreator: false,
}));

function chain(result: unknown) {
  const c: Record<string, unknown> = {};
  for (const k of ["select", "eq", "is", "or", "in", "order", "limit", "overlaps", "gte"])
    c[k] = () => c;
  c.maybeSingle = async () => ({ data: result });
  c.upsert = async () => {
    state.upserts++;
    return { error: null };
  };
  c.update = () => ({ eq: async () => ({}) });
  c.insert = async () => ({ error: null });
  return c;
}

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn };
    return b;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (t: string) => chain(t === "slang_tags" ? state.tag : null),
    rpc: async () => ({ data: state.isCreator }),
    storage: {
      from: () => ({
        download: async (p: string) => {
          state.downloads.push(p);
          return { data: null, error: "x" };
        },
        createSignedUrl: async (p: string) => {
          state.signed.push(p);
          return { data: { signedUrl: "u" } };
        },
      }),
    },
  },
}));

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

describe("Szenario 3: fremde Audios", () => {
  it("Chat-Übersetzung lädt kein fremdes Audio, das A in seine Nachricht eingetragen hat", async () => {
    state.downloads = [];
    const { translateMessageForViewer } = await import("@/lib/translate-message.server");
    const msg = {
      id: "m",
      conversation_id: "c",
      sender_id: A,
      kind: "audio",
      body: null,
      media_url: `${B}/audio/x.webm`,
      chat_slang_tag_id: null,
      source_language: null,
      transcript: null,
    };
    const client = { from: (t: string) => chain(t === "messages" ? msg : null) };
    const r = await translateMessageForViewer(client, "m", "de" as never);
    expect(state.downloads).toEqual([]);
    expect(r.status).toBe("empty");
  });

  it("öffentlicher Tag-Link signiert kein fremdes Audio", async () => {
    state.signed = [];
    state.tag = {
      id: "t",
      name: "x",
      kind: "community",
      audio_url: `${B}/audio/x.webm`,
      owner_id: A,
      creator_id: null,
    };
    const { getPublicSlangTag } = await import("@/lib/public-slangtag.functions");
    const r = await (
      getPublicSlangTag as unknown as (a: unknown) => Promise<{ audio: string | null }>
    )({ data: { tagId: "t" } });
    expect(state.signed).toEqual([]);
    expect(r.audio).toBeNull();
  });

  it("öffentlicher Tag-Link signiert eigenes Audio weiterhin", async () => {
    state.signed = [];
    state.tag = {
      id: "t",
      name: "x",
      kind: "community",
      audio_url: `${A}/audio/x.webm`,
      owner_id: A,
      creator_id: null,
    };
    const { getPublicSlangTag } = await import("@/lib/public-slangtag.functions");
    await (getPublicSlangTag as unknown as (a: unknown) => Promise<unknown>)({
      data: { tagId: "t" },
    });
    expect(state.signed).toEqual([`${A}/audio/x.webm`]);
  });

  it("Moderation lädt kein fremdes Audio herunter", async () => {
    state.downloads = [];
    state.tag = {
      id: "t",
      name: "x",
      kind: "community",
      owner_type: "user",
      moderation_status: "pending",
      audio_url: `${B}/audio/x.webm`,
      owner_id: A,
      creator_id: null,
    };
    const { runModeration } = await import("@/lib/moderation.server");
    const r = await runModeration("t");
    expect(state.downloads).toEqual([]);
    expect(r.status).toBe("review");
  });
});

describe("Szenario 9: fremde Tag Drops", () => {
  it("lehnt Drop für fremden Tag ab", async () => {
    state.upserts = 0;
    const { setCreatorSlangTagDrop } = await import("@/lib/creator-subscription.functions");
    const ctx = { userId: A, supabase: { from: () => chain(null) } };
    const r = await (setCreatorSlangTagDrop as unknown as (a: unknown) => Promise<unknown>)({
      data: { tagId: B, active: true, maxClaims: null, endsAt: null, remove: false },
      context: ctx,
    });
    expect(r).toEqual({ error: "forbidden" });
    expect(state.upserts).toBe(0);
  });
});

describe("Szenario 5: Abo ohne Creator-Freischaltung", () => {
  it("verweigert Checkout bei Nutzer ohne Creator-Rolle", async () => {
    state.isCreator = false;
    const { createCreatorSubscriptionCheckout } = await import("@/lib/creator-subscription.server");
    await expect(
      createCreatorSubscriptionCheckout(A, {
        creatorId: B,
        environment: "sandbox" as never,
        returnUrl: "https://y-dude.com/x",
      }),
    ).rejects.toThrow("creator_not_eligible");
  });
});
