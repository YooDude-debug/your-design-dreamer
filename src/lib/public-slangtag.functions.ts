import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { isPathOwnedBy } from "@/lib/media-path-ownership";

export type PublicSlangTagView = {
  id: string;
  name: string;
  kind: "community" | "creator";
  region: string;
  duration: string;
  audio: string | null;
};

/**
 * Öffentlicher Lesezugriff für QR-Deep-Links (`/?slangtag=<id>`).
 *
 * Bewusst nur Lesen: es entstehen keine Besitzverhältnisse, keine Kopie und
 * keine Play-/Use-Statistik. Zurückgegeben werden ausschließlich freigegebene,
 * nicht gelöschte SlangTags mit einem kurzlebigen Signed-Link auf das Audio.
 */
export const getPublicSlangTag = createServerFn({ method: "GET" })
  .inputValidator((data) => z.object({ tagId: z.string().uuid() }).parse(data))
  .handler(async ({ data }): Promise<PublicSlangTagView | null> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: tag } = await supabaseAdmin
      .from("slang_tags")
      .select(
        "id,name,kind,region,duration,audio_url,owner_id,creator_id,deleted_at,moderation_status,unlock_type,follow_required",
      )
      .eq("id", data.tagId)
      .is("deleted_at", null)
      .eq("moderation_status", "approved")
      .maybeSingle();

    if (!tag) return null;

    // Gesperrte Creator-SlangTags (Follower, Abo, Exclusive Drop) bekommen
    // hier nie einen Audio-Link – dieser Weg ist ohne Anmeldung erreichbar.
    let locked = false;
    if (tag.kind === "creator") {
      const unlock = (tag as { unlock_type?: string | null }).unlock_type ?? null;
      const followRequired = (tag as { follow_required?: boolean | null }).follow_required === true;
      if (unlock === "premium" || unlock === "follow" || followRequired) locked = true;
      if (!locked) {
        const { count } = await supabaseAdmin
          .from("slang_tag_drops")
          .select("tag_id", { count: "exact", head: true })
          .eq("tag_id", tag.id);
        if ((count ?? 0) > 0) locked = true;
      }
    }

    const rawPath = locked ? null : ((tag.audio_url as string | null) ?? null);
    const t = tag as { owner_id?: string | null; creator_id?: string | null };
    const path = isPathOwnedBy(rawPath, [t.owner_id, t.creator_id]) ? rawPath : null;
    const audio = path
      ? ((await supabaseAdmin.storage.from("media").createSignedUrl(path, 60 * 60)).data
          ?.signedUrl ?? null)
      : null;

    return {
      id: tag.id,
      name: tag.name ?? "",
      kind: tag.kind === "creator" ? "creator" : "community",
      region: (tag.region as string | null) ?? "",
      duration: (tag.duration as string | null) ?? "",
      audio,
    };
  });
