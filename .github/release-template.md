<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberPaste/main/frontend/public/logo.png" width="120" alt="CyberPaste">
</p>

## 📋 CyberPaste {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds guided first-run setup, richer overflow previews and smoother Full/Compact interactions, expands the app to six fully covered languages, and gives portable builds an independent data profile, alongside clearer app status, OCR handling and capture fixes.
<!-- changelog-summary:end -->

> **New to CyberPaste?** A fast, privacy-first Windows clipboard manager with history, folders, OCR, and optional AI actions.

---

### ✨ Key Features & Highlights

- **Three-step onboarding**: Set the language, preview a theme live and finish setup with optional localized starter clips and artwork.
- **Independent portable profile**: Keep portable history, settings and media in `data` beside the executable, separate from the installed profile, with a migration path from `%APPDATA%\CyberPaste`.
- **Six fully covered languages**: Use English, Spanish, German, French, Italian or Portuguese (Brazil), with complete app strings in each.
- **More useful Full previews**: Read complete overflowing text, keep a peek open while scrolling, and dismiss it when the view context changes.
- **A tighter Compact list**: See complete text only for rows that actually overflow, with reduced spacing and marquee selection.
- **Cleaner selection and dragging**: Clear the selection from empty space or search and keep edge scrolling active while dragging at the viewport boundary.
- **Smoother Full-mode browsing**: Get matching typography, reliable zoom shortcuts with key badges, edge scrolling during drag selection and Details open by default for new profiles.
- **Simpler search and startup**: Search resets by default on reopen, and the clean view is ready before the window appears.
- **Clearer settings and shortcut help**: Find shared window placement under General, with localized key names and bilingual Full-grid zoom guidance.
- **Better app status and tray behavior**: See the installed version in update notices, a clearer About status and GitHub star action, plus tray guidance after onboarding without focus theft.
- **Improved clipboard and OCR handling**: Recognize marked captures after clipboard ownership changes and limit OCR diacritic repair to Spanish.
- **Refreshed localized examples**: Use updated starter clips and artwork, with the app display name in generated examples.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade configuración inicial guiada, vistas previas más completas y mejoras en Completo y Compacto; amplía la app a seis idiomas con cobertura completa y separa los datos de la versión portable, además de aclarar el estado de la app y mejorar OCR y capturas.

> **¿Nuevo en CyberPaste?** Un gestor de portapapeles rápido y privado para Windows, con historial, carpetas, OCR y acciones de IA opcionales.

---

### ✨ Novedades destacadas

- **Asistente inicial de tres pasos**: Elige el idioma, previsualiza temas al instante y termina la configuración con clips y arte localizados opcionales.
- **Perfil portable independiente**: Guarda historial, ajustes y archivos multimedia en `data` junto al ejecutable, aparte del perfil instalado, con una guía para migrar desde `%APPDATA%\CyberPaste`.
- **Seis idiomas completos**: Usa inglés, español, alemán, francés, italiano o portugués de Brasil, con todas las cadenas traducidas en cada uno.
- **Vistas previas más útiles en Completo**: Lee el texto desbordado completo, mantén la vista abierta mientras desplazas y ciérrala al cambiar de contexto.
- **Lista Compacta más ágil**: Muestra el texto completo solo cuando una fila se desborda, con menos espacio y selección múltiple mediante arrastre.
- **Selección y arrastre más claros**: Quita la selección al pulsar en espacio vacío o en la búsqueda y mantiene el desplazamiento de borde al arrastrar junto al límite de la vista.
- **Navegación más fluida en Completo**: Igualamos la tipografía, añadimos atajos de zoom con indicadores de tecla, mantenemos el desplazamiento de borde al arrastrar y abrimos Detalles por defecto en perfiles nuevos.
- **Búsqueda e inicio más sencillos**: La búsqueda se restablece por defecto al reabrir y la vista limpia queda lista antes de mostrar la ventana.
- **Ajustes y ayuda de atajos más claros**: Encuentra la posición compartida de ventanas en General, con nombres de teclas localizados y guía bilingüe para el zoom de la rejilla.
- **Estado y bandeja mejorados**: Consulta la versión instalada y un estado más claro en Acerca de; destaca el proyecto en GitHub y recibe la guía de bandeja tras el onboarding sin perder el foco.
- **Mejoras de portapapeles y OCR**: Reconoce capturas marcadas aunque cambie el propietario del portapapeles y limita al español la reparación OCR de diacríticos.
- **Ejemplos localizados renovados**: Incluye clips y arte inicial actualizados y usa el nombre visible de la app en los ejemplos generados.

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

*Crafted with precision by [CyberGems](https://cybergems.org)*
