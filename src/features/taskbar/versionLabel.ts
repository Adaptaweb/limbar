import { t } from "../../i18n";
import type { WidgetChoice } from "./widgets";

/*
 * What a widget's versions are called, on the Widgets page and in a widget's right-click menu.
 */

/** A version's name; the digital clock's two by its date. */
const VARIANT_LABEL: Record<string, string> = {
  temp: "Temperatur",
  icon: "Nur Symbol",
  condition: "Symbol und Wetterlage",
  hours: "Nächste Stunden",
  analog: "Analog",
  zones: "Zwei Zeitzonen",
  dials: "Rundanzeigen",
  bars: "Balken",
  line: "CPU-Verlauf",
  countdown: "Countdown",
  ring: "Ring",
  system: "Systemlaufwerk",
  all: "Alle Laufwerke",
  fullest: "Vollstes Laufwerk",
  net: "Netzwerkverlauf",
  cpu: "Nach CPU",
  ram: "Nach Speicher",
  cells: "Zellen",
  gauge: "Zeiger",
  dots: "Punkte",
  classic: "Klassisch",
  coin: "Münze",
  stock: "Aktie",
  text: "Titelzeile",
  play: "Mit Wiedergabetaste",
  cover: "Cover und Tasten",
  disc: "Rund",
  track: "Mit Fortschritt",
  mic: "Nur Mikrofon",
  both: "Mikrofon und Ton",
  flip: "Klappzahlen",
  segment: "Eigene Uhr",
  weather: "Uhrzeit und Wetter",
  fulldate: "Wochentag und Datum",
  sheet: "Kalenderblatt",
  week: "Woche",
  world: "Andere Stadt",
  cities: "Weltuhren",
  // Today, not "Tag": that key is the daytime of the weather in several languages.
  day: "Heute",
  month: "Monat",
  year: "Jahr",
  details: "Details",
  forecast: "Nächste Tage",
  sun: "Sonnenaufgang und Sonnenuntergang",
  history: "Letzte 10 Minuten",
  fans: "Lüfter",
  lowest: "Schwächster Akku",
  devices: "Alle Geräte",
  left: "Mit Restzeit",
  badge: "Symbol mit Zähler",
  // Unread's second version; `apps` is Screen Time's Top apps.
  each: "Jede App einzeln",
  total: "Gesamtzeit",
  apps: "Top-Apps",
  hourly: "Nach Stunden",
  fullday: "Ganzer Tag",
  ahead: "Nächste Stunden",
  thumb: "Vorschau",
  keys: "Vorschau und Tasten",
};

export const choiceLabel = (c: WidgetChoice) => t(c.variant === "digital" ? (c.date ? "Uhrzeit und Datum" : "Nur Uhrzeit") : VARIANT_LABEL[c.variant ?? ""]);
