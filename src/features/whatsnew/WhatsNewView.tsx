import { useEffect, useState } from "react";
import { Heart, Star } from "../../ui/iconset";
import { between, changelog, useUnseen } from "../../lib/changelog";
import { checkForUpdate, installUpdate, update } from "../../lib/update";
import { openSponsors, openStoreReview } from "../../platform/services";
import { t } from "../../i18n";
import { closeNotch } from "../../notch/useNotchState";
import { Button } from "../../ui/controls";
import { ChangelogList } from "./ChangelogList";
import type { WhatsNew } from "./model";
import { dismissWhatsNew, opened } from "./store";

/*
 *   New in Crest 0.3.2
 *   0.3.2                    2 Nov 2026
 *   · A month in the Calendar …
 *   ─────────────────────────────────────
 *   Crest is free … support it.   [♥ Support on GitHub]
 *
 * For a new version the foot asks instead: Install it now? Crest restarts.   [Later] [Install now]
 */
export function WhatsNewView() {
  const u = update.use();
  const unseen = useUnseen();
  // Opening the page marks its notice seen, which empties `unseen`: what to show is taken once, on mount.
  const [news] = useState<WhatsNew>(() => opened.get() ?? (unseen[0] ? { kind: "updated", version: unseen[0].version } : null));
  const [installed] = useState(() => (unseen.length ? unseen : changelog.filter((e) => e.version === u.current)));
  // Again when the download ends: closing the page then answers "later" to the question it asks.
  const ready = u.phase === "ready";
  useEffect(() => {
    if (news) dismissWhatsNew(news);
  }, [news, ready]);

  // The offer stays the page's subject even if the download fails or a check runs meanwhile; only the button follows the phase.
  const available = news?.kind === "available";
  const entries = available ? (u.notes && u.current ? between(u.notes, u.current, news.version) : []) : installed;
  const version = news?.version ?? u.current;
  // Left by closing, the page must not come back with this notice when the notch opens on it again.
  useEffect(() => () => opened.set(null), []);

  return (
    <div className="flex h-full flex-col px-4 pt-1 pb-3">
      <h2 className="px-3 pb-1 text-title font-semibold text-label">
        {available ? t(ready || u.phase === "installing" ? "Crest {v} ist bereit" : "Crest {v} ist verfügbar", { v: version ?? "" }) : t("Neu in Crest {v}", { v: version ?? "" })}
      </h2>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 [scrollbar-width:none]" style={{ maskImage: "linear-gradient(180deg, #000 calc(100% - 20px), transparent)" }}>
        <ChangelogList entries={entries} />
      </div>
      <div className="mx-3 flex items-center gap-3 border-t border-separator pt-3">
        <p className={`min-w-0 flex-1 ${available ? "text-footnote text-label-2" : "text-caption text-label-3"}`}>
          {available ? offerText(u) : t("Crest ist kostenlos, ohne Werbung, und wird von einer Person entwickelt. Wenn es dir gefällt, kannst du es unterstützen.")}
        </p>
        {u.store && (
          <Button icon={Star} onClick={openStoreReview}>
            {t("Crest bewerten")}
          </Button>
        )}
        {!available && (
          <Button icon={Heart} primary onClick={openSponsors}>
            {t("Auf GitHub unterstützen")}
          </Button>
        )}
        {available && (ready || u.phase === "available") && <Button onClick={closeNotch}>{t("Später")}</Button>}
        {available &&
          (u.phase === "downloading" || u.phase === "installing" ? (
            <span className="tabular shrink-0 text-footnote text-label-2">{u.phase === "installing" ? t("Wird installiert …") : t("Wird geladen … {n} %", { n: Math.round(u.progress * 100) })}</span>
          ) : ready || u.phase === "available" ? (
            <Button primary onClick={() => void installUpdate()}>
              {offerAction(u)}
            </Button>
          ) : (
            // A failed download, or a check under way: the offer has to be found again before it installs.
            <Button primary disabled={u.phase === "checking"} onClick={() => void checkForUpdate()}>
              {t("Erneut versuchen")}
            </Button>
          ))}
      </div>
    </div>
  );
}

type Updating = ReturnType<typeof update.get>;

/** The question beside the buttons, or what went wrong. */
function offerText(u: Updating): string {
  if (u.phase === "ready") return u.installFailed ? t("Installation fehlgeschlagen, später noch einmal versuchen") : t("Jetzt installieren? Crest startet dabei neu.");
  if (u.phase === "downloading") return t("Danach fragt Crest, ob sie jetzt oder später installiert wird.");
  return u.phase === "available" && u.installFailed ? t("Download fehlgeschlagen, später noch einmal versuchen") : "";
}

/** The offer's button: install what is downloaded, else download it (a portable copy does both at once). */
export function offerAction(u: Updating): string {
  return u.phase === "ready" ? t("Jetzt installieren") : u.oneStep ? t("Jetzt aktualisieren") : t("Laden");
}
