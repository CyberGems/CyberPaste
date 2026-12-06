# Auditoría documental de CyberPaste

**Fecha:** 2026-12-06
**Commit auditado:** `371e63a` (rama `main`, árbol limpio)
**Alcance repo:** `README.md`, `README.es.md`, `CHANGELOG.md`, `PRIVACY.md` / `PRIVACY.es.md`, `AI-DISCLOSURE.md` / `AI-DISCLOSURE.es.md`, `docs/PORTABLE.md`, `.github/release-template.md`, manifiestos `winget-*.yaml`, workflows y scripts de `.github/` cuando sustentan una afirmación documental, y las 19 parejas EN/ES de `C:/CyberGems/CyberPaste.wiki`.
**Alcance web (segunda pasada, solo lectura):** `src/data/apps/cyberpaste.json`, `public/suite.json`, entrada `cyberpaste` de `src/data/translation-status.json`, fila CyberPaste de `src/data/suite-i18n.md`, `docs/screenshots.md`, `docs/screenshots-log.md` y `public/screenshots/cyberpaste/*`.
**Naturaleza:** solo lectura. No se ha modificado código, no se ha abierto la aplicación y no se han aplicado las correcciones propuestas. En `_Website` se hizo `git fetch` al inicio y no se ha editado ni stageado absolutamente nada.

## Método y límites

Cada afirmación se contrastó con el código, los catálogos de idioma, los manifiestos, los workflows y los artefactos reales. La verificación es estática: lectura de fuentes, `grep`, `git ls-files`, `npm run i18n:check`, `node --test .github/scripts/submit-winget.checks.mjs` y `node .github/scripts/validate-release-summary.mjs`.

Se consultó la API de GitHub para el release publicado, la presencia del paquete en `microsoft/winget-pkgs` y la existencia de incidencias de revisión de traducción. No se abrieron los enlaces externos de marketing (shields, VirusTotal, cybergems.org): quedan fuera de esta pasada.

`AGENTS.md` se leyó completo y es archivo protegido. No se ha editado ni stageado. No se encontraron divergencias que documentar en él; el detalle está en «Comprobado y correcto».

Las capturas web se inspeccionaron visualmente en su tamaño publicado. No se han regenerado ni sustituido: hacerlo exigiría abrir la app, prohibido en esta auditoría.

## Resumen

| Prioridad | Nº |
|---|---|
| Alta | 3 |
| Media | 10 |
| Baja | 4 |
| **Total** | **17** |

Los hallazgos se separan en «Confirmados» y «Necesita decisión de Carlos». Los de `_Website` se agrupan al final, dentro de la misma sección, con propuesta exacta aunque no se aplique ahora.

---

## Hallazgos confirmados en el repo

### P-01 · Alta · `README.md:272`, `README.es.md:272`, `Installation-and-Setup.md:70`, `Installation-and-Setup-es.md:70`: Node 18+ no es el mínimo de la toolchain actual

**Cita exacta:**

> `**Prerequisites:** Node.js 18+, Rust 1.77+, npm`

> `| **Node.js** | 18+ (CI usa Node 20) |`

**Evidencia:** `package-lock.json` fija `prettier-plugin-tailwindcss@0.8.1` con `"node": ">=20.19"` y `sharp@0.35.5` con `"node": ">=20.9.0"`. Vite 5.4.21 admite `^18.0.0 || >=20.0.0`, pero el plugin de Prettier sube el mínimo real a 20.19. Los workflows no usan un único Node: `smoke.yml:17`, `format-check.yml:18` y `tray-tooltip-check.yml:19` usan 22; `submit-winget.yml:34` usa 24; `release.yml:66` usa 20. La frase «CI usa Node 20» de la wiki es incompleta, y Node 18 falla en `npm ci` / `npm run format:check`.

**Propuesta EN:**

```text
**Prerequisites:** Node.js 20.19+, npm, and a current stable Rust toolchain.
```

**Propuesta ES:**

```text
**Requisitos previos:** Node.js 20.19+, npm y una herramienta Rust estable actual.
```

**Propuesta wiki EN (fila de la tabla):**

```text
| **Node.js** | 20.19+ (CI usa 20 en release, 22 en smoke/format y 24 en winget) |
| **Rust** | Estable actual (CI usa `dtolnay/rust-toolchain@stable`) |
```

**Propuesta wiki ES:**

```text
| **Node.js** | 20.19+ (CI usa 20 en release, 22 en smoke/format y 24 en winget) |
| **Rust** | Estable actual (CI usa `dtolnay/rust-toolchain@stable`) |
```

**Riesgo:** un colaborador con Node 18 sigue las guías, instala dependencias y obtiene un fallo de motores antes de compilar. Además, la wiki describe mal la CI.

### P-02 · Alta · `PRIVACY.md:9-16`, `PRIVACY.es.md:9-16`, `Privacy-and-Security.md:27-34`, `Privacy-and-Security-es.md:27-34`: la lista de conexiones omite la acción Star

**Cita exacta:**

> `These are all the connections CyberPaste makes by itself.`

> `These are the only connections the app makes on its own.`

**Evidencia:** la tabla solo recoge actualizaciones y proveedores de IA. En cambio, `src-tauri/src/github_star.rs:18-23` ejecuta `star_repository`, que llama a `github_star_cli::try_star("CyberGems/CyberPaste")`; `src-tauri/src/github_star_cli.rs:5-8` lanza `gh api --hostname github.com --method PUT user/starred/CyberGems/CyberPaste` con la sesión del usuario, y si falla se abre `https://github.com/CyberGems/CyberPaste` con el opener. El botón existe en About (`AboutWindow.tsx:91`), en el menú Más (`TitleBarMenu.tsx:602`) y en la bandeja (`TrayMenuWindow.tsx:777`). Es una conexión iniciada por la app, con identidad del usuario, y no figura en la declaración que dice ser exhaustiva.

**Propuesta EN (añadir a la tabla de `PRIVACY.md`):**

```text
| When you press Star in About, More or the tray menu | `github.com` through the GitHub CLI (`gh api --method PUT user/starred/...`) | Star the repository with your own GitHub session; if the CLI is missing or not signed in, the repository page opens in your browser | Do not press Star |
| When you download an update from the in-app notice | `github.com` release assets | Download the new installer | Download it from the releases page yourself |
```

**Propuesta ES (añadir a la tabla de `PRIVACY.es.md`):**

```text
| Cuando pulsas Star en Acerca de, Más o el menú de la bandeja | `github.com` mediante la CLI de GitHub (`gh api --method PUT user/starred/...`) | Marcar el repositorio con tu propia sesión de GitHub; si la CLI no está o no tiene sesión, se abre la página del repositorio en el navegador | No pulses Star |
| Cuando descargas una actualización desde el aviso de la app | Assets del release en `github.com` | Descargar el instalador nuevo | Descárgalo tú desde la página de releases |
```

**Propuesta wiki EN (añadir a «What Leaves Your Machine»):**

```text
- **GitHub Star:** pressing Star in About, More or the tray uses your own GitHub CLI session to star the repository, or opens its page in your browser if the CLI is unavailable.
```

**Propuesta wiki ES:**

```text
- **Star en GitHub:** al pulsar Star en Acerca de, Más o la bandeja se usa tu propia sesión de GitHub CLI para marcar el repositorio; si la CLI no está disponible, se abre su página en el navegador.
```

**Riesgo:** la política de privacidad dice que la lista es completa y no lo es. El usuario descubre después una petición autenticada que no esperaba.

### P-03 · Media · `README.md:120`, `README.es.md:120`, `Home.md:23`, `Home-es.md:23`: la búsqueda de emojis ya no es bilingüe

**Cita exacta:**

> `Dedicated emoji picker with bilingual search (English/Spanish), category tabs, isolated search history, and multi-paste when pinned`

> `Colección de emojis dedicada con búsqueda bilingüe y pegado instantáneo`

**Evidencia:** `frontend/src/data/emojiKeywords.ts:1-14` documenta y contiene traducciones `de`, `fr`, `it` y `pt` para cada keyword; el español vive en `emojis.ts`, y el catálogo `es.json` dice `emoji.hintSearch: "Busca en cualquier idioma de la app"`. La búsqueda cubre los seis idiomas publicados. El commit `d20a341` («Search emojis in every shipped language») está detrás de la etiqueta actual.

**Propuesta EN:**

```text
- **Emoji Mode & Instant Paste** — Dedicated emoji picker with search in all six interface languages, category tabs, isolated search history, and multi-paste when pinned
```

**Propuesta ES:**

```text
- **Modo Emojis y pegado instantáneo**: panel de emojis dedicado con búsqueda en los seis idiomas de la interfaz, pestañas de categoría, historial de búsqueda independiente y multi-inyección al estar anclado
```

**Propuesta wiki EN:** `| **Emoji Mode** | Dedicated emoji collection with search in all six interface languages and instant paste |`
**Propuesta wiki ES:** `| **Modo Emojis** | Colección de emojis dedicada con búsqueda en los seis idiomas de la interfaz y pegado instantáneo |`

**Riesgo:** documentación y web venden una función con dos idiomas cuando la app ofrece seis.

### P-04 · Media · `Settings.md:51`, `Settings-es.md:51`: el menú contextual de campos de texto no es solo EN/ES

**Cita exacta:**

> `each with an icon and an English or Spanish label`

> `cada uno con su icono y etiqueta en inglés o español`

**Evidencia:** `frontend/src/hooks/useTextFieldContextMenu.tsx:155-224` toma las siete etiquetas de `t('contextMenu.undo')`, `redo`, `cut`, `copy`, `paste`, `selectAll` y `delete`. Esas claves existen en los seis catálogos y `npm run i18n:check` pasa. `AGENTS.md:40-47` exige que el menú esté en todos los idiomas publicados.

**Propuesta EN:**

```text
Right-click any editable field to open CyberPaste's themed context menu. It offers Undo, Redo, Cut, Copy, Paste, Select all and Delete, each with its icon and its label in every shipped language.
```

**Propuesta ES:**

```text
Haz clic derecho en cualquier campo editable para abrir el menú contextual temático de CyberPaste. Ofrece Deshacer, Rehacer, Cortar, Copiar, Pegar, Seleccionar todo y Eliminar, cada uno con su icono y su etiqueta en todos los idiomas incluidos.
```

**Riesgo:** la guía niega una parte de la localización ya implementada y desaconseja implícitamente usar el menú en alemán, francés, italiano o portugués.

### P-05 · Media · `Achievements-and-Progress.md:42`: la guía inglesa usa el rótulo español del menú

**Cita exacta:**

> `Open **Settings → Achievements & Progress** (or select **Logros** directly from the TitleBar **···** menu) to:`

**Evidencia:** `TitleBarMenu.tsx:529` resuelve `t('titleBar.moreMenu.achievements', { defaultValue: 'Logros...' })`. El valor de `en.json:171` es `Achievements...`, y el de `es.json` es `Logros...`. El `defaultValue` español solo sirve de respaldo si falta la clave, que no es el caso.

**Propuesta EN:**

```text
Open **Settings → Achievements & Progress** (or select **Achievements** directly from the TitleBar **···** menu) to:
```

**Propuesta ES:** sin cambio, porque `Logros` sí coincide con la interfaz española.

**Riesgo:** un lector inglés busca un elemento que no ve en su menú.

### P-06 · Media · `README.md:152`, `README.es.md:152`, `Languages-and-Localization.md:31-35`, `Languages-and-Localization-es.md:29-33`: falta la salvedad sobre traducciones sin revisor nativo

**Cita exacta:**

> `Wording status per language: every language covers all keys and passes the automated checks. Corrections are welcome.`

> `Estado de la redacción por idioma: todos los idiomas cubren todas las claves y pasan las comprobaciones automáticas. Las correcciones son bienvenidas.`

**Evidencia:** `AGENTS.md:35` obliga a decir en el README que alemán, francés, italiano y portugués no tienen revisor nativo y su redacción es no verificada. El commit `2cb1d97` («Drop the unreviewed notice from the READMEs») eliminó esa salvedad después de la 1.34.0. Cobertura y revisión humana son dos cosas distintas: `npm run i18n:check` confirma las claves, no la calidad de la redacción.

**Propuesta EN (añadir tras la frase actual):**

```text
German, French, Italian and Portuguese (Brazil) have no native reviewer on record, so treat their wording as unverified.
```

**Propuesta ES:**

```text
El alemán, el francés, el italiano y el portugués (Brasil) no tienen revisor nativo registrado, así que considera su redacción sin verificar.
```

Añadir la misma pareja de frases a la sección «Fallback and limitations» / «Reserva y limitaciones» de la wiki.

**Riesgo:** el README puede leerse como una garantía de revisión lingüística que no existe. `AGENTS.md` queda como única fuente de una obligación que el usuario no ve.

### P-07 · Baja · `README.es.md:34`, `README.es.md:51`: dos encabezados siguen en inglés

**Cita exacta:**

> `## 📑 Table of Contents`

> `<summary><strong>🔗 Related links (outside this README)</strong></summary>`

**Evidencia:** el resto del README español está traducido y los anclajes internos apuntan a las secciones españolas. El patrón ya se corrigió en CyberManager (P-18 y P-19 de su auditoría).

**Propuesta ES:**

```text
## 📑 Índice

<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>
```

**Riesgo:** ruptura estética y de coherencia en la primera pantalla del README español.

---

## Hallazgos que necesitan decisión de Carlos en el repo

### P-08 · Alta · `CHANGELOG.md:5-36`: no hay entrada para los cambios posteriores a la 1.34.0

**Cita exacta:** la última sección es `## [1.34.0] - 2026-11-30`; no existe ninguna sección posterior.

**Evidencia:** `git log v1.34.0..HEAD` lista decenas de commits con cambios visibles, entre ellos `7a811e4` (reconstrucción del tema claro en cian), `bbb94dd` y `5c4deb8` (tintes de acento en los cuatro modos de tema y en la bienvenida), `2671938` y `156ad42` (mejoras del aviso de fijación en bandeja), `1e9f893` (paleta legible de toasts claros), `70c3f38` (set Unicode completo de emojis), `29b3c32` (selector de seis idiomas del instalador), `6537846` (DOGE en donaciones) y `371e63a` (SPDX GPL-3.0-only en manifiestos winget). La política de `AGENTS.md:300-303` prohíbe `[Unreleased]`, así que hoy no hay dónde leerlos.

**Propuesta:** al decidir la próxima versión, abrir `## [X.Y.Z] - YYYY-MM-DD` con estas balizas, sin fijar un número inventado:

```text
- Rebuild the light theme on cyan and carry the accent tint through the four theme modes and onboarding.
- Refine the tray pin tip, start it with "do not show again" unchecked and remove the taskbar placeholder boxes.
- Give light toasts a readable palette and name the destination folder in the copy toast.
- Offer the full Unicode emoji set and search emojis in every shipped language.
- Offer the six installer languages in a selection dialog with a localized title.
- Add Dogecoin to the crypto donation table and use the GPL-3.0-only SPDX identifier in the winget manifests.
```

```text
- Reconstruye el tema claro en cian y lleva el tinte de acento a los cuatro modos de tema y a la bienvenida.
- Mejora el aviso de fijación en bandeja, que empieza sin la casilla «no mostrar de nuevo» marcada y sin recuadros de barra de tareas.
- Da una paleta legible a los toasts claros y nombra la carpeta de destino en el aviso de copia.
- Ofrece el conjunto Unicode completo de emojis y búsqueda en todos los idiomas publicados.
- Ofrece los seis idiomas del instalador en un selector con título localizado.
- Añade Dogecoin a la tabla de donaciones y usa el identificador SPDX GPL-3.0-only en los manifiestos winget.
```

**Riesgo:** el CHANGELOG describe una versión que ya no es la que construye `main`. Hay que decidir si estos cambios forman parte de la próxima versión o si deben reescribir notas de una release ya publicada.

### P-09 · Baja · `.github/release-template.md:19-31`: el resumen de highlights omite un cambio visible

**Cita exacta:** la lista de highlights incluye «Smoother Full-mode browsing» y «A tighter Compact list», pero no la selección desde espacio vacío ni el desplazamiento de borde al arrastrar.

**Evidencia:** `CHANGELOG.md:15` recoge «Clear selection from empty space or search, and keep edge scrolling active while dragging at the viewport boundary». El cuerpo publicado de la v1.34.0, obtenido por API, coincide literalmente con la plantilla actual, así que la omisión está en el release publicado, no solo en el archivo. El validador pasa (37 palabras) porque mide longitud, no cobertura.

**Propuesta (para la próxima release, o previa autorización de reescritura de notas):**

EN:

```text
- **Cleaner selection and dragging**: Clear the selection from empty space or search and keep edge scrolling active while dragging at the viewport boundary.
```

ES:

```text
- **Selección y arrastre más claros**: Quita la selección al pulsar en espacio vacío o en la búsqueda y mantiene el desplazamiento de borde al arrastrar junto al límite de la vista.
```

**Riesgo:** publicar notas incompletas. Reescribir el cuerpo de una release ya publicada altera también `latest.json`, porque `release.yml:273-280` copia ese cuerpo al manifiesto del actualizador.

### P-10 · Baja · `README.md:272`, `README.es.md:272`, `Installation-and-Setup.md:71`, `Installation-and-Setup-es.md:71`: «Rust 1.77+» no se puede verificar desde el repositorio

**Cita exacta:** `Rust 1.77+`

**Evidencia:** `src-tauri/Cargo.toml` no declara `rust-version`, `Cargo.lock` no registra MSRV de dependencias y `cargo metadata --locked --offline` no devolvió datos en esta máquina. Los workflows usan `dtolnay/rust-toolchain@stable`. No hay fuente local que sostenga el número 1.77; citarlo es memoria, no evidencia.

**Propuesta EN:**

```text
**Prerequisites:** Node.js 20.19+, npm, and a current stable Rust toolchain (CI uses `dtolnay/rust-toolchain@stable`).
```

**Propuesta ES:**

```text
**Requisitos previos:** Node.js 20.19+, npm y una herramienta Rust estable actual (CI usa `dtolnay/rust-toolchain@stable`).
```

**Riesgo:** una cifra precisa sin respaldo puede quedarse obsoleta sin que nadie la actualice. La redacción propuesta migra la afirmación a la fuente real.

---

## Ficha en _Website

### Confirmados

#### P-11 · Media · `src/data/suite-i18n.md:13`: recuento de claves desactualizado

**Cita exacta:**

> `1105 leaves in \`frontend/src/i18n/locales/*.json\` (908 reached by a literal \`t()\` scan), no dead key left.`

**Evidencia:** `flatten()` de `scripts/check-i18n.cjs:67-76` produce 1113 hojas en `en.json` hoy. Un escaneo con la misma expresión `STATIC_KEY_RE` de la línea 35 sobre `frontend/src/**/*.{ts,tsx}` encuentra 896 claves `t()` literales. `npm run i18n:check` imprime `covers all 910 referenced keys` para los seis idiomas, porque añade las claves de `settingsSearchIndex.ts` y del mapa de pestañas. `scripts/unused-keys.json` sigue sin existir, así que «no dead key left» sí se mantiene.

**Propuesta (sustituir solo el fragmento numérico):**

```text
1113 leaves in `frontend/src/i18n/locales/en.json` (896 reached by a literal `t()` scan; the guard checks 910 referenced keys once the Settings search index and tab labels are included), no dead key left.
```

**Riesgo:** la fila se usa como referencia para migraciones de otras apps y hoy describe un estado anterior.

#### P-12 · Media · `docs/screenshots.md:38,53,94`: tres afirmaciones contradicen el estado actual del propio documento

**Cita exacta:**

> `| CyberFeeds | ... | **Publicada — sin captura**; piloto pendiente |`

> `«Publicada» se refiere a la ficha de la app en el sitio, no a que exista una captura: hoy ninguna ficha muestra una imagen real.`

> `Preparar un texto alternativo y un pie de imagen breves en EN/ES, describiendo la acción visible. Hoy no existen campos para eso en el sitio.`

**Evidencia:** las líneas 27-31 del mismo archivo y `docs/screenshots-log.md` documentan 88 WebP publicados, incluidos los cuatro pares de CyberPaste. `cyberpaste.json:195-206` contiene `screenshotAlt` y `screenshotCaption` en EN/ES, y el propio `screenshots.md:126` dice que esos campos se añadieron el 2026-11-16.

**Propuesta exacta:**

```text
| CyberFeeds | Carpetas y fuentes a la izquierda, lista con artículos y lector abierto con contenido legible. | No es necesario para la primera tanda. | **Publicada — capturas publicadas** |
```

```text
«Publicada» se refiere a la ficha de la app en el sitio. Las diez fichas publicadas muestran capturas reales EN/ES desde el 2026-11-27.
```

```text
Los campos `screenshotAlt` y `screenshotCaption` existen desde el 2026-11-16 y están rellenos en la ficha de CyberPaste.
```

**Riesgo:** quien planifique la siguiente entrega puede repetir trabajo ya hecho o creer que aún hay que añadir campos al sitio.

#### P-13 · Baja · `src/data/apps/cyberpaste.json:172`: misma afirmación de búsqueda bilingüe

**Cita exacta:**

> `Dedicated Emoji Mode with bilingual search (English/Spanish), category tabs, isolated history and pinned multi-injection`

**Evidencia:** la misma de P-03. La web repite el texto del README y de la wiki.

**Propuesta EN:**

```text
Dedicated Emoji Mode with search in all six interface languages, category tabs, isolated history and pinned multi-injection
```

**Propuesta ES:**

```text
Modo Emojis dedicado con búsqueda en los seis idiomas de la interfaz, pestañas por categoría, historial aislado y multi-inyección al anclar
```

**Riesgo:** la ficha pública describe una versión anterior de la función.

### Necesita decisión de Carlos

#### P-14 · Media · `src/data/apps/cyberpaste.json:24-25,92-93,173,182`: «zero telemetry» y «no account» necesitan precisión

**Cita exacta:**

> `100% local SQLite, zero telemetry, no account.`

> `Local SQLite, zero telemetry, ignored apps, background auto-delete expiration policy and JSON backup with progress`

> `... round it out, with no account and no telemetry.`

**Evidencia:** no hay SDK de analítica ni endpoint de telemetría en `package.json`, `Cargo.toml` ni el código: «zero telemetry» es literalmente correcto. La app tampoco exige registro, así que «no account» es correcto si se lee como «no se necesita cuenta». Pero la acción Star (`src-tauri/src/github_star.rs:18-23`) usa la sesión de GitHub del usuario mediante `gh`, y la descripción pública no lo menciona. La decisión es de redacción comercial: mantener el eslogan o añadir la matización.

**Propuesta EN (highlight, línea 92):**

```text
"en": "100% local SQLite, no analytics or telemetry, no account required. The optional Star action uses your own GitHub CLI session.",
"es": "SQLite 100 % local, sin analíticas ni telemetría, sin necesidad de cuenta. La acción opcional de estrella usa tu propia sesión de GitHub CLI."
```

**Propuesta EN/ES (feature, línea 173):**

```text
{ "en": "Local SQLite, no analytics or telemetry, ignored apps, background auto-delete expiration policy and JSON backup with progress", "es": "SQLite local, sin analíticas ni telemetría, apps ignoradas, política de expiración automática de historial y copia JSON con progreso" }
```

**Propuesta EN/ES (cierre de `description`, líneas 24-25):**

```text
... round it out, with no account required and no analytics or telemetry. Pressing Star in About uses your own GitHub CLI session.
```

```text
... completan el conjunto, sin necesidad de cuenta ni analíticas ni telemetría. Al pulsar Star en Acerca de se usa tu propia sesión de GitHub CLI.
```

**Riesgo:** sin la matización, un lector puede entender que la app nunca toca una identidad, cuando el botón Star lo hace de forma explícita. Cambiar el eslogan afecta a todas las fichas de la suite si se decide homogeneizar.

#### P-15 · Media · `src/data/apps/cyberpaste.json:10`: `GPLv3` frente al SPDX `GPL-3.0-only`

**Cita exacta:** `"license": "GPLv3",`

**Evidencia:** `package.json:5` y `src-tauri/Cargo.toml:7` declaran `GPL-3.0-only`; `winget-locale.yaml:8` usa el mismo identificador desde el commit `371e63a`. El `LICENSE` es el texto canónico GPL-3.0 sin preámbulo de app. En la web, las 14 fichas usan `GPLv3`, y `AppPage.astro:133` lo muestra como chip con enlace a la GNU GPL 3.0.

**Propuesta exacta para esta ficha:**

```json
  "license": "GPL-3.0-only",
```

**Riesgo:** `GPLv3` es un nombre informal y no un identificador SPDX. Cambiar solo CyberPaste rompe la uniformidad visual de las 14 fichas; decide si se aplica solo aquí o en toda la suite.

#### P-16 · Media · `src/data/translation-status.json:4-10`: `nativeReview: "unspecified"` no refleja la salvedad conocida

**Cita exacta:**

```json
    {
      "name": "CyberPaste",
      "slug": "cyberpaste",
      "languages": 6,
      "published": true,
      "nativeReview": "unspecified",
      "visualReview": "unspecified",
      "reviewIssues": []
    }
```

**Evidencia:** `AGENTS.md:35` y los propios READMEs (P-06) establecen que alemán, francés, italiano y portugués no tienen revisor nativo. CyberLauncher, CyberManager y CyberWall figuran con `nativeReview: "pending"` y cuatro `reviewIssues` cada uno. La búsqueda de incidencias de traducción en `CyberGems/CyberPaste` devuelve `total_count: 0`, así que no hay URLs reales que citar.

**Propuesta exacta del campo que se puede corregir sin inventar datos:**

```json
      "nativeReview": "pending",
```

`reviewIssues` debe seguir vacío hasta que existan incidencias reales; `Translations.astro:89-101` solo pinta chips cuando hay URLs, así que la celda quedaría sin enlaces. La otra opción es conservar `unspecified` y cambiar la semántica de la columna en la web, algo que sale del alcance de esta ficha.

**Riesgo:** la tabla pública dice «sin especificar» donde el repositorio sí tiene una respuesta documentada. Hay que decidir si se crean cuatro incidencias de revisión o si se redefine el estado.

#### P-17 · Media · `public/screenshots/cyberpaste/tray-menu-en.webp`, `tray-menu-es.webp`: la propia imagen fija `v1.33.0`

**Cita exacta:** texto visible en la cabecera del menú: `CyberPaste v1.33.0` / `CyberPaste v1.33.0`.

**Evidencia:** inspección visual de ambos WebP. `TrayMenuWindow.tsx:574` muestra `v{state?.version ?? '…'}`, es decir, la versión instalada real en el momento de la captura. `docs/screenshots.md:72` pide no incluir cadenas de versión en el contenido visible, y `AGENTS.md:67-73` prohíbe fijar versiones corrientes en documentación. Los registros de `screenshots-log.md:75-76` documentan 1.33.0 como dato histórico de producción, lo cual es correcto: el problema es la imagen publicada, no la fecha del log.

**Propuesta:** regenerar el par EN/ES con la versión que esté vigente al capturar, manteniendo `alt` y `caption` actuales. Si se prefiere conservar las imágenes históricas, añadir una nota en `screenshots-log.md` que diga que la cadena de versión visible es parte de la interfaz capturada y no una versión recomendada.

**Riesgo:** la ficha pública muestra una versión antigua en una imagen que parece actual. No se puede corregir en esta pasada porque exige abrir la app.

---

## Comprobado y correcto

- **WinGet:** `CyberGems.CyberPaste` no está publicado. La API de `microsoft/winget-pkgs` devuelve 404 para `manifests/c/CyberGems/CyberPaste`, y la búsqueda de PRs con ese identificador devuelve `total_count: 0`. Los manifiestos se generan por release (`release.yml:282-299`) y `submit-winget.yml:60-65` queda inactivo sin `WINGET_PAT`, coherente con `AGENTS.md:336-340` (CyberSnap aún no ha mergeado su paquete, también 404). La nota de `README.md:164`, `Installation-and-Setup*.md:24-32` y `Home*.md:41` es correcta.
- **Assets y verificación:** la API del release `v1.34.0` lista exactamente `CyberPaste_1.34.0_x64-setup.exe`, `CyberPaste_1.34.0_x64-portable.zip`, ambos `.sig`, `latest.json`, `SHA256SUMS.txt` y los tres manifiestos winget. `release.yml:164-190`, `:192-280` y `:300-331` explican cada uno, y el cuerpo publicado coincide con `.github/release-template.md` tras sustituir marcadores. El validador de resumen pasa con 37 palabras.
- **Portable:** `get_data_dir()` en `src-tauri/src/lib.rs:2057-2075` usa `data` junto al ejecutable con `feature = "portable"` y `dirs::data_dir().join("CyberPaste")` en la build instalada. `docs/PORTABLE.md`, ambos README y el release template describen lo mismo. No hay regreso a `%APPDATA%\CyberPaste` compartido.
- **LICENSE:** 35.149 bytes, 674 líneas y sha256 `3972dc9744f6499f...`, idéntico al canónico de la suite. El badge de ambos README usa `GPL--3.0`, coherente con el archivo.
- **Localización:** `npm run i18n:check` pasa para `en`, `es`, `de`, `fr`, `it` y `pt` con 910 claves referenciadas; no hay claves huérfanas. El registro de seis idiomas (`frontend/src/i18n/languages.json`) es leído por TS, Node y Rust. La retirada de japonés y chino en 1.34.0 coincide con `CHANGELOG.md:11,26`.
- **Conexiones:** no hay SDK de analítica, endpoint de telemetría ni servicio de cuentas en manifiestos ni código. La única petición automática es el feed de actualizaciones; las notas se piden a `api.github.com` desde `UpdateNotice.tsx:59-60`, y las acciones de IA van al proveedor configurado. Falta documentar Star (P-02), no hay telemetría encubierta.
- **Rutas de Settings:** las rutas citadas en README y wiki existen como pestañas reales en `SettingsPanel.tsx` (`general`, `clipboard`, `notifications`, `compact`, `full`, `security`, `folders`, `ai`, `maintenance` más Achievements). `General → Shortcuts` y `General → Other` son secciones reales, y `onboarding.reopen` es «Open welcome» / «Ver bienvenida».
- **Atajos:** `Ctrl+Shift+V`, `Ctrl+M`, `F1`, `Alt+M`, `Alt+F4`, `Win+Up/Down`, `I`, `Alt+P`, `Ctrl+P`, `Alt+E`, `Ctrl+E`, `Ctrl+R`, `Ctrl+L`, `Alt+L`, `Ctrl+K`, `Ctrl+H`, `Ctrl+F`, `Ctrl+A`, `Ctrl+Z`, `Delete`, `Shift+F10`, `Ctrl+Wheel`, `Ctrl+↑/↓` y `Ctrl+1…9` están implementados en `frontend/src/hooks/useKeyboard.ts` y constantes asociadas. `Ctrl+,` aparece solo como constante sin manejador, así que no falta en la documentación.
- **Instalador:** `tauri.conf.json:65-81` declara `installMode: "both"` (por usuario o por equipo) y selector de idioma con los seis idiomas de la suite. La wiki de instalación lo describe bien. `webviewInstallMode` es `downloadBootstrapper`, también coherente.
- **Winget técnico:** `node --test .github/scripts/submit-winget.checks.mjs` pasa las 23 pruebas. Los tres manifiestos declaran `PackageIdentifier: CyberGems.CyberPaste`, `Scope: user` e `InstallerType: nullsoft`, coherentes con el NSIS por usuario y con el nombre de asset publicado.
- **AI-DISCLOSURE:** ambas versiones describen con exactitud que no hay firmas de IA en commits (lo vigila `ai-signature-check.yml`) y que la app no llama a modelos salvo acción explícita del usuario.
- **Web, datos generales:** `stack: "Tauri · React · Rust"` y las seis versiones del `tagline` en `cyberpaste.json` y `public/suite.json` coinciden con `package.json`, `Cargo.toml` y los catálogos. No hay fecha ni versión fijada en esos campos.
- **Web, capturas:** los ocho WebP de `public/screenshots/cyberpaste/` existen y son los cuatro pares citados en `cyberpaste.json`. Las inspeccionadas (`main-en`, `clip-detail-en`, `tray-menu-en` y `tray-menu-es`) muestran lo que describen sus `alt` y `caption`: modo Full con panel de detalles, visor con cajón OCR y menú de bandeja con pausa temporizada. Los textos EN/ES están bien alineados con la UI visible. La salvedad es la versión impresa en el menú (P-17).
- **AGENTS.md:** sin hallazgos. Sus reglas sobre seis idiomas, menús contextuales, portable, versiones, winget y actualizador se corresponden con el código y la documentación revisada, salvo la salvedad de revisión nativa que el README dejó de repetir (P-06), que es un problema del README, no del archivo protegido.

## Recuento por categoría

| Categoría | Nº | IDs |
|---|---|---|
| README (EN y ES) | 5 | P-01, P-03, P-06, P-07, P-10 |
| Wiki EN/ES | 6 | P-01, P-02, P-03, P-04, P-05, P-06 |
| Privacidad (repo) | 1 | P-02 |
| CHANGELOG y notas de release | 2 | P-08, P-09 |
| Ficha `_Website` | 7 | P-11, P-12, P-13, P-14, P-15, P-16, P-17 |

Hay solapamiento deliberado entre categorías: un mismo hallazgo puede afectar a README, wiki y web a la vez y por eso se cuenta en cada superficie que corrige.

## Lo que necesito de ti

1. Autorización para aplicar los hallazgos **confirmados** (P-01 a P-07, P-11 a P-13) en el repo y en la wiki, y por separado autorización expresa para tocar cualquier archivo de `_Website` (hoy no se ha tocado ninguno).
2. Decisiones pendientes:
   - P-08: qué número de versión abrir en el CHANGELOG, o si los cambios posteriores a la 1.34.0 se incorporan a notas ya publicadas.
   - P-09: si se reescribe el cuerpo publicado de la v1.34.0 y el `latest.json` resultante, o se deja para la próxima release.
   - P-10: confirmar que se sustituye «Rust 1.77+» por «Rust estable actual».
   - P-14: mantener el eslogan actual o adoptar la redacción con «no account required» y mención de Star.
   - P-15: cambiar solo la licencia de CyberPaste a `GPL-3.0-only` o homogeneizar las 14 fichas.
   - P-16: crear cuatro incidencias de revisión de traducción o redefinir el significado de `nativeReview`.
   - P-17: regenerar el par de capturas del menú de bandeja o conservarlas como documento histórico con nota explicativa.

No se ha aplicado ninguna corrección, incluida la de `AGENTS.md`, que sigue protegido y sin cambios.

## Propuestas

1. Aplicar primero P-01, P-02 y P-06 en un solo commit del repo con sus espejos EN/ES y wiki, y ejecutar `npm run i18n:check` y el guard de README sincronizado antes de pushear. Riesgo: bajo, son cambios de texto sin tocar código.
2. Preparar un lote separado para `_Website` solo después de decidir P-14 a P-17, porque P-15 y P-16 afectan a convenciones de toda la suite y P-17 exige una nueva sesión de capturas.
