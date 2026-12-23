// The categories of the Start menu's centred panel. Windows does not say what an app is for, so the name and the id tell (KNOWN), and the
// user puts right what they get wrong (settings `startCategories`). Pure, so it runs under the tests.

import type { LauncherApp } from "../../launcher/apps.ts";
import { fold } from "../../settings/search.ts";

/** In the order their chips stand; "other" takes what nothing tells. */
export const START_CATEGORIES = ["tools", "work", "talk", "create", "media", "games", "dev", "other"] as const;
export type StartCategory = (typeof START_CATEGORIES)[number];

/** Keys for t(). */
export const CATEGORY_LABEL: Record<StartCategory, string> = {
  tools: "Dienstprogramme",
  work: "Produktivität",
  talk: "Kommunikation",
  create: "Kreativität",
  media: "Medien",
  games: "Spiele",
  dev: "Entwicklung",
  other: "Andere",
};

/** Word starts that tell a category, folded; the first category that has one wins, so the narrower ones come first. */
const KNOWN: [StartCategory, string][] = [
  ["dev", "visual studio|vs ?code|vscode|code$|cursor$|windsurf|antigravity|codex|git\\b|github|gitkraken|sourcetree|docker|postman|insomnia|terminal|windows ?terminal|powershell|command prompt|simbolo del sistema|eingabeaufforderung|node\\.?js|python|idle\\b|android studio|intellij|pycharm|webstorm|phpstorm|rider\\b|xampp|laragon|dbeaver|heidisql|mysql|mongodb|pgadmin|wsl|ubuntu|debian|sublime|notepad\\+\\+|filezilla|putty|winscp|unity hub|unreal"],
  ["games", "steam\\b|epic games|xbox|game|juego|spiele|battle\\.net|riot|valorant|league of|minecraft|roblox|ubisoft|ea$|ea app|gog\\b|solitaire|solitario|chess|ajedrez|geforce now|playnite|heroic"],
  ["create", "photoshop|illustrator|lightroom|premiere|after effects|indesign|audition|adobe (?!acrobat)|figma|canva|gimp|inkscape|blender|paint|ms ?paint|davinci|capcut|clipchamp|krita|affinity|autocad|fusion|freecad|sketchup|creality|cura|bambu|prusa|coreldraw|audacity|fl studio|ableton|reaper|obs\\b|obs studio"],
  ["talk", "whatsapp|telegram|discord|slack|teams|ms ?teams|zoom|skype|signal\\b|outlook|mail|correo|thunderbird|messenger|gmail|google meet|google chrome|chrome\\b|microsoft edge|ms ?edge|edge\\b|firefox|opera\\b|brave|vivaldi|browser|navegador|phone link|enlace movil|your ?phone|contacts|contactos|instagram|facebook|linkedin"],
  ["media", "spotify|vlc|music|musica|photos|fotos|zune|video|netflix|youtube|disney|prime video|media player|reproductor|plex|tidal|deezer|movies|peliculas|camera|camara|kamera|sound ?recorder|voice recorder|grabadora|kindle|foobar|winamp|itunes|hbo|max$|twitch|crunchyroll"],
  ["work", "word\\b|winword|excel|powerpoint|onenote|office|access$|publisher|notion|obsidian|trello|asana|calendar|calendario|kalender|acrobat|pdf|sumatra|to do|todos|evernote|libreoffice|openoffice|google (?:docs|drive|sheets|slides)|onedrive|one ?drive|dropbox|sticky|(?<!bloc de )notas|notes|claude|chatgpt|copilot|gemini|perplexity|linear$|jira|clickup|visio"],
  ["tools", "calculator|calculadora|rechner|windows ?calculator|settings|configuracion|einstellungen|immersive ?control|explorer|file explorer|explorador|notepad|bloc de notas|snipping|screen ?sketch|recortes|clock|alarms|reloj|store|tienda|windows ?store|weather|tiempo$|bing ?weather|maps|mapas|7-zip|winrar|winzip|control panel|panel de control|task manager|administrador|disk|disco|driver|nvidia|amd\\b|intel\\b|realtek|corsair|icue|logitech|logi\\b|razer|msi\\b|asus|armoury|afterburner|rivatuner|cpu-z|gpu-z|hwinfo|hwmonitor|crystaldisk|ccleaner|malwarebytes|security|seguridad|defender|vpn|nordvpn|teamviewer|anydesk|remote desktop|escritorio remoto|conexion a escritorio|rufus|powertoys|backup|copia de seguridad|magnif|lupa|narrator|narrador|on-screen|teclado en|voice access|character map|mapa de caracteres|services|servicios|event viewer|visor de eventos|odbc|registry|editor del registro|system|informacion del sistema|limpieza|limbar|crest|rainmeter|everything|run$|ejecutar|quick assist|asistencia rapida|get help|obtener ayuda|qbittorrent|utorrent"],
];
const RULES = KNOWN.map(([id, words]) => [id, new RegExp(`(?:^|[^a-z0-9])(?:${words})`)] as const);

/** What an app is for by its name, or else by its id: a Store app's keeps its English name in every language. */
export function guessCategory(app: Pick<LauncherApp, "id" | "name">): StartCategory {
  const name = fold(app.name).trim();
  const id = fold((app.id.split("\\").pop() ?? "").replace(/_.*$/, "").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2")).replace(/\.(exe|lnk)$/, "");
  for (const text of [name, id]) {
    const rule = RULES.find(([, re]) => re.test(text));
    if (rule) return rule[0];
  }
  return "other";
}

export type OwnCategories = Record<string, StartCategory>;

export const categoryOf = (app: Pick<LauncherApp, "id" | "name">, own: OwnCategories): StartCategory => (Object.hasOwn(own, app.id) ? own[app.id] : guessCategory(app));

/** The categories the user gave, by app id, without what is none. */
export function normalizeCategories(v: unknown): OwnCategories {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, StartCategory] => START_CATEGORIES.includes(e[1] as StartCategory)));
}

/** The apps of each category that has any, in the chips' order and each in the order given; a pin counts as an app. */
export function byCategory<A extends Pick<LauncherApp, "id" | "name">>(apps: readonly A[], own: OwnCategories): { id: StartCategory; apps: A[] }[] {
  const all = new Map<StartCategory, A[]>(START_CATEGORIES.map((c) => [c, []]));
  for (const a of apps) all.get(categoryOf(a, own))!.push(a);
  return [...all].filter(([, list]) => list.length).map(([id, list]) => ({ id, apps: list }));
}
