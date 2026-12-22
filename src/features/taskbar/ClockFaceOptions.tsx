import { useState } from "react";
import { design } from "../../design/design";
import { t } from "../../i18n";
import { settings } from "../../settings/store";
import { Row, Segmented, Select, Slider, Switch } from "../../ui/controls";
import { ColorPicker } from "../themes/ColorPicker";
import { parseColor, toHex, WHITE } from "../themes/color";
import { FONT_NAMES, type FontId } from "../themes/themes";
import { CLOCK_FONTS, clockStack } from "./clockFace";
import { CLOCK_SIZE, type ClockFace } from "./model";
import { setTaskbar } from "./store";
import { MARK_SWATCHES, SizeRow } from "./TaskbarSettings";

const fontName = (id: ClockFace["font"]) => (id === "segments" ? t("Digitale Segmente") : id === "auto" ? t("Wie die App") : id === "rounded" ? t("Abgerundet") : FONT_NAMES[id as FontId]);

/** The clock's own version, under its versions in Settings → Taskbar → Screens: its font, how strong and how large, its colour and its date. The preview above and the bar follow at once. */
export function ClockFaceOptions() {
  const face = settings.use().taskbar.clockFace;
  const [picking, setPicking] = useState(false);
  const style = design.use();
  const set = (patch: Partial<ClockFace>) => setTaskbar((cur) => ({ clockFace: { ...cur.clockFace, ...patch } }));
  const segments = face.font === "segments";
  return (
    <>
      <Row icon="font_download" label={t("Schrift")}>
        <Select
          width="w-48"
          value={face.font}
          options={CLOCK_FONTS.map((value) => ({ value, label: fontName(value), font: value === "segments" ? undefined : clockStack(value, style) }))}
          onChange={(font) => set({ font })}
        />
      </Row>
      {segments ? (
        <Row icon="contrast" label={t("Unbeleuchtete Segmente zeigen")}>
          <Switch label={t("Unbeleuchtete Segmente zeigen")} checked={face.ghosts} onChange={(ghosts) => set({ ghosts })} />
        </Row>
      ) : (
        <Row icon="line_weight" label={t("Strichstärke")}>
          <Segmented<ClockFace["weight"]>
            id="clock-face-weight"
            size="sm"
            value={face.weight}
            onChange={(weight) => set({ weight })}
            options={[
              { value: "light", label: t("Dünn") },
              { value: "normal", label: t("Normal") },
              { value: "bold", label: t("Fett") },
            ]}
          />
        </Row>
      )}
      <SizeRow label={t("Größe")} value={`${face.size} px`}>
        <Slider label={t("Größe")} value={face.size} min={CLOCK_SIZE[0]} max={CLOCK_SIZE[1]} step={1} valueText={`${face.size} px`} onChange={(size) => set({ size })} />
      </SizeRow>
      <Row icon="palette" label={t("Farbe")}>
        <Segmented<ClockFace["color"]>
          id="clock-face-color"
          size="sm"
          value={face.color}
          onChange={(color) => {
            set({ color });
            setPicking(color === "custom");
          }}
          options={[
            { value: "auto", label: t("Automatisch") },
            { value: "accent", label: t("Akzent") },
            { value: "custom", label: t("Eigene") },
          ]}
        />
      </Row>
      {face.color === "custom" && (
        <>
          <Row icon="colors" label={<span className="tabular text-label-2">{face.hex}</span>}>
            <button aria-label={t("Farbe")} aria-expanded={picking} onClick={() => setPicking(!picking)} className="pressable size-6 rounded-full ring-1 ring-separator" style={{ background: face.hex }} />
          </Row>
          {picking && <ColorPicker value={parseColor(face.hex) ?? WHITE} onChange={(c) => set({ hex: toHex(c) })} swatches={MARK_SWATCHES} />}
        </>
      )}
      <Row icon="calendar_today" label={t("Datum neben der Uhrzeit")}>
        <Switch label={t("Datum neben der Uhrzeit")} checked={face.date} onChange={(date) => set({ date })} />
      </Row>
    </>
  );
}
