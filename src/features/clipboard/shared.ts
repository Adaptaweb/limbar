import { useEffect, useState } from "react";
import { File, ImageSquare, LinkSimple, TextAlignLeft, type Icon } from "../../ui/iconset";
import { t } from "../../i18n";
import { clipboard, type ClipItem } from "../../platform/clipboard";

export function useNow(interval: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

/** How long ago a copy was made. */
export function relative(time: number, now: number): string {
  const s = Math.max(0, (now - time) / 1000);
  if (s < 60) return t("Jetzt");
  if (s < 3600) return t("{n} Min.", { n: Math.floor(s / 60) });
  if (s < 86_400) return t("{n} Std.", { n: Math.floor(s / 3600) });
  return t("{n} T.", { n: Math.floor(s / 86_400) });
}

export const CLIP_ICONS: Record<ClipItem["kind"], Icon> = { text: TextAlignLeft, link: LinkSimple, image: ImageSquare, files: File };

export const clipKind = (kind: ClipItem["kind"]): string => (kind === "text" ? t("Text") : kind === "link" ? t("Link") : kind === "image" ? t("Bild") : t("Dateien"));

const NONE: ReadonlySet<number> = new Set();

/** The ids of the copies whose whole text or path holds `query`, from Rust; none until its answer for this text is in. */
export function useWholeText(query: string): ReadonlySet<number> {
  const [found, setFound] = useState<{ q: string; ids: ReadonlySet<number> }>({ q: "", ids: NONE });
  const q = query.trim();
  useEffect(() => {
    if (!q) return;
    let live = true;
    clipboard.find(q).then(
      (ids) => live && setFound({ q, ids: new Set(ids) }),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [q]);
  return found.q === q ? found.ids : NONE;
}
