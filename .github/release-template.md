<p align="center">
  <img src="https://raw.githubusercontent.com/CyberGems/CyberPaste/main/frontend/public/logo.png" width="120" alt="CyberPaste">
</p>

## 📋 CyberPaste {{VERSION}}: Release Notes

### 🚀 What's new in this release

<!-- IMPORTANT FOR AGENTS & MAINTAINERS: Always rewrite this entire section and highlights with the ACTUAL release notes for this specific new version before tagging. NEVER leave or copy previous version notes! Use 25-45 words for the summary, lead with user-facing changes, and do not repeat the app name or version. Keep the Spanish mirror inside the details block in sync: translate the summary and rewrite the highlights. -->
<!-- COVERAGE: list every commit since the previous tag before drafting. Give every user-facing change at least one highlight and group related commits into one. Skip internal refactors, CI, tests and dependency bumps with no visible effect; keep small visible fixes such as copy, tooltips, shortcuts, themes, icons, spacing, stability and perceptible performance. Review the draft if 15+ user-facing commits produce fewer than 6 highlights, or 40+ total commits fewer than 8. Patch releases may have 1-3 highlights or a plain maintenance-only note. -->
<!-- changelog-summary:start -->
Adds an instant branded window preloader, active-monitor toast notifications, a safer Shift+M view shortcut, Ctrl+Space card selection, ten accent tints with refined settings, standardized search highlights, cleaner hover previews and menus, calmer surfaces, and stronger release security.
<!-- changelog-summary:end -->

> **New to CyberPaste?** A fast, privacy-first Windows clipboard manager with history, folders, OCR, and optional AI actions.

---

### ✨ Key Features & Highlights

**New features**

- 🪟 **Instant window preloader**: Show a branded loading card at once when Settings, About or the image viewer opens, prepared in advance so those windows no longer show an empty frame.
- 🔔 **Toasts on the active monitor**: Send toast notifications to the monitor where you work by default, show friendly monitor names and disable the selector on single-monitor setups.

**Improvements**

- ⌨️ **Safer view-mode shortcut**: Switch between Full and Compact with Shift+M by default, migrate profiles saved with Ctrl+M and ignore the chord while you type in a field.
- ☑️ **Ctrl+Space card selection**: Toggle the current card in the bulk selection with Ctrl+Space, show a selected indicator on cards and clear a card from it.
- 🎨 **Ten accent tints and refined Settings**: Complete the ten-tint palette with round tooltipped swatches, paint theme cards with the live tint, normalize labels and align titles, spacing and theme tokens, with a unified settings layout, a minimum window size, fuller search and the Quick setup name.
- 🔍 **Consistent search highlight**: Apply the same highlight to every search field, including the lock screen credential fields.
- 👁️ **Cleaner previews and numbers**: Show card previews only on hover with larger text, format counts for your language and rename the source app label to Origin.
- 🖱️ **Tray and Help menus**: Match the tray header to CyberLauncher, standardize Help menus across the tray, More and About, fix the About footer links and left-side flyouts, align shortcut labels and keep the pin tip readable.
- ✨ **Adaptive branding and tray catalog**: Follow the suite adaptive branding, sync the official PNG icon, keep tray icons neutral until hover and load the suite catalog from suite.json with a diamond fallback.
- 🎚️ **Calmer motion and surfaces**: Unify and slow the titlebar sweep, keep Full and Compact scrollbars thin until hover, soften the modal and shortcuts-sheet glow and fix the shortcuts hotkey placeholder.
- 🔔 **Update notifications on by default**: Enable update notifications in Settings from the start.

**Fixes**

- 🛠️ **Reachable Help flyout and neutral Achievements icon**: Keep the More Help flyout open beside the menu and neutralize the Achievements icon colour in Settings.

**Security**

- ⚙️ **Scoped renderer capabilities**: Set a content security policy, limit the URL opener to the app hosts and name every window in the capability instead of granting all of them.
- 🛡️ **Safer Open with**: Validate the editor and target file in Open with, open them through ShellExecuteW without a command shell and gate it with the app lock.
- 🔒 **Hardened releases**: Replace the long-lived release token with the scoped GitHub token, verify the updater signature before publishing, pin every release action, attest build provenance and publish an SBOM.

**Documentation**

- 📚 **Updated documentation and captures**: Document the ten-tint standard, the Gray theme and the shortcuts sheet in both READMEs, group bilingual highlights in update notices, refresh the gallery captures in dark and light themes and publish the captures manifest.

<details>
<summary><b>🇪🇸 Ver notas de la versión en Español</b></summary>

### 🚀 Novedades de esta versión

Añade una precarga instantánea de ventanas con marca, avisos toast en el monitor activo, un atajo Shift+M más seguro, selección de tarjetas con Ctrl+Space, diez tintes de acento con Ajustes refinados, resaltado de búsqueda unificado, vistas previas y menús más claros, superficies más calmadas y una publicación más segura.

> **¿Nuevo en CyberPaste?** Un gestor de portapapeles rápido y privado para Windows, con historial, carpetas, OCR y acciones de IA opcionales.

---

### ✨ Novedades destacadas

**Funciones nuevas**

- 🪟 **Precarga instantánea de ventanas**: Muestra una tarjeta de carga con la marca al abrir Ajustes, Acerca de o el visor de imágenes, preparada de antemano para que esas ventanas no muestren un fotograma vacío.
- 🔔 **Avisos en el monitor activo**: Envía las notificaciones toast al monitor donde trabajas por defecto, muestra nombres claros de monitor y desactiva el selector en equipos con un solo monitor.

**Mejoras**

- ⌨️ **Atajo de vista más seguro**: Alterna entre Pantalla Completa y Compacto con Shift+M por defecto, migra los perfiles guardados con Ctrl+M e ignora el atajo mientras escribes en un campo.
- ☑️ **Selección de tarjetas con Ctrl+Space**: Marca o desmarca la tarjeta actual en la selección múltiple con Ctrl+Space, muestra un indicador en las tarjetas seleccionadas y quita la marca desde él.
- 🎨 **Diez tintes de acento y Ajustes refinados**: Completa la paleta de diez tintes con muestras redondas y tooltip, pinta las tarjetas de tema con el tinte activo, normaliza las etiquetas y alinea títulos, espaciado y tokens de tema, con un diseño unificado de Ajustes, tamaño mínimo de ventana, búsqueda más completa y el nombre Configuración rápida.
- 🔍 **Resaltado de búsqueda coherente**: Aplica el mismo resaltado a todos los campos de búsqueda, incluidos los campos de credenciales de la pantalla de bloqueo.
- 👁️ **Vistas previas y cifras más claras**: Muestra la vista previa de las tarjetas solo al pasar el cursor y con texto más grande, formatea las cifras según tu idioma y renombra la etiqueta de app de origen a Origen.
- 🖱️ **Menús de bandeja y Ayuda**: Iguala la cabecera de la bandeja con CyberLauncher, estandariza los menús de Ayuda en bandeja, Más y Acerca de, corrige los enlaces del pie de Acerca de y los submenús abiertos a la izquierda, alinea las etiquetas de atajos y mejora la legibilidad de la guía de fijación.
- ✨ **Marca adaptable y catálogo de bandeja**: Sigue la marca adaptable de la suite, sincroniza el icono PNG oficial, mantiene los iconos de bandeja neutros hasta el hover y carga el catálogo de la suite desde suite.json con un rombo de reserva.
- 🎚️ **Movimiento y superficies más calmados**: Unifica y ralentiza el barrido de la barra de título, deja los scrollbars de Pantalla Completa y Compacto finos hasta el hover, suaviza el brillo de modales y de la hoja de atajos y corrige el marcador de atajo.
- 🔔 **Avisos de actualización activados por defecto**: Activa las notificaciones de actualización en Ajustes desde el primer uso.

**Correcciones**

- 🛠️ **Submenú de Ayuda accesible e icono de Logros neutro**: Mantiene abierto el submenú Más Ayuda junto al menú y neutraliza el color del icono de Logros en Ajustes.

**Seguridad**

- ⚙️ **Capacidades del renderizador acotadas**: Define una política de seguridad de contenido, limita el abridor de URL a los hosts de la app y nombra cada ventana en la capacidad en lugar de concedérselas todas.
- 🛡️ **Abrir con más seguro**: Valida el editor y el archivo de destino en Abrir con, los abre mediante ShellExecuteW sin consola de comandos y lo protege con el bloqueo de la app.
- 🔒 **Publicación reforzada**: Sustituye el token de publicación de larga duración por el token de GitHub con alcance limitado, verifica la firma del actualizador antes de publicar, fija cada acción del flujo de publicación, certifica la procedencia de la compilación y publica un SBOM.

**Documentación**

- 📚 **Documentación y capturas renovadas**: Documenta el estándar de diez tintes, el tema Gris y la hoja de atajos en ambos README, agrupa los destacados bilingües en los avisos de actualización, renueva las capturas de la galería en temas claro y oscuro y publica el manifiesto de capturas.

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
