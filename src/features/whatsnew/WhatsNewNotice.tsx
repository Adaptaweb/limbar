import { APP_NAME } from "../../lib/brand";
import { update } from "../../lib/update";
import { ArrowCircleUp, Gift, X } from "../../ui/iconset";
import { openOn } from "../../notch/nav";
import { NOTICE_BUTTON as BUTTON, NoticeButton } from "../../notch/row/NoticeButton";
import { noticeCard } from "../../notch/row/NoticeCard";
import { t } from "../../i18n";
import type { WhatsNew } from "./model";
import { dismissWhatsNew, opened } from "./store";

/** "Crest 0.3.2" with "What's new", or how far its download is, as a card, and dismiss. A click on the text opens the page. */
export function whatsNewNotice(news: NonNullable<WhatsNew>, max: number) {
  const available = news.kind === "available";
  const Icon = available ? ArrowCircleUp : Gift;
  const { phase, progress } = update.get();
  const offer = phase === "downloading" ? t("Wird geladen … {n} %", { n: Math.round(progress * 100) }) : phase === "ready" ? t("Bereit zum Installieren") : t("Update verfügbar");
  const open = () => {
    opened.set(news);
    openOn("whatsnew");
  };
  return noticeCard(
    {
      key: `whatsnew:${news.kind}:${news.version}`,
      icon: <Icon size={16} weight="fill" />,
      hue: "violet",
      title: `${APP_NAME} ${news.version}`,
      text: available ? offer : t("Neuerungen"),
      onOpen: open,
      hoverOpen: open,
      actionsWidth: BUTTON,
      actions: (
        <NoticeButton label={t("Ausblenden")} onClick={() => dismissWhatsNew(news)}>
          <X size={12} weight="bold" />
        </NoticeButton>
      ),
    },
    max,
  );
}
