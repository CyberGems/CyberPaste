<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberPaste/main/frontend/public/logo.png" width="120" alt="CyberPaste">
</p>

## 📋 CyberPaste {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds a three-step onboarding, a searchable keyboard shortcuts sheet, fuller keyboard navigation, refined settings and accent tints, localized emoji names and dialogs, aligned tray flyouts, responsive titlebars, and safer startup handling.
<!-- changelog-summary:end -->

> **New to CyberPaste?** A fast, privacy-first Windows clipboard manager with history, folders, OCR, and optional AI actions.

---

### ✨ Key Features & Highlights

**New features**

- 🧭 **Three-step onboarding**: Replace the first-run flow with the suite's three-step standard, with labeled choices, split appearance and view steps, and no guessed language saved before settings arrive.
- ⌨️ **Searchable keyboard shortcuts sheet**: Open a searchable shortcuts reference from Help and the tray, with captures refreshed in dark and light themes.

**Improvements**

- 🎯 **Keyboard navigation everywhere**: Add focus support across dialogs, menus and selects, make cards and rows navigable with focus peek, fix Shift+Escape handling and honor reduced motion.
- ⚙️ **Clearer settings**: Give every tab a title, short description and its own tabpanel, strengthen heading hierarchy, complete settings search, and tighten spacing, separators and icon alignment.
- 🎨 **Standardized accent tints**: Align accent tints across themes, tray menu and branding, add semantic color tokens, raise dark contrast and align viewer and toast windows with theme tokens.
- 🌍 **Localized emoji names and dialogs**: Show emoji display names in German, French, Italian and Portuguese (Brazil), include them in search, localize native backup dialogs and follow language changes in the image viewer.
- 🖱️ **Aligned tray flyouts**: Open flyouts at the row that triggered them and refresh the tray-menu screenshots.
- 🪟 **Responsive titlebars**: Collapse secondary actions on narrow windows and hide groups only on genuine overflow, with a runtime regression check.
- ⏳ **Clearer loading and errors**: Announce loading states, stop empty history popups, show load errors with retry and validate inline locks.
- 🖥️ **Settings on the invoking monitor**: Open the settings window on the monitor that invoked it.

**Fixes**

- 🛡️ **Safer irreversible actions**: Confirm before discarding edits or switching AI providers when custom values would be lost.
- 📦 **Cleaner installer header**: Remove the glitchy arc from the installer header.
- 🔒 **Safer startup registration**: Keep development builds from replacing the installed app's Windows startup entry.

**Documentation**

- 📚 **Refreshed documentation**: Document standardized system requirements, remove an obsolete CyberTray claim, use the SPDX license name and add a donation link to release notes.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade un onboarding de tres pasos, una hoja de atajos de teclado con búsqueda, navegación por teclado más completa, ajustes y tintes refinados, nombres de emojis y diálogos localizados, menús de bandeja alineados, barras de título adaptativas y un arranque más seguro.

> **¿Nuevo en CyberPaste?** Un gestor de portapapeles rápido y privado para Windows, con historial, carpetas, OCR y acciones de IA opcionales.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🧭 **Onboarding de tres pasos**: Sustituye el flujo inicial por el estándar de tres pasos de la suite, con opciones etiquetadas, pasos de apariencia y vista separados y sin guardar un idioma supuesto antes de que lleguen los ajustes.
- ⌨️ **Hoja de atajos de teclado con búsqueda**: Abre una referencia de atajos buscable desde Ayuda y la bandeja, con capturas renovadas en temas claro y oscuro.

**Mejoras**

- 🎯 **Navegación por teclado en toda la app**: Añade foco en diálogos, menús y selectores, permite recorrer tarjetas y filas con vista de foco, corrige Shift+Escape y respeta movimiento reducido.
- ⚙️ **Ajustes más claros**: Da a cada pestaña un título, una descripción breve y su propio panel, refuerza la jerarquía de encabezados, completa la búsqueda de ajustes y ajusta espaciado, separadores e iconos.
- 🎨 **Tintes de acento estandarizados**: Alinea los tintes entre temas, menú de bandeja y marca, añade tokens semánticos de color, sube el contraste oscuro y alinea visor y avisos con los tokens del tema.
- 🌍 **Nombres de emojis y diálogos localizados**: Muestra nombres de emojis en alemán, francés, italiano y portugués de Brasil, los incluye en la búsqueda, localiza los diálogos nativos de copia y sigue el cambio de idioma en el visor de imágenes.
- 🖱️ **Menús de bandeja alineados**: Abre los submenús en la fila que los originó y renueva las capturas del menú de bandeja.
- 🪟 **Barras de título adaptativas**: Contrae las acciones secundarias en ventanas estrechas y oculta grupos solo ante desbordamiento real, con una comprobación de regresión en ejecución.
- ⏳ **Carga y errores más claros**: Anuncia estados de carga, evita ventanas vacías de historial, muestra errores con reintento y valida bloqueos internos.
- 🖥️ **Ajustes en el monitor que los abre**: Abre la ventana de ajustes en el monitor desde el que se invocó.

**Correcciones**

- 🛡️ **Acciones irreversibles más seguras**: Pide confirmación antes de descartar cambios o cambiar de proveedor de IA cuando se perderían valores personalizados.
- 📦 **Cabecera del instalador más limpia**: Quita el arco defectuoso de la cabecera del instalador.
- 🔒 **Registro de inicio más seguro**: Evita que las compilaciones de desarrollo reemplacen la entrada de inicio de Windows de la app instalada.

**Documentación**

- 📚 **Documentación renovada**: Documenta requisitos del sistema estandarizados, retira una afirmación obsoleta sobre CyberTray, usa el identificador SPDX de licencia y añade un enlace de donación a las notas de release.

### ℹ️ Antes de instalar

- **Windows:** esta versión aún no está firmada digitalmente. SmartScreen puede avisar antes de ejecutarla: **Más información › Ejecutar de todas formas**. Cuando Smart App Control está activado, Windows rechaza programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica la descarga con los checksums SHA256 que aparecen más abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. SmartScreen may ask before it runs: **More info › Run anyway**. Where Smart App Control is on, Windows refuses unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the download with the SHA256 checksums below.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now. Same files as in **Assets** at the bottom of this page.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberPaste_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberPaste/releases/download/{{VERSION}}/CyberPaste_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS Setup with Start Menu, Desktop & Startup options) | Windows 10 / 11 (x64) |
| **[`CyberPaste_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberPaste/releases/download/{{VERSION}}/CyberPaste_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable Build** (no installation; keeps its data in a `data` folder beside the executable) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. Sometimes one or two antivirus providers flag a safe file while the rest clear it; that is usually a false alarm. Our software is threat-free and the [source code is public](https://github.com/CyberGems/CyberPaste), so anyone can check it. Compare the SHA-256 below with your download and use only the links on this page.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro como amenaza, mientras los demás lo dan por limpio; suele ser una falsa alarma. Nuestro software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberPaste), cualquiera puede comprobarlo. Compara el SHA-256 de abajo con tu descarga y usa solo los enlaces de esta página.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```
The checksums are also available as a downloadable [SHA256SUMS.txt](https://github.com/CyberGems/CyberPaste/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Full changelog:** browse every version in [CHANGELOG.md](https://github.com/CyberGems/CyberPaste/blob/main/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org) · 🇺🇸 Support the project: [Donate](https://cybergems.org/donate) · 🇪🇸 Apoya el proyecto: [Donar](https://cybergems.org/donate)*
