<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberPaste/main/frontend/public/logo.png" width="120" alt="CyberPaste">
</p>

## 📋 CyberPaste {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- LENGTH: GitHub cuts release bodies around 10,000 characters on the releases list page and can split a link or table there, so keep this rendered body under 9,700 characters. `node .github/scripts/validate-release-summary.mjs` enforces it. -->
<!-- changelog-summary:start -->
Adds an instant branded window preloader, active-monitor toast notifications, a safer Shift+M view shortcut, Ctrl+Space card selection, ten accent tints with refined settings, standardized search highlights, cleaner hover previews and menus, calmer surfaces, and stronger release security.
<!-- changelog-summary:end -->

---

### ✨ Key Features & Highlights

**New features**

- 🪟 **Instant window preloader**: Settings, About and the image viewer prepare in advance and open with a branded loading card.
- 🔔 **Toasts on the active monitor**: Notifications go to the monitor where you work by default, with friendly names and no selector on single-monitor setups.

**Improvements**

- ⌨️ **Safer view-mode shortcut**: Full and Compact switch with Shift+M by default; Ctrl+M profiles migrate and the chord is ignored while typing.
- ☑️ **Ctrl+Space card selection**: Toggle the current card in bulk selection; a selected indicator lets you clear it.
- 🎨 **Ten accent tints and refined Settings**: Finish the ten-tint palette with tooltipped swatches, tint theme cards live, normalize labels and align titles, spacing and tokens; refine the Settings layout, minimum window size, search and Quick setup name, and enable update notifications by default.
- 🔍 **Consistent search highlight**: Same highlight in every search field, including lock screen credentials.
- 👁️ **Cleaner previews and numbers**: Previews only on hover with larger text, counts formatted by language and the source app label renamed to Origin.
- 🖱️ **Tray and Help menus**: Match the tray header to CyberLauncher, standardize Help menus across tray, More and About, fix About footer links and left-side flyouts, align shortcut labels and keep the pin tip readable.
- ✨ **Adaptive branding and tray catalog**: Follow suite adaptive branding, sync the PNG icon, keep tray icons neutral until hover and load the suite catalog from suite.json.
- 🎚️ **Calmer motion and surfaces**: Unify and slow the titlebar sweep, keep scrollbars thin until hover, soften modal and shortcuts-sheet glow and fix the hotkey placeholder.

**Fixes**

- 🛠️ **Reachable Help flyout and neutral Achievements icon**: The More Help flyout stays open beside the menu and the Achievements icon is neutral.

**Security**

- ⚙️ **Scoped renderer capabilities**: Set a content security policy, limit the URL opener to app hosts and name each window instead of granting all.
- 🛡️ **Safer Open with**: Validate the editor and target file, open them through ShellExecuteW without a command shell and gate it with the app lock.
- 🔒 **Hardened releases**: Use the scoped GitHub token instead of the long-lived one, verify the updater signature before publishing, pin release actions, attest build provenance and publish an SBOM.

**Documentation**

- 📚 **Updated docs and captures**: Document the ten-tint standard, the Gray theme and the shortcuts sheet in both READMEs, group bilingual highlights in update notices, refresh the gallery captures and publish the captures manifest.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade una precarga instantánea de ventanas con marca, avisos toast en el monitor activo, un atajo Shift+M más seguro, selección de tarjetas con Ctrl+Space, diez tintes de acento con Ajustes refinados, resaltado de búsqueda unificado, vistas previas y menús más claros, superficies más calmadas y una publicación más segura.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🪟 **Precarga instantánea de ventanas**: Ajustes, Acerca de y el visor de imágenes se preparan de antemano y abren con una tarjeta de carga con la marca.
- 🔔 **Avisos en el monitor activo**: Las notificaciones van por defecto al monitor donde trabajas, con nombres claros y sin selector en equipos de un solo monitor.

**Mejoras**

- ⌨️ **Atajo de vista más seguro**: Pantalla Completa y Compacto se alternan con Shift+M por defecto; los perfiles con Ctrl+M se migran y el atajo se ignora al escribir.
- ☑️ **Selección de tarjetas con Ctrl+Space**: Marca o desmarca la tarjeta actual en la selección múltiple; un indicador permite quitar la marca.
- 🎨 **Diez tintes de acento y Ajustes refinados**: Completa la paleta de diez tintes con muestras y tooltip, pinta las tarjetas de tema con el tinte activo, normaliza etiquetas y alinea títulos, espaciado y tokens; refina el diseño de Ajustes, el tamaño mínimo de ventana, la búsqueda y el nombre Configuración rápida, y activa los avisos de actualización por defecto.
- 🔍 **Resaltado de búsqueda coherente**: Mismo resaltado en todos los campos de búsqueda, incluidas las credenciales de la pantalla de bloqueo.
- 👁️ **Vistas previas y cifras más claras**: Vista previa solo al pasar el cursor con texto más grande, cifras formateadas según tu idioma y la etiqueta de app de origen renombrada a Origen.
- 🖱️ **Menús de bandeja y Ayuda**: Iguala la cabecera de la bandeja a CyberLauncher, estandariza los menús de Ayuda en bandeja, Más y Acerca de, corrige los enlaces del pie de Acerca de y los submenús a la izquierda, alinea las etiquetas de atajos y mejora la guía de fijación.
- ✨ **Marca adaptable y catálogo de bandeja**: Sigue la marca adaptable de la suite, sincroniza el icono PNG, mantiene los iconos de bandeja neutros hasta el hover y carga el catálogo desde suite.json.
- 🎚️ **Movimiento y superficies más calmados**: Unifica y ralentiza el barrido de la barra de título, deja los scrollbars finos hasta el hover, suaviza el brillo de modales y hoja de atajos y corrige el marcador.

**Correcciones**

- 🛠️ **Submenú de Ayuda accesible e icono de Logros neutro**: Mantiene abierto el submenú Más Ayuda junto al menú y neutraliza el color del icono de Logros.

**Seguridad**

- ⚙️ **Capacidades del renderizador acotadas**: Define una política de seguridad de contenido, limita el abridor de URL a los hosts de la app y nombra cada ventana en lugar de concederlas todas.
- 🛡️ **Abrir con más seguro**: Valida el editor y el archivo de destino, los abre mediante ShellExecuteW sin consola de comandos y lo protege con el bloqueo de la app.
- 🔒 **Publicación reforzada**: Usa el token de GitHub con alcance limitado en lugar del de larga duración, verifica la firma del actualizador antes de publicar, fija las acciones, certifica la procedencia y publica un SBOM.

**Documentación**

- 📚 **Documentación y capturas renovadas**: Documenta el estándar de diez tintes, el tema Gris y la hoja de atajos en ambos README, agrupa los destacados bilingües en los avisos, renueva las capturas de la galería y publica el manifiesto de capturas.

### ℹ️ Antes de instalar

- **Windows:** esta versión no está firmada. Si SmartScreen avisa, elige **Más información › Ejecutar de todas formas**. Con Smart App Control activado, Windows bloquea programas sin firmar; consulta la [política de firma de código](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verifica el SHA256 de abajo.

</details>

---

### ℹ️ Before you install

- **Windows:** this release is not code-signed yet. If SmartScreen warns, choose **More info › Run anyway**. With Smart App Control on, Windows blocks unsigned programs; see the [code signing policy](https://github.com/CyberGems/.github/blob/main/CODE_SIGNING.md). Verify the SHA256.

---

### 📦 Downloads & Packages

> ⬇️ **Direct download:** click a file name to download it now.

| File | Description | Platform |
| :--- | :--- | :--- |
| **[`CyberPaste_{{VERSION_NUM}}_x64-setup.exe`](https://github.com/CyberGems/CyberPaste/releases/download/{{VERSION}}/CyberPaste_{{VERSION_NUM}}_x64-setup.exe)** | 🚀 **Recommended Installer** (NSIS Setup) | Windows 10 / 11 (x64) |
| **[`CyberPaste_{{VERSION_NUM}}_x64-portable.zip`](https://github.com/CyberGems/CyberPaste/releases/download/{{VERSION}}/CyberPaste_{{VERSION_NUM}}_x64-portable.zip)** | 💼 **Portable Build** (no installation; data stays in a `data` folder) | Windows 10 / 11 (x64) |

---

### 🔐 VirusTotal and SHA256

> 🇺🇸 🛡️ The report opens on VirusTotal and does not download anything. One or two antivirus providers may flag a safe file while the rest clear it; that is usually a false alarm. The software is threat-free and the [source code is public](https://github.com/CyberGems/CyberPaste). Compare the SHA-256 below with your download.
> 🇪🇸 🛡️ El informe se abre en VirusTotal y no descarga nada. A veces uno o dos proveedores de antivirus marcan un archivo seguro mientras los demás lo dan por limpio; suele ser una falsa alarma. El software está libre de amenazas y el [código es público](https://github.com/CyberGems/CyberPaste). Compara el SHA-256 de abajo con tu descarga.

**Installer**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{INSTALLER_HASH}})

```text
{{INSTALLER_HASH}}
```

**Portable**: [View VirusTotal report](https://www.virustotal.com/gui/file/{{PORTABLE_HASH}})

```text
{{PORTABLE_HASH}}
```
Checksums are also in [SHA256SUMS.txt](https://github.com/CyberGems/CyberPaste/releases/download/{{VERSION}}/SHA256SUMS.txt).

---

📜 **Changelog:** [CHANGELOG.md](https://github.com/CyberGems/CyberPaste/blob/main/CHANGELOG.md).

*Crafted with precision by [CyberGems](https://cybergems.org) · 🇺🇸 Support the project: [Donate](https://cybergems.org/donate) · 🇪🇸 Apoya el proyecto: [Donar](https://cybergems.org/donate)*
