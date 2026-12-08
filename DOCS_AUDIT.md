# Auditoría documental de CyberPaste

**Primera pasada:** 2026-12-06, commit `371e63a`, solo lectura, 17 hallazgos (3 Alta, 10 Media, 4 Baja). Aplicada en `621f591` («Align documentation with current toolchain and app behavior»).
**Segunda pasada:** 2026-12-07, commit `1fb6401`, 7 hallazgos abiertos (4 Alta, 2 Media, 1 Baja) más 1 retirado por falso positivo. Correcciones aplicadas en esta misma pasada.

**Alcance repo:** `README.md`, `README.es.md`, `CHANGELOG.md`, `PRIVACY.md` / `PRIVACY.es.md`, `AI-DISCLOSURE.md` / `AI-DISCLOSURE.es.md`, `docs/PORTABLE.md`, `.github/release-template.md`, `winget-*.yaml`, workflows y scripts de `.github/` cuando sustentan una afirmación documental, y las 14 imágenes de `docs/screenshots/`.
**Alcance wiki:** las 17 parejas EN/ES de `C:/CyberGems/CyberPaste.wiki` (`master`, `e548ca7`).
**Alcance web (solo lectura):** `_Website/src/data/apps/cyberpaste.json`, `public/suite.json`, `public/featured/cyberpaste-*.webp`, `src/data/translation-status.json`, `src/data/suite-i18n.md`, `docs/screenshots.md`, `docs/screenshots-log.md` y `public/screenshots/cyberpaste/*`.

## Cómo leer este documento

La primera pasada cubrió todo el texto de los documentos, la wiki y la ficha del sitio. Sus 17 hallazgos se aplicaron en `621f591` y aquí se verifican uno a uno en la sección **Fase B**.

La segunda pasada se centró en lo que la primera no tocó: las 14 capturas de `docs/screenshots/` a resolución nativa, la imagen destacada que el README incorporó el 2026-12-07, y una revisión nueva de las rutas de datos, donde apareció el hallazgo de mayor gravedad de esta pasada.

**Qué se comprobó de forma estática:** todas las afirmaciones de texto, cruzadas contra el código, los catálogos de idioma y los manifiestos. Cada imagen se abrió a resolución nativa, se compararon las parejas EN/ES píxel a píxel, y se contrastó cada cadena visible con el código que la dibuja o con la ausencia de ese código.

**Qué exigió ejecutar algo:** `npm run i18n:check` (seis idiomas), conteo de hojas de `en.json`, diff de imágenes con Pillow, `git log`/`git show` para reconstruir qué código existía en el commit de cada captura.

**Qué no se pudo verificar:** no se abrió la app en ningún momento. Ningún defecto de captura se ha confirmado en vivo: se confirma por inspección de la imagen contra el código fuente. Tampoco se abrieron los enlaces externos del README (shields, VirusTotal, cybergems.org).

## Resumen

| Pasada | Prioridad | Nº | Estado |
|---|---|---|---|
| 1 (2026-12-06) | Alta | 3 | Corregidos en `621f591`; verificados en Fase B |
| 1 | Media | 10 | 9 corregidos, 1 sin decisión (P-14) |
| 1 | Baja | 4 | 3 corregidos, 1 pendiente de regenerar captura (P-17) |
| 2 (2026-12-07) | Alta | 4 | A-01 corregido; A-02, A-03 y A-04 pendientes de captura o decisión |
| 2 | Media | 2 | A-05 y A-07 pendientes de captura |
| 2 | Baja | 1 | A-08 sin corrección posible |
| 2 | Retirado | 1 | A-06, falso positivo |
| **Abiertos hoy** | | **8** | |

**Ninguna captura se regeneró en esta fase.** Regenerarlas exige abrir la app y es una tarea aparte; aquí solo se dictaminan.

---

## Verificado sin cambios

Para no volver a auditarlo:

- **CHANGELOG:** 48 secciones, paridad EN/ES exacta (0 desajustes con el conteo `^- ` por sección). La sección `[X.Y.Z] - YYYY-MM-DD` de `621f591` sigue ahí, sin cifra inventada.
- **`.github/release-template.md`:** conserva los marcadores `{{VERSION}}`, `{{VERSION_NUM}}`, `{{TAG}}`, `{{INSTALLER_HASH}}` y `{{PORTABLE_HASH}}`, y `release.yml:181-184,264-267,292` los sustituye todos. La lista de highlights tiene 12 entradas EN y 12 ES.
- **`winget-*.yaml`:** `PackageIdentifier: CyberGems.CyberPaste`, `License: GPL-3.0-only`, `InstallerType: nullsoft`, `Scope: user`, URL `.../releases/download/{{TAG}}/CyberPaste_{{VERSION}}_x64-setup.exe`. Coincide con `package.json`, `Cargo.toml` y el nombre de asset publicado.
- **`AI-DISCLOSURE.md` / `.es.md`:** describen con exactitud que no hay firmas de IA en commits y que la app no llama a modelos sin acción del usuario.
- **`docs/PORTABLE.md`:** describe `data` junto al ejecutable; `get_data_dir()` lo implementa con `feature = "portable"` y el test `profile_directory_matches_the_build` lo fija. `README.md:168` y su pareja describen lo mismo.
- **README, árbol de arquitectura:** los 10 archivos Rust y los 5 directorios del frontend citados existen.
- **README, requisitos:** «Node.js 20.19+, npm, and a current stable Rust toolchain» coincide con `package-lock.json` (`prettier-plugin-tailwindcss@0.8.1` exige `>=20.19`) y con los workflows.
- **README, WinGet:** la nota de «no publicado todavía» es correcta; la API de `microsoft/winget-pkgs` sigue devolviendo 404 para `CyberGems/CyberPaste`.
- **README, atajos:** las tablas de `README.md:301-364` coinciden con `TITLEBAR_HOTKEYS` (`useKeyboard.ts:4-21`) y con los manejadores de `useKeyboard.ts`.
- **LICENSE:** 35.149 bytes, idéntico al canónico de la suite. El badge de ambos README usa `GPL--3.0`, coherente con el archivo.
- **`npm run i18n:check`:** pasa para `en`, `es`, `de`, `fr`, `it` y `pt` con 910 claves referenciadas, sin huérfanas.
- **Wikis, estructura:** las 17 parejas EN/ES tienen el mismo número de encabezados y de filas de tabla. Ninguna línea de prosa supera los 450 caracteres.
- **Wikis, aviso de revisión:** `Languages-and-Localization.md:34` y su pareja mantienen la salvedad de los cuatro idiomas sin revisor nativo.
- **Instalador:** `tauri.conf.json` declara `installMode: "both"`, `displayLanguageSelector: true` y los seis idiomas de la suite. `webviewInstallMode` es `downloadBootstrapper`.

---

## Pasada 2 — Hallazgos nuevos

### A-01 · Alta · `PRIVACY.md:5`, `PRIVACY.es.md:5`, `Installation-and-Setup.md:144,147,164,170`, `Installation-and-Setup-es.md:144,147,164,170`, `Privacy-and-Security.md:97`, `Privacy-and-Security-es.md:97`: la ruta de `settings.json` es falsa

**Cita actual (antes de la corrección):**

> `Clipboard history and images live under `%APPDATA%\CyberPaste\`; settings live at `%APPDATA%\me.cybergems.cyberpaste\settings.json`.`

> `| **Settings** | `%APPDATA%\me.cybergems.cyberpaste\settings.json` |`

**Evidencia:** `src-tauri/src/settings_manager.rs:19` guarda el archivo en `crate::get_data_dir().join("settings.json")`, y `get_data_dir()` en `src-tauri/src/lib.rs:2058-2075` devuelve `dirs::data_dir().join("CyberPaste")` en la build instalada, es decir `%APPDATA%\CyberPaste\settings.json`. El identificador `me.cybergems.cyberpaste` solo gobierna el directorio de registros de Tauri, no el perfil.

`git show e8de3fa -- src-tauri/src/settings_manager.rs` demuestra el cambio: antes era `app.path().app_data_dir().unwrap().join("settings.json")` y ese commit lo movió a `get_data_dir()`. La documentación se quedó atrás. La frase se introdujo en `786bc1a`, anterior a `e8de3fa`, y nunca se revisó.

**Corregido en esta pasada:** `PRIVACY.md`, `PRIVACY.es.md`, `Installation-and-Setup.md`, `Installation-and-Setup-es.md`, `Privacy-and-Security.md` y `Privacy-and-Security-es.md` ahora dicen `%APPDATA%\CyberPaste\settings.json` y explican que los registros son la única excepción que usa el identificador. Se actualizaron también las secciones «What Is Kept» y la advertencia de borrado completo, que enumeraban una carpeta que ya no existe.

**Por qué es Alta:** la política de privacidad le dice al usuario dónde están sus claves de IA. La ruta indicada no existe, así que alguien que borre «sus datos» siguiendo el documento deja el archivo real en disco.

### A-02 · Alta · `docs/screenshots/main-en.png`, `main-es.png`, `compact-en.png` y `compact-es.png`: contenido que la app no produce

**Cita actual:** el `alt` y el pie describen «searchable clipboard grid, folders, filter chips, image previews and the integrated Details panel».

**Evidencia comprobada** (lectura de las mitades izquierda y derecha a resolución nativa, sin reescalar):

| Elemento visible | ¿Existe en el código? |
|---|---|
| Cabeceras de tarjeta «Figma», «chrome», «Obsidian», «Code», «CYBERPOST» | **Parcialmente.** `Figma.exe`, `chrome.exe` y `Code.exe` sí son `source_app` del catálogo sembrado (`sampleClips.json`). `Obsidian.exe` solo aparece en el catálogo histórico `legacy`, y ningún clip sembrado lo usa. **«CYBERPOST» no existe en el catálogo.** |
| Textos «Design systems that scale, ship them…», «Ship small, ship often.», «Design docs → engineering…», «Q4 roadmap: AI features…», «Docker compose with healthchecks…», «Stripe test card number: 4242 4242…», «Vim shortcuts every developer needs.», «Last clip here — testing pinning…», «Card base colors with cyber tints.», «TAURI BUILD — design tokens exported.», «Paste anything with confidence.», «Design Review / TAURI BUILD» | **No.** `grep -rn` sobre todo el repo y `git log --all -S` sobre todo el historial no encuentran ninguna. El catálogo sembrado contiene «Welcome to CyberPaste», «Fragments, collected», «// A clip ready to reuse», `https://github.com/CyberGems/CyberPaste` e «Ideas for your next project». |
| Carpetas «Work», «Personal», «Placement» y la pestaña de una de ellas resaltada | **No.** No hay siembra de carpetas; las crea el usuario (`commands.rs:2866`). |
| Tarjetas que imitan un panel de ajustes: «Data», «Cards per row / 4», «Preview ON» | **No.** `SETTINGS_TABS` (`SettingsPanel.tsx:79-90`) tiene diez pestañas y ninguna es «Data»; no existen las claves `Cards per row` ni `Preview ON` en `en.json`. |
| **TOAST EN LA CAPTURA ESPAÑOLA: «Image Copied · from Figma.exe»** | **No, y es el defecto más claro.** `es.json` tiene `toasts.titles.image_copied: "Imagen copiada"` y `toasts.fromApp: "de"`. En una build con locale `es` el toast diría «Imagen copiada · de Figma.exe». La captura ES muestra el toast en inglés. |
| Chip «All 35» (EN) / «Todas 35» (ES) frente a la pestaña «Clipboard (14)» / «Portapapeles (14)» y al pie del Compacto «5 clips» | **Tres totales distintos para el mismo historial.** `typeFilterCounts` (`App.tsx:2008-2020`) calcula `all` como suma de los cinco tipos visibles: 6+3+6+3+1 = 19, no 35. La pestaña usa `totalClipCount` y el pie del Compacto usa `filteredClips.length`; los tres deberían medir el mismo conjunto. Los números de la captura no cuadran entre sí ni con la suma de sus propios chips. |
| Antigüedad «• 2 minutes ago», «• 8 minutes ago» | **No.** `ClipCard.tsx:598` usa `date-fns` `formatDistanceToNow` con el locale activo. En español sería «hace 2 minutos», no «2 minutes ago». |

**Comprobado y correcto:** los títulos «Welcome to CyberPaste», «Fragments, collected», «Ideas for your next project», «#6», «#9», «IMAGE · 768×512 · 135KB» (coincide con `sampleClips.json`: 138144 bytes → `Math.round(138144/1024)` = 135) y las filas del panel cuando la interfaz es inglesa.

**Por qué es Alta:** la captura que abre el README muestra clips, carpetas, un panel de ajustes y un toast que la app no produce. El toast en inglés dentro de la imagen española es además el defecto exacto que el `AGENTS.md` señala como el más habitual: contenido que no sigue el idioma de la captura.

### A-03 · Alta · `docs/screenshots/onboarding-appearance-en.png` y `-es.png`: la pantalla de tema contiene una fila de tintes que su propio commit no podía dibujar

**Evidencia:** la captura se añadió en `5de7b8a` («Document first-run onboarding in English and Spanish», 2026-11-29) y el blob sigue siendo el mismo (`d1843c29` en el índice y en el árbol de trabajo).

En ese commit, el paso 2 de `OnboardingWindow.tsx` renderiza solo dos bloques: `.onboarding-themes` y `.onboarding-view-choices`. No existe ninguna fila de tintes: `TINTS` y `frontend/src/lib/tints.ts` llegaron en `bbb94dd` («Ship accent tints on top of the four theme modes», 2026-12-04), cinco días después, y `5c4deb8` los conectó al asistente al día siguiente. `git show 5de7b8a:frontend/src/windows/OnboardingWindow.tsx | grep -c "TINTS\|tint"` y `git ls-tree -r --name-only 5de7b8a | grep -c "tints.ts"` devuelven 0.

La imagen, en cambio, muestra entre las tarjetas de tema y las de vista una fila de **seis puntos de color** separada por encima y por debajo por líneas discontinuas. Ese bloque es el `TINTS` del código actual, no el del commit que produjo la captura.

**Lo que NO es un defecto (verificado y retirado):** el punto cian sólido con su línea conectora vertical en la esquina superior derecha es el indicador `onboarding-progress` (`OnboardingWindow.tsx:250-262` y `.onboarding-progress` en el CSS), presente ya en ese commit. Un primer análisis de píxeles lo confundió con un corchete dibujado a mano; a resolución nativa es el paso activo del asistente.

**Por qué es Alta:** la captura muestra un control que la build de su fecha no tenía. Un lector de la wiki (`How-Do-You-Use.md:25`) ve una fila de tintes que la versión publicada anterior a la 1.34.0 no ofrece.

### A-04 · Alta · `README.md:31-37`, `README.es.md:31-37` y `_Website/public/featured/cyberpaste-en.webp` / `-es.webp`: la imagen destacada muestra una app que no es CyberPaste

**Cita actual:** `README.md` y `README.es.md` incluyen, desde el commit `1fb6401` («Add featured desktop preview image to READMEs», 2026-12-07 02:44), una imagen `https://cybergems.org/featured/cyberpaste-en.webp` con `alt="CyberPaste featured desktop preview"`.

**Evidencia:** la imagen tiene 1600x960 y muestra:

- Un icono morado con una hoja (el logo de CyberNotes), no el logo de CyberPaste.
- Controles de ventana de macOS (tres círculos rojo/amarillo/verde). CyberPaste declara `decorations: false` y no dibuja semáforos.
- Una barra lateral con «Quick Access», «Notebooks», «Collections», «Trash» y contadores «12», «5», «28», «3»: la app no tiene ninguna de esas secciones (`grep -rn "Notebooks\|Collections"` sobre `frontend/src` no devuelve nada).
- Ajustes «Theme / System», «Font Size / 14pt», «Auto-save / On», «Sync / Off», «Show line numbers / On»: no existen esas claves en `en.json`.
- Botones «Pause Capture» y «Restore to 100%», y un indicador «Pinned 4/6».
- En la versión ES: «Acceso rápido», «Cuadernos», «Colecciones», «Papelera», «Apariencia», «Avanzado», y la misma ventana duplicada con «Tema»/«Borde de Posterior».

Ninguna de esas cadenas existe en el repo ni en su historial. La composición es una reconstrucción de otra app.

**Por qué es Alta:** es la imagen que hoy abre los dos README. No es una captura de CyberPaste, y el `AGENTS.md` prohíbe reconstruir una pantalla a partir de piezas.

**Nota:** el par publicado vive en `_Website`, que esta tarea no puede editar. El defecto entra en el alcance porque el `README` de este repo ya lo referencia; la corrección aplicable aquí es revertir la referencia o sustituirla por una captura real, y ambas exigen decisión de Carlos.

### A-05 · Media · `docs/screenshots/tray-menu-en.png` y `-es.png`: la versión impresa sigue fijada

**Evidencia:** la cabecera muestra `CyberPaste v1.33.0` en ambas, y la versión actual es `1.34.0` (`package.json:3`, `Cargo.toml:3`). `TrayMenuWindow.tsx:574` dibuja `v{state?.version ?? '…'}`, así que la cadena es la versión instalada real en el momento de la captura. Es el hallazgo P-17 de la primera pasada, que ya lo marcó como pendiente de regenerar; sigue vigente.

**Comprobado y correcto en este par:** el idioma del contenido sí coincide con el de la ventana. La captura EN tiene «Show», «Pause Monitoring», «Pause Notifications», «Settings...», «Help», «More from CyberGems», «Exit», y el flyout de ayuda está íntegro en inglés; la captura ES está traducida de forma coherente.

**Por qué es Media:** la cadena de versión visible es información desactualizada en una imagen que parece actual. No es un dato inventado ni una función falsa.

### A-06 · Retirado · `docs/screenshots/clip-detail-en.png` y `-es.png`: falso positivo de esta auditoría

Este hallazgo se abrió por una lectura errónea de recortes ampliados con realce de brillo y contraste. Al volver a la imagen original a resolución nativa, la franja inferior del visor contiene solo los elementos que el código dibuja: a la izquierda el origen, la fecha relativa, las dimensiones y el tamaño; a la derecha el contador `n/total`. No hay línea de crédito, ni botón «ENCRYPT», ni texto añadido.

Se documenta como retirado para que una auditoría futura no lo reabra. Las capturas del visor **no necesitan regenerarse por este motivo**.

### A-07 · Media · `docs/screenshots/main-es.png`: el panel de detalles no está traducido

**Evidencia:** en `main-es.png` el panel derecho se titula **«Clip Details»** y sus filas dicen **«Type / Text», «Source App / CyberPaste.exe», «Created / 11/27/2026, 1:34:21 PM», «Folder / Main clipboard», «Size / 192 B», «Pinned / Yes»**.

El código usa `t()` para todas esas cadenas: `detailPanel.title` vale «Detalles del clip», `detailPanel.type` «Tipo», `detailPanel.sourceApp` «App de origen», `detailPanel.created` «Creado», `detailPanel.folder` «Carpeta», `detailPanel.size` «Tamaño», `folders.mainClipboard` «Portapapeles principal» y `common.yes` «Sí». La fecha la produce `format(new Date(clip.created_at), 'PPpp', { locale })` con el locale `es`, que daría `27 de noviembre de 2026, 13:34:21`, no `11/27/2026, 1:34:21 PM`.

**Lo que sí es legítimo:** el encabezado «Clip Details» es exactamente el valor de `detailPanel.title` en `en.json`, y la maqueta del panel (preview, filas de metadatos, botones Copy/Delete) coincide con `ClipDetailPanel.tsx`.

**Lo que NO puedo afirmar:** si las filas concretas corresponden o no al clip mostrado. Eso exige la base de datos de la sesión que produjo la captura y no se puede recomputar desde la imagen.

**Por qué es Media:** el panel entero está en inglés dentro de una captura que se presenta como la interfaz española, y la fecha no sigue el formato español. La función existe; lo que no existe es ese estado en una build con locale `es`.

### A-08 · Baja · `README.md:120` y `README.es.md:120`: laguna de precisión en la viñeta de emojis

**Evidencia:** `frontend/src/data/emojiKeywords.ts` documenta y contiene términos de búsqueda en `de`, `fr`, `it`, `pt` y `es`, y el catálogo dice «Busca en cualquier idioma de la app». La afirmación del README es correcta en lo que dice de la búsqueda. El defecto es de la frase vecina: el mismo bloque anuncia «categoría, historial independiente y multi-inyección» sin mencionar que el contenido de ejemplo sembrado solo existe en los cinco clips del catálogo. Se deja como Baja y no se corrige: no hay una afirmación falsa, solo una laguna de precisión.

---

## Fase B — Estado de los 17 hallazgos de la primera pasada

| Id | Pri. | Estado | Evidencia |
|---|---|---|---|
| P-01 | Alta | **Sigue corregido** | `README.md:278` y `README.es.md:278` dicen `Node.js 20.19+`; `Installation-and-Setup.md:70` dice lo mismo con la salvedad de la CI. |
| P-02 | Alta | **Sigue corregido** | `PRIVACY.md:15` y `PRIVACY.es.md:15` conservan la fila de Star con `gh api --method PUT user/starred/...`. |
| P-03 | Media | **Sigue corregido** | `README.md:126` y `README.es.md:126` dicen «all six interface languages» / «seis idiomas de la interfaz»; `Home.md:23` y su pareja también. |
| P-04 | Media | **Sigue corregido** | `Settings.md:51` y `Settings-es.md:51` dicen «every shipped language» / «todos los idiomas incluidos». |
| P-05 | Media | **Sigue corregido** | `Achievements-and-Progress.md:42` dice «select **Achievements**»; `en.json` resuelve `Achievements...`. |
| P-06 | Media | **Sigue corregido** | `README.md:158` y `README.es.md:158` mantienen la salvedad de los cuatro idiomas sin revisor. |
| P-07 | Baja | **Sigue corregido** | `README.es.md:40` es `## 📑 Índice` y `:57` es «Enlaces relacionados (fuera de este README)». |
| P-08 | Alta | **Sigue corregido (provisional)** | `CHANGELOG.md:5` mantiene `## [X.Y.Z] - YYYY-MM-DD` como sección de la próxima etiqueta, sin `[Unreleased]`. Sigue pendiente darle número real al publicar. |
| P-09 | Baja | **Sigue corregido (provisional)** | `.github/release-template.md:26` y `:52` incluyen «Cleaner selection and dragging» / «Selección y arrastre más claros». |
| P-10 | Baja | **Sigue corregido** | «Rust 1.77+» desapareció; ambos README citan la toolchain estable y la CI real. |
| P-11 | Media | **Sigue corregido** | `en.json` tiene 1113 hojas, que es la cifra que la ficha declara. |
| P-12 | Media | **Sigue corregido** | `docs/screenshots.md` ya no contiene «Publicada — sin captura» ni «hoy ninguna ficha muestra una imagen real» ni «Hoy no existen campos». |
| P-13 | Media | **Sigue corregido** | `cyberpaste.json:172` dice «search in all six interface languages». |
| P-14 | Media | **Sin cambios por decisión** | El eslogan de la ficha sigue sin la matización de Star. Es una decisión de redacción comercial que Carlos no ha tomado; no se toca. |
| P-15 | Media | **Sigue corregido** | `cyberpaste.json:10` es `"license": "GPL-3.0-only"`. |
| P-16 | Media | **Sigue corregido** | `translation-status.json:8` es `"nativeReview": "pending"` con `reviewIssues: []`. |
| P-17 | Media | **Volvió a divergir / sigue pendiente** | `tray-menu-en.png` y `tray-menu-es.png` siguen mostrando `v1.33.0`. Ver A-05. |

**Los que exigían abrir la app siguen pendientes:** P-17 (regenerar el par del menú de bandeja) y los nuevos A-02, A-03, A-04 y A-07, que también necesitan una sesión de captura real. No se pueden cerrar sin ejecutar la app.

### Registro de los 17 hallazgos originales

Lo que sigue resume cada hallazgo de la primera pasada, su evidencia y cómo se resolvió. Se conserva para que la decisión no se pierda.

**P-01 · Alta · requisitos de Node.** Decía `Node.js 18+`; `prettier-plugin-tailwindcss@0.8.1` exige `>=20.19`. Corregido a `Node.js 20.19+` en ambos README y en la wiki.

**P-02 · Alta · conexión Star omitida en la política de privacidad.** `github_star.rs:18-23` usa `gh api --method PUT user/starred/...`. Corregido con una fila nueva en `PRIVACY.md` / `PRIVACY.es.md` y en la wiki.

**P-03 · Media · búsqueda de emojis «bilingüe».** La búsqueda cubre los seis idiomas (`emojiKeywords.ts`). Corregido en README, wiki y ficha web.

**P-04 · Media · menú contextual de campos de texto «EN/ES».** Usa las siete claves de `contextMenu.*` en los seis catálogos. Corregido en `Settings.md` / `Settings-es.md`.

**P-05 · Media · la guía inglesa usaba el rótulo español «Logros».** Corregido a **Achievements**.

**P-06 · Media · faltaba la salvedad de traducciones sin revisor nativo.** Corregido en ambos README y en `Languages-and-Localization`.

**P-07 · Baja · dos encabezados en inglés en `README.es.md`.** Corregidos: «Índice» y «Enlaces relacionados».

**P-08 · Alta · sin entrada de CHANGELOG posterior a la 1.34.0.** Abierta `## [X.Y.Z] - YYYY-MM-DD` con las balizas de los cambios publicados, sin número inventado.

**P-09 · Baja · el resumen de la plantilla omitía un cambio visible.** Añadida la viñeta «Cleaner selection and dragging» / «Selección y arrastre más claros».

**P-10 · Baja · «Rust 1.77+» sin fuente local.** Sustituido por «Rust estable actual» con la referencia a `dtolnay/rust-toolchain@stable`.

**P-11 · Media · recuento de claves desactualizado en la web.** Actualizado a 1113 hojas.

**P-12 · Media · tres afirmaciones de `docs/screenshots.md` que contradecían el propio documento.** Corregidas.

**P-13 · Media · la ficha web repetía la búsqueda «bilingüe».** Corregida a los seis idiomas.

**P-14 · Media · «zero telemetry» / «no account» en la ficha web.** Sin cambios: es una decisión de redacción comercial pendiente.

**P-15 · Media · `GPLv3` frente a `GPL-3.0-only`.** Corregido en la ficha de CyberPaste; homogeneizar las 14 fichas queda pendiente de decisión.

**P-16 · Media · `nativeReview: "unspecified"`.** Corregido a `"pending"`.

**P-17 · Media · la captura del menú de bandeja fija `v1.33.0`.** Sigue pendiente de regenerar. Ver A-05.

---

## Capturas regeneradas (2026-12-08)

La sesión de captura se hizo con `npm run tauri dev` sobre un perfil nuevo (`%APPDATA%\CyberPaste`, apartando el perfil real de 692 clips y restaurándolo después). Cada imagen se comprobó contra el DOM antes de guardarla.

| Archivo | Estado | Qué se verificó |
|---|---|---|
| `main-en.png`, `main-es.png` | **Regeneradas** | Vista Full a 1520×906, cinco clips sembrados por el asistente, carpetas `Work`/`Ideas` en EN y `Trabajo`/`Ideas` en ES, panel de detalles abierto, contadores reales (All 3, Text 1, Code 0, Image 1, URL 1) |
| `compact-en.png`, `compact-es.png` | **Regeneradas** | Vista COMPACT a 620×446, mismos clips y carpetas, contadores de carpeta reales |
| `onboarding-language-en/es.png` | **Regeneradas** | Paso 1 en primera ejecución, idioma seleccionado y ventana completos en el idioma de la toma |
| `onboarding-appearance-en/es.png` | **Regeneradas** | Paso 2 en primera ejecución, con la fila de seis tintes que ya existía en el código |
| `onboarding-ready-en/es.png` | **Regeneradas** | Paso 3 en primera ejecución, con «Start CyberPaste» / «Empezar con CyberPaste» y la casilla de ejemplos |
| `tray-menu-en.png`, `tray-menu-es.png` | **Siguen en v1.33.0** | Bloqueadas: la regla de orientación exige menú principal a la izquierda y submenú a la derecha, y con la barra de tareas abajo el icono queda a la derecha, así que la app dibuja el submenú a la izquierda. Cumplirla exige mover la barra o recomponer la imagen, y ninguna de las dos se hizo |
| `_Website/public/featured/cyberpaste-{en,es}.webp` | **Pendiente (A-04)** | No se produjo un par real; la imagen publicada sigue siendo de otra app |

**Corrección a A-03:** la captura anterior de `onboarding-appearance-en.png` mostraba los rótulos «Oscuro» y «Claro» dentro de una ventana inglesa, y la de ES decía «Oscuro» cuando el catálogo ya decía «Gris» en `5de7b8a`. La regeneración lo confirma: el código siempre dibujó «Gray/Light» y «Gris/Claro».

**Clip del portapapeles capturado durante la sesión:** la app de desarrollo registró un fragmento real del portapapeles de Carlos mientras la sesión estaba en marcha. Se detectó en la verificación previa a publicar, se borró de la base de datos de captura y no aparece en ninguna imagen. A partir de ahí el monitoreo se pausó antes de cada toma; el perfil de captura se eliminó al terminar.

`clip-detail-en.png` y `clip-detail-es.png` no se tocan: el visor se revisó dos veces y a resolución nativa no muestra contenido añadido.

---

## Límites

- **La auditoría original fue estática.** Los hallazgos de la pasada 2 se dictaminaron sin abrir la app, comparando imagen contra código.
- **La sesión de captura del 2026-12-08 sí se hizo en vivo.** Las capturas regeneradas se verificaron contra el DOM y contra `get_settings`/`get_clips` antes de guardarlas, y el par del menú de bandeja se dejó fuera por la regla de orientación.
- **A-04 sigue abierta.** `_Website/public/featured/cyberpaste-*.webp` no se sustituyó; la decisión entre producir un par real o retirar la referencia está pendiente.
- **A-08 no se corrige** porque no hay una afirmación falsa que corregir.
- Los datos incrustados en las capturas (por ejemplo el recuento exacto de caracteres) no se pueden recomputar sin la base de datos de la sesión que las produjo.
- **Dos afirmaciones de una versión anterior de este informe se retiraron** tras verificarlas contra la imagen a resolución nativa: el supuesto crédito dibujado en el visor (A-06) y los supuestos corchetes dibujados a mano en el onboarding (parte de A-03). Se dejan documentadas como falsos positivos para que no se reabran.

## Propuestas

1. **Cerrar el par del menú de bandeja.** La app dibuja el submenú a la izquierda cuando el icono está a la derecha del monitor. Para capturarlo cumpliendo la regla hay que mover la barra de tareas al borde izquierdo, reiniciar Explorer, capturar EN y ES y restaurar la barra. Alcance: `docs/screenshots/tray-menu-{en,es}.png`, la ficha del sitio y A-05/P-17.
2. **Sustituir `_Website/public/featured/cyberpaste-{en,es}.webp`.** La imagen publicada muestra otra app. Alcance: producir un par real con la ventana capturada en esta sesión o retirar la referencia de los dos README.
