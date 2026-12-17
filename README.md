<p align="center">
  <img src="src-tauri/icons/source.svg" alt="Logo de Limbar" width="112" height="112" />
</p>

<h1 align="center">Limbar</h1>

<p align="center">
  <b>Una barra de tareas propia para Windows, una por pantalla, con fondos de pantalla en movimiento, notch opcional y widgets.</b>
</p>

<p align="center">
  <a href="https://github.com/Adaptaweb/limbar/releases/latest"><img src="https://img.shields.io/github/v/release/Adaptaweb/limbar?style=flat&label=versi%C3%B3n&color=84CC16&logo=github&logoColor=white" alt="Última versión" /></a>
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?style=flat&logo=windows&logoColor=white" alt="Windows 10 y 11" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencia-GPL--3.0-blue?style=flat" alt="Licencia GPL-3.0" /></a>
</p>

<p align="center">
  <a href="https://github.com/Adaptaweb/limbar/releases/latest"><b>Descargar</b></a>
  &nbsp;·&nbsp;
  <a href="#qué-trae"><b>Qué trae</b></a>
  &nbsp;·&nbsp;
  <a href="#-fondos-de-pantalla-en-movimiento"><b>Fondos en movimiento</b></a>
  &nbsp;·&nbsp;
  <a href="#widgets-con-un-clic"><b>Widgets</b></a>
  &nbsp;·&nbsp;
  <a href="#instalación"><b>Instalación</b></a>
  &nbsp;·&nbsp;
  <a href="#basado-en-crest"><b>Basado en Crest</b></a>
</p>

<p align="center">
  <img src="docs/limbar/barra-principal.png" alt="La barra de tareas de Limbar en la pantalla principal" />
</p>

## Qué es

Limbar reemplaza la barra de tareas de Windows por una propia: más limpia, configurable pieza a pieza y pensada para varios monitores. Cada pantalla tiene su barra, con sus propios elementos, tamaño y fondo de pantalla. Detrás de los iconos, cada pantalla puede tener **su propio fondo de video en movimiento**, sin programas extra. Arriba de la pantalla puede vivir una notch al estilo Dynamic Island, que se activa o se apaga con un interruptor.

Es una versión modificada de [Crest](https://github.com/andrealo20/crest) de Andrea Loroni, de código abierto bajo la GPL-3.0. Limbar se centra en la barra de tareas y en el uso con varias pantallas.

## Qué trae

### Una barra por pantalla

Cada monitor tiene su propia barra. Desde **Configuración → Barra de tareas** eliges la pantalla y la barra misma hace de menú: un clic en un elemento muestra sus versiones y opciones, y desde **Añadir a la barra** se suman relojes, widgets, botones de Windows y herramientas.

- Activa o desactiva la barra en cada pantalla.
- Altura, tamaño de iconos y de widgets por pantalla.
- En la pantalla secundaria puedes mostrar solo las aplicaciones abiertas en esa pantalla.
- El menú Inicio se abre en la pantalla donde lo pulsas.
- Reloj personalizado (fecha, segundos, pantalla de segmentos, analógico, con clima) en cada barra.

<p align="center">
  <img src="docs/limbar/ajustes-barra.png" alt="Configuración de la barra de tareas por pantalla" />
</p>

<p align="center">
  <img src="docs/limbar/barra-secundaria.png" alt="La barra de la pantalla secundaria con sus propios widgets" />
</p>

### 🎬 Fondos de pantalla en movimiento

**Pon un video como fondo de escritorio, sin instalar nada más.** Limbar reproduce el video él mismo, detrás de los iconos del escritorio, sin Wallpaper Engine, Lively ni Screen+.

- **Un video distinto en cada pantalla**, o el mismo en todas.
- Archivos `.mp4`, `.m4v` y `.mov`, ajustados a la pantalla (llenar o encajar).
- **Decodificado en la tarjeta gráfica** (Media Foundation y Direct3D 11): casi no usa procesador.
- **Se pausa solo** cuando una ventana tapa esa pantalla, con el portátil a batería y con el PC bloqueado; vuelve a moverse al despejarse.
- Si un video no se puede reproducir, queda la imagen de fondo de Windows.

Se elige en **Configuración → Barra de tareas → Fondo de pantalla**: escoge la pantalla arriba y su video debajo.

<p align="center">
  <img src="docs/limbar/gif-fondo.gif" alt="Un fondo de lluvia en movimiento detrás de la barra de Limbar" width="800" />
</p>

### Baterías de tus dispositivos

El widget de baterías muestra el ratón, el teclado, los audífonos y el mando, tanto por Bluetooth como por receptor USB (por ejemplo, teclados AULA o mandos GameSir con su adaptador). Tú eliges qué dispositivos ver y en qué orden. Un clic abre una página con el detalle de cada uno: tipo, conexión, porcentaje, si está cargando, si la batería está baja o si está apagado, y hace cuánto se leyó por última vez.

<p align="center">
  <img src="docs/limbar/gif-baterias.gif" alt="Un clic en el widget de baterías abre la lista de dispositivos" width="800" />
</p>

<p align="center">
  <img src="docs/limbar/baterias.png" alt="Página de baterías de dispositivos" width="720" />
</p>

### Widgets con un clic

Cada widget de la barra se abre con un clic y se cierra con otro.

**Uso de IA.** Los anillos muestran cuánto llevas gastado de tus servicios de IA (en la imagen, Claude, ChatGPT y OpenRouter). Al abrirlos ves el uso de la sesión y de la semana, cuándo se reinician, a qué hora llegarás al límite a tu ritmo actual y lo que llevas gastado hoy y en 7 días.

<p align="center">
  <img src="docs/limbar/gif-ia.gif" alt="El widget de uso de IA con Claude, ChatGPT y OpenRouter" width="800" />
</p>

**Clima.** La temperatura en la barra; al abrirlo, el tiempo de ahora, las próximas horas y los próximos 7 días, con viento, humedad, lluvia, amanecer y atardecer.

<p align="center">
  <img src="docs/limbar/gif-clima.gif" alt="El widget del clima con el pronóstico por horas y por días" width="800" />
</p>

**Calendario.** La fecha en la barra; al abrirla, el mes y tus eventos. Se conecta a Google, Outlook o iCloud con un enlace ICS o una cuenta CalDAV, y solo lee.

<p align="center">
  <img src="docs/limbar/gif-calendario.gif" alt="El widget de fecha abre el calendario del mes" width="800" />
</p>

### La notch, en su propia pestaña

**Configuración → Notch** muestra la notch dibujada en su pantalla con el interruptor **Mostrar el notch**. Encendida, debajo está toda su apariencia: pantalla, borde, estilo (notch, cápsula o línea), tamaño y contenido. Apagada, queda solo la barra, y puedes seguir viendo los avisos de volumen, brillo y notificaciones.

<p align="center">
  <img src="docs/limbar/ajustes-notch.png" alt="La pestaña Notch de la configuración" />
</p>

### Todo en su sitio

La configuración tiene cuatro pestañas: **Barra de tareas**, **Notch**, **Todas las barras** y **Limbar**. Lo que comparten la notch y el panel de la barra (herramientas, temporizador, IA, avisos, plugins, recursos y ventanas) está en **Limbar**, junto a temas, conexiones y la configuración general, así que ningún ajuste aparece dos veces.

<p align="center">
  <img src="docs/limbar/ajustes-todas-las-barras.png" alt="Ajustes compartidos por todas las barras" />
</p>

<p align="center">
  <img src="docs/limbar/ajustes-limbar.png" alt="La pestaña Limbar con las demás secciones" />
</p>

### Se actualiza sola

Limbar busca versiones nuevas en las releases de este repositorio al arrancar y cada 4 horas. Si hay una, la descarga, comprueba su firma, la instala y se reinicia. Si prefieres decidir tú, apaga **Instalar sola** en **Configuración → Limbar → General → Actualizaciones** y solo te avisará.

<p align="center">
  <img src="docs/limbar/actualizaciones.png" alt="Ajustes de actualizaciones" />
</p>

### Y todo lo que ya traía Crest

Panel con herramientas (música con letras, temporizador, notas, portapapeles, terminal, clima, calendario, monitor del sistema y más), temas de color, estilo Material, efecto cristal, reglas para juegos y pantalla completa, atajos de teclado y 12 idiomas. El detalle completo está en [docs/features.md](docs/features.md) (en inglés).

## Instalación

1. Descarga `Limbar_x.y.z_x64-setup.exe` de la [última release](https://github.com/Adaptaweb/limbar/releases/latest).
2. Ejecútalo. Si Windows SmartScreen avisa, pulsa **Más información → Ejecutar de todas formas** (el instalador no está firmado con un certificado comercial).
3. Limbar arranca y oculta la barra de Windows. Al cerrarla o desactivarla, la barra de Windows vuelve.

Requisitos: Windows 10 u 11 de 64 bits. Usa WebView2, que el instalador descarga si falta.

**RivaTuner / MSI Afterburner:** si usas su overlay, añade `limbar.exe` como excepción (nivel de detección de aplicación en *Ninguno*) para que no se dibuje sobre la barra.

## Tus datos se quedan en tu PC

La configuración, las notas y los datos de las herramientas se guardan en tu equipo. Limbar no tiene cuentas ni telemetría: la búsqueda de actualizaciones solo descarga el archivo `latest.json` de la última release de GitHub, sin enviar nada tuyo.

## Compilar desde el código

Necesitas [Node.js](https://nodejs.org/) 20 o superior, [Rust](https://rustup.rs/) y las herramientas de compilación de Visual Studio (C++).

```powershell
npm install
npx tauri dev     # la app en modo desarrollo
npx tauri build   # el instalador, en src-tauri/target/release/bundle/nsis
```

Comprobaciones: `npm run typecheck`, `npm test`, `npm run i18n` y, en `src-tauri`, `cargo test --lib`.

### Publicar una versión

```powershell
npm run release          # siguiente versión de parche
npm run release 1.5.0    # o una versión concreta
```

El script sube la versión, hace commit y tag, compila el instalador firmado con la clave privada de `~/.tauri/limbar.key` y publica el instalador, su firma y `latest.json` como release. Sin esa clave las copias instaladas no aceptan la actualización.

## Basado en Crest

Limbar es una versión modificada de **[Crest](https://github.com/andrealo20/crest)** de Andrea Loroni, que a su vez parte de [L4-Notchbar](https://github.com/Linux5Real/L4-Windows-NotchBar) de Linux5Real. Todo el trabajo de base es suyo; Limbar añade la barra por pantalla, la pestaña de la notch, las baterías por receptor USB, los fondos en movimiento propios, su nombre, icono y actualizaciones. Si te gusta, puedes apoyar a Crest en [GitHub Sponsors](https://github.com/sponsors/andrealo20).

Los textos internos (identificadores de traducción, nombres en el código) siguen diciendo "Crest" para que los cambios de Crest se puedan seguir incorporando; la app muestra "Limbar".

### Créditos y licencias de terceros

Crest y Limbar incluyen código y recursos de otros proyectos, cada uno con su licencia en la carpeta [licenses/](licenses). La lista completa original, en inglés, está en [docs/CREDITS.md](docs/CREDITS.md).

- [BrimDeck](https://github.com/MoFeng2223/BrimDeck) (Apache-2.0): diseño de la fila cerrada, temas del panel, reglas de ventanas y apps, tamaños del panel y más.
- [ManagedShell](https://github.com/cairoshell/ManagedShell) (Apache-2.0): reglas de la barra de tareas, la bandeja del sistema y los distintivos de las apps.
- [Bloom](https://github.com/SehajveerSingh2005/bloom) y WinIsland (GPL-3.0): ocultar el indicador de volumen de Windows y el efecto cristal.
- [LiquidGlassWindows](https://github.com/pxlkeshi/LiquidGlassWindows) (MIT): el efecto Liquid Glass +.
- [Screen+](https://github.com/CoolNinja2009/ScreenPlus) (MIT): cómo se colocan y pausan los fondos en movimiento.
- [Stellaria](https://github.com/SMIDR76/stellaria-windows) (GPL-3.0), [Caelestia](https://github.com/caelestia-dots/shell) (GPL-3.0) y [material-color-utilities](https://github.com/material-foundation/material-color-utilities) (Apache-2.0): el estilo Material.
- [NotchDrop](https://github.com/Lakr233/NotchDrop) (MIT): proporciones de la notch.
- [xterm.js](https://github.com/xtermjs/xterm.js), [rust-pinyin](https://github.com/mozillazg/rust-pinyin), [jiff](https://github.com/BurntSushi/jiff), [qrcodegen](https://www.nayuki.io/page/qr-code-generator-library) y Hash without Sine de David Hoskins ([licenses/HashWithoutSine-MIT.txt](licenses/HashWithoutSine-MIT.txt)) (MIT).
- Tipografías [Inter](https://github.com/rsms/inter) y [Google Sans Flex](https://github.com/googlefonts/googlesans-flex) (OFL 1.1); iconos [Phosphor](https://github.com/phosphor-icons/react) (MIT) y [Material Symbols](https://github.com/google/material-design-icons) (Apache-2.0).
- Lecturas de kanji con [JMdict](https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project) (CC BY-SA 4.0), descargado bajo demanda.
- Datos del clima de [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).
- Los fondos de la colección no forman parte del código ni de su GPL-3.0; cada uno conserva sus términos ([src/assets/wallpapers/CREDITS.md](src/assets/wallpapers/CREDITS.md)).

Limbar no está afiliado a Microsoft, Apple ni Google.

## Licencia

[GPL-3.0](LICENSE). Puedes usar, estudiar, modificar y compartir este proyecto, también con fines comerciales, pero cualquier versión que distribuyas debe seguir siendo de código abierto bajo la misma licencia y conservar los avisos de copyright, incluidos los de Crest y L4-Notchbar.
