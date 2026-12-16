<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberPaste/main/frontend/public/logo.png" width="120" alt="CyberPaste">
</p>

## 📋 CyberPaste {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds a six-language installer dialog, a full Unicode emoji picker, a cyan-based light theme with accent tints, an animated tray guide, clearer search and copy feedback, more reliable pasting, and fuller localization across every shipped language.
<!-- changelog-summary:end -->

> **New to CyberPaste?** A fast, privacy-first Windows clipboard manager with history, folders, OCR, and optional AI actions.

---

### ✨ Key Features & Highlights

- **Six-language installer dialog**: Choose English, Spanish, German, French, Italian or Portuguese (Brazil) before setup starts; the choice applies to the installer only.
- **Cyan light theme and accent tints**: Add six accent tints for the CyberPaste and Light themes, also in onboarding, with a readable palette for light toasts; Gray stays neutral.
- **Full Unicode emoji picker**: Browse every Unicode emoji and search emoji keywords in all six shipped languages.
- **Animated tray pinning guide**: Follow the animation in the first-run tip, with "do not show again" checked by default and no taskbar placeholders.
- **Clearer tray and copy feedback**: Get simpler tray submenus, the CyberGems brand on the right and the destination folder named in copy toasts.
- **Refined search and history**: Keep the search scope on the right, improve history menus and stop history from reopening during an active query.
- **Reliable paste of the letter "v"**: Fix the intermittent literal "v" insertion with phased scan-coded SendInput.
- **COMPACT name everywhere**: Use COMPACT as the mode name in the app and documentation, with translated wording only for prose about the window.
- **More complete localization**: Translate startup and welcome toasts, dates, About, save-dialog filters, emoji keywords and other interface attributes, with full plural forms in all six locales.
- **Clearer update tooltip**: Align the titlebar update notice with the suite wording and show the installed version consistently.
- **Refreshed documentation and captures**: Update both READMEs, the privacy path, translation guidance, the featured preview and regenerated screenshots.
- **More ways to support the project**: Add Dogecoin to the crypto donation table.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade un selector de idioma para el instalador, un selector de emojis Unicode completo, tema claro en cian con tintes de acento, guía animada de bandeja, búsqueda y avisos de copia más claros, pegado más fiable y localización completa en los seis idiomas.

> **¿Nuevo en CyberPaste?** Un gestor de portapapeles rápido y privado para Windows, con historial, carpetas, OCR y acciones de IA opcionales.

---

### ✨ Novedades destacadas

- **Selector de idioma del instalador en seis idiomas**: Elige inglés, español, alemán, francés, italiano o portugués de Brasil antes de empezar; la elección afecta solo al instalador.
- **Tema claro en cian y tintes de acento**: Añade seis tintes para los temas CyberPaste y Claro, también en la bienvenida, con una paleta legible para los toasts claros; Gris conserva su tono neutro.
- **Selector de emojis Unicode completo**: Muestra todos los emojis Unicode y busca palabras clave en los seis idiomas publicados.
- **Guía animada para fijar en bandeja**: Sigue la animación del aviso inicial, con «no mostrar de nuevo» marcado por defecto y sin recuadros de barra de tareas.
- **Bandeja y avisos de copia más claros**: Submenús más sencillos, marca CyberGems a la derecha y carpeta de destino indicada en los avisos de copia.
- **Búsqueda e historial refinados**: Alcance de búsqueda a la derecha, menús de historial mejorados y historial que no se reabre durante una consulta activa.
- **Pegado fiable de la letra «v»**: Corrige la inserción intermitente de una «v» literal mediante SendInput por fases con códigos de análisis.
- **Nombre COMPACT en todas partes**: Usa COMPACT como nombre del modo en la app y la documentación, con traducción solo en el texto descriptivo de la ventana.
- **Localización más completa**: Traduce avisos de inicio y bienvenida, fechas, Acerca de, filtros de guardado, emojis y otros atributos de interfaz, con plurales completos en seis idiomas.
- **Aviso de actualización más claro**: Iguala el aviso de la barra de título con la redacción de la suite y muestra la versión instalada de forma coherente.
- **Documentación y capturas renovadas**: Actualiza ambos README, la ruta de privacidad, la guía de traducciones, la vista destacada y las capturas regeneradas.
- **Más formas de apoyar el proyecto**: Añade Dogecoin a la tabla de donaciones.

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
