import { useEffect, useRef, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { content } from "../../../design/motion";
import { t } from "../../../i18n";
import { Power } from "../../../ui/iconset";
import { powerButtonInfo } from "../../overview/powerButtonInfo";
import { gridKey } from "../folderModel";

const POWER = ["lock", "sleep", "restart", "shutdown"] as const;
export type StartPowerAction = (typeof POWER)[number];
/** What of the PC's power shows in the Start menu: nothing, the list of actions, or the question about one. */
export type StartPower = "list" | StartPowerAction | null;

/**
 * The PC's power in the Start menu: one named button, over it (`up`) or under it the four actions by name. None of them runs from here,
 * each asks first (PowerConfirm).
 */
export function PowerControl({ up = false, power, onPower }: { up?: boolean; power: StartPower; onPower: (p: StartPower) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = power === "list";
  useEffect(() => {
    if (open) list.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [open]);
  return (
    <div data-start-power className="relative shrink-0">
      <button
        ref={button}
        type="button"
        title={t("Herunterfahren, neu starten, Energie sparen oder sperren")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onPower(open ? null : "list")}
        className={`pressable flex h-8 items-center gap-1.5 rounded-full px-3 text-footnote font-medium text-label outline-none hover:bg-fill-3 focus-visible:bg-fill-3 ${open ? "bg-fill-3" : "bg-fill-2"}`}
      >
        <Power size={15} weight="bold" />
        {t("Herunterfahren")}
      </button>
      {open && (
        <div
          ref={list}
          role="menu"
          aria-label={t("Ein/Aus")}
          className={`absolute end-0 z-20 w-max min-w-[180px] rounded-[12px] bg-elevated p-1 shadow-[0_8px_24px_rgb(0_0_0/0.45)] ring-1 ring-separator ${up ? "bottom-full mb-2" : "top-full mt-2"}`}
          onKeyDown={(e) => {
            const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
            const to = gridKey(e.key, all.indexOf(e.target as HTMLElement), all.length, 1, false);
            if (to === undefined) return;
            e.preventDefault();
            all[to].focus({ preventScroll: true });
          }}
        >
          {POWER.map((id) => {
            const { icon: I, label } = powerButtonInfo(id);
            return (
              <button
                key={id}
                type="button"
                role="menuitem"
                onClick={() => onPower(id)}
                className="flex h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-start text-footnote text-label outline-none hover:bg-fill-2 focus-visible:bg-fill-2"
              >
                <I size={16} weight="bold" className="shrink-0 text-label-2" />
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

const question = (action: StartPowerAction) =>
  ({
    lock: () => [t("PC sperren?"), t("Deine Apps bleiben offen. Zum Weiterarbeiten meldest du dich wieder an.")],
    sleep: () => [t("PC in den Energiesparmodus versetzen?"), t("Deine Apps bleiben offen, und der PC verbraucht kaum Strom.")],
    restart: () => [t("PC neu starten?"), t("Alle Apps werden geschlossen. Speichere vorher deine Arbeit.")],
    shutdown: () => [t("PC herunterfahren?"), t("Alle Apps werden geschlossen. Speichere vorher deine Arbeit.")],
  })[action]();

/** The question before each action, over the whole menu. Cancel has the keyboard, so a second Enter never shuts anything down; Esc and a click beside it cancel. */
export function PowerConfirm({ action, onCancel, onRun }: { action: StartPowerAction; onCancel: () => void; onRun: () => void }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const still = useReducedMotion() === true;
  useEffect(() => cancel.current?.focus({ preventScroll: true }), []);
  const { icon: I, label } = powerButtonInfo(action);
  const [title, text] = question(action);
  const closes = action === "restart" || action === "shutdown";
  /** Tab and the arrows go between the two buttons and never to the menu behind. */
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Tab" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button")];
    all[all.indexOf(document.activeElement as HTMLElement) === 0 ? 1 : 0].focus({ preventScroll: true });
  };
  const BUTTON = "pressable flex h-9 flex-1 items-center justify-center rounded-full px-4 text-footnote font-medium outline-none focus-visible:ring-2 focus-visible:ring-label";
  return (
    <motion.div
      data-start-keep
      className="absolute inset-0 z-30 flex items-center justify-center rounded-[inherit] bg-black/50 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: content.enter }}
      onClick={(e) => e.target === e.currentTarget && onCancel()}
    >
      <motion.section
        role="alertdialog"
        aria-modal
        aria-labelledby="start-power-title"
        aria-describedby="start-power-text"
        onKeyDown={onKey}
        className="flex w-[320px] max-w-full flex-col items-center rounded-[24px] bg-elevated p-5 text-center shadow-[0_16px_48px_rgb(0_0_0/0.45)] ring-1 ring-separator"
        initial={still ? false : { transform: "scale(0.95)" }}
        animate={{ transform: "scale(1)", transition: content.enter }}
      >
        <span className={`mb-3 flex size-12 items-center justify-center rounded-full ${closes ? "bg-red/20 text-red" : "bg-fill-2 text-label"}`}>
          <I size={24} weight="bold" />
        </span>
        <h2 id="start-power-title" className="text-body font-semibold text-label">
          {title}
        </h2>
        <p id="start-power-text" className="mt-1 text-footnote text-label-2">
          {text}
        </p>
        <div className="mt-5 flex w-full gap-2">
          <button ref={cancel} type="button" onClick={onCancel} className={`${BUTTON} bg-fill-2 text-label hover:bg-fill-3`}>
            {t("Abbrechen")}
          </button>
          <button type="button" onClick={onRun} className={`${BUTTON} ${closes ? "bg-red text-notch" : "bg-primary text-on-primary"}`}>
            {label}
          </button>
        </div>
      </motion.section>
    </motion.div>
  );
}
