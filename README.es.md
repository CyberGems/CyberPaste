<p align="center">
  <a href="./README.md">English</a> · Español
</p>

<p align="center">
  <a href="https://cybergems.org/es/apps/cyberpaste/">
    <img src="https://cybergems.org/banners/es/cyberpaste.png" alt="Historial local de todo lo que copias" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberPaste/releases/latest"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FCyberGems%2FCyberPaste%2Fmain%2Fpackage.json&query=%24.version&prefix=%20Descargar%20v&suffix=%20&style=for-the-badge&label=&labelColor=0891B2&color=0891B2" alt="Descargar la última versión" /><img src="https://img.shields.io/badge/Windows_10%2F11_(64--bit)-2563EB?style=for-the-badge" alt="Windows 10/11 (64 bits)" /></a>
  &nbsp;<a href="https://github.com/CyberGems/CyberPaste/releases"><img src="https://img.shields.io/badge/Todas_las_versiones-30363D?style=for-the-badge&logo=github&logoColor=white" alt="Todas las versiones" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Licencia-GPL--3.0-1F2428.svg?style=flat-square&color=334155" alt="Licencia" />&nbsp;
  <img src="https://img.shields.io/badge/Plataforma-Windows_10%2F11-1F2428.svg?style=flat-square&color=334155" alt="Plataforma" />&nbsp;
  <img src="https://img.shields.io/badge/Tauri-2.x-1F2428.svg?style=flat-square&logo=tauri&logoColor=white&color=334155" alt="Tauri" />&nbsp;
  <a href="https://github.com/CyberGems/CyberPaste/wiki/Home-es"><img src="https://img.shields.io/badge/Wiki-Documentaci%C3%B3n-1F2428?style=flat-square&logo=gitbook&logoColor=white&color=334155" alt="Wiki" /></a>&nbsp;
  <a href="https://github.com/CyberGems/CyberPaste/blob/main/CHANGELOG.md"><img src="https://img.shields.io/badge/Notas_de_la_versi%C3%B3n-475569?style=flat-square" alt="Notas de la versión" /></a>
</p>

---

<div align="center">

### Recupera todo lo que copias —texto, código, imágenes o archivos— desde un historial 100% local.

</div>

<p align="center">
  <a href="https://cybergems.org/es/apps/cyberpaste/">
    <img src="https://cybergems.org/featured/cyberpaste-es.webp" alt="Vista destacada de CyberPaste en escritorio" width="840" />
  </a>
</p>

---

## 📑 Índice

- [👋 Introducción](#-introducción)
- [🖼️ Capturas](#️-capturas)
- [📋 ¿Por qué CyberPaste?](#-por-qué-cyberpaste)
- [✨ Funciones principales](#-funciones-principales)
- [⬇️ Instalación](#️-instalación)
- [🧭 Cómo usar la app](#-cómo-usar-la-app)
- [🛠️ Stack tecnológico y arquitectura](#️-stack-tecnológico-y-arquitectura)
- [⌨️ Atajos de teclado](#️-atajos-de-teclado)
- [⭐ Dale una estrella a CyberPaste](#-dale-una-estrella-a-cyberpaste)
- [❤️ Donar](#️-donar)
- [📄 Licencia](#-licencia)
- [❓ Preguntas frecuentes](#-preguntas-frecuentes)
- [🔗 Ver también](#-ver-también)

<details>
<summary><strong>🔗 Enlaces relacionados (fuera de este README)</strong></summary>

- 🌐 [CyberPaste en la web](https://cybergems.org/es/apps/cyberpaste/) — resumen, descarga y guía de SmartScreen
- 📚 [Documentación y FAQ — Wiki](https://github.com/CyberGems/CyberPaste/wiki/Home-es) — solución de problemas y guías detalladas
- 💾 [Releases](https://github.com/CyberGems/CyberPaste/releases) — instaladores, versiones portátiles y changelog
- 🟣 [Suite CyberGems](https://github.com/CyberGems) — todas las apps de código abierto

</details>

---

## 👋 Introducción

Copia algo, copia tres cosas más y la primera ya no está. CyberPaste guarda un historial buscable de todo lo que copias —texto, código, imágenes, enlaces y archivos, con contenido enriquecido HTML y RTF preservado de forma nativa— en una base de datos SQLite local con carpetas, favoritos, anclaje y edición. Encuentra un clip con la búsqueda instantánea o el atajo global, pégalo directamente en la app que estabas usando, extrae texto de una imagen con OCR y deja que un proveedor de IA opcional resuma o transforme un clip cuando conectes uno. Las copias automáticas, la retención configurable y un bloqueo con PIN o contraseña lo mantienen práctico. Construido con **Tauri 2** y **React**.

*Gratuito y de código abierto (GPL-3.0-only): sin anuncios, sin analíticas de red, sin telemetría y sin recogida en la nube. Los logros y el progreso opcionales se quedan en tu equipo.*

- **Privacidad:** consulta [PRIVACY.es.md](PRIVACY.es.md). CyberPaste mantiene local el contenido del portapapeles, las imágenes y los ajustes. Las comprobaciones opcionales contactan con GitHub y las acciones de IA contactan con tu proveedor solo cuando se ejecutan. Los servidores de internet pueden ver tu dirección IP.

> 🌐 La interfaz admite varios idiomas. Consulta [Idiomas y localización](https://github.com/CyberGems/CyberPaste/wiki/Languages-and-Localization-es) para ver la lista actual y cómo cambiarlos.

---

## 🖼️ Capturas

<p align="center">
  <img src="./docs/screenshots/main-es.png" alt="Modo Pantalla Completa de CyberPaste con cuadrícula de clips, carpetas, filtros por tipo y panel de detalles" />
</p>
<p align="center"><em>Modo Pantalla Completa con historial buscable, carpetas, filtros por tipo, miniaturas e inspector de detalles integrado.</em></p>

<p align="center">
  <img src="./docs/screenshots/compact-es.png" alt="Modo COMPACT de CyberPaste con lista de alta densidad y pestañas de carpetas" width="620" />
</p>
<p align="center"><em>Modo COMPACT (<code>Shift+M</code>) con lista de alta densidad, miniaturas en línea y navegación entre carpetas.</em></p>

Consulta la galería completa de capturas en [cybergems.org](https://cybergems.org/es/apps/cyberpaste#capturas).

---

## 📋 ¿Por qué CyberPaste?

La mayoría de los gestores de portapapeles envían tus datos a la nube o son demasiado básicos para ser útiles. CyberPaste te da **lo mejor de ambos mundos**: soporte de contenido enriquecido, asistencia de IA opcional y una privacidad local-first robusta, todo en una app Tauri ligera con una estética moderna y neón. Tu historial de portapapeles se queda en tu máquina salvo que elijas un proveedor de IA o exportes una copia de seguridad.

| Necesidad | Solución |
|---|---|
| Recupera cualquier cosa que hayas copiado | Historial completo del portapapeles con búsqueda instantánea y filtros por tipo |
| Mantén los datos sensibles privados | Solo SQLite local, cero analíticas de red, cero telemetría, sin sincronización en la nube |
| Trabaja con contenido enriquecido | Texto, código (con resaltado de sintaxis, HTML incluido), imágenes (con OCR), texto enriquecido (RTF), archivos, URLs |
| Procesa clips con IA | Resume, traduce, explica código, corrige gramática; funciona con cualquier proveedor compatible con OpenAI |
| Mantente organizado | Carpetas, favoritos, gestión por lotes, dos modos de vista |
| Accede desde cualquier lugar | Atajo global, compatible con múltiples monitores, inyección de pegado automático |
| No pierdas tu historial | Copias JSON diarias en la carpeta que elijas, con retención y copia a demanda |

---

## ✨ Funciones principales

### 📋 Motor del portapapeles
- **Soporte de contenido enriquecido**: captura automáticamente texto con formato, código (con resaltado de sintaxis, insignias de lenguaje y manejo nativo de HTML), texto enriquecido RTF, imágenes (con visor universal de inspección y extracción de texto por OCR), URLs y archivos
- **Archivos de imagen predecibles**: al pegar una imagen del historial en el Explorador crea `Clipboard_image.png`, después `Clipboard_image(01).png`, `Clipboard_image(02).png`, etc.
- **Monitorización inteligente**: detecta las operaciones de cortar (Ctrl+X, Mayús+Supr) mediante ganchos globales de teclado, suprime los eventos duplicados e incluye botón de alternancia en la barra de título
- **Búsqueda instantánea y filtros por app**: búsqueda de texto completo en tiempo real con filtros rápidos (Texto, Código, Imágenes, Enlaces, Archivos), filtrado por aplicación de origen y contadores en vivo

### 🗂️ Organización
- **Carpetas**: organiza los clips en carpetas personalizadas con arrastrar y soltar, flechas de navegación horizontal y confirmación de eliminación segura
- **Favoritos y anclaje**: fija los clips de uso frecuente para que permanezcan arriba
- **Gestión por lotes**: `Ctrl+Click` / `Shift+Click` para selección múltiple, selección por arrastre (marquesina) y `Ctrl+A` para seleccionar todos los clips visibles; el resaltado sigue solo al conjunto elegido
- **Dos modos de vista**: Modo Pantalla Completa (cuadrícula multicolumna que llena el área de trabajo respetando la barra de tareas, formato panorámico, selección múltiple) o Modo COMPACT (lista de alta densidad con vista previa y navegación horizontal de carpetas)
- **Panel de detalles reactivo**: pulsa `I` para abrir una columna integrada en Pantalla Completa con vista previa, ranura, metadatos, navegación anterior/siguiente, zoom de texto persistente, zoom centrado y paneo de imágenes, además del recuento de clips en selecciones múltiples
- **Modo Emojis y pegado instantáneo**: panel de emojis dedicado con el conjunto Unicode completo, búsqueda en los seis idiomas de la interfaz, pestañas de categoría, historial de búsqueda independiente y multi-inyección al estar anclado
- **Retención automática del historial**: política configurable de borrado automático en segundo plano para limpiar clips antiguos

### 🤖 Acciones de IA
- **Opcionales por diseño:** CyberPaste funciona sin proveedor ni clave de API. Las acciones de IA solo se ejecutan cuando tú eliges una.
- **Acciones inteligentes**: resume, traduce, explica código o corrige gramática
- **Soporte de proveedores**: OpenAI, DeepSeek, Kimi, Gemini, Grok y Meta, además de cualquier endpoint personalizado compatible con OpenAI como Ollama, Groq u OpenRouter
- **Totalmente personalizable**: prompts y nombres de acción personalizados para cada operación de IA

### 🔔 Notificaciones y retroalimentación
- **Avisos HUD inteligentes**: notificaciones en la esquina con barras de cuenta regresiva, detección de duplicados y detección de operaciones de cortar
- **Efectos de sonido**: efectos sintetizados o personalizados para la captura del portapapeles, los duplicados y la activación

### 🔒 Privacidad y seguridad
- **100 % local-first**: almacenamiento SQLite en modo WAL con índices rápidos. Sin analíticas de red ni telemetría. Los logros y el progreso opcionales permanecen en local
- **Bloqueo de la app opcional**: oculta la interfaz detrás de un PIN o contraseña, con clave de recuperación, bloqueo al ocultar y bloqueo de sesión de Windows. Protege la interfaz; no cifra los datos del portapapeles en disco
- **Copias de seguridad automáticas**: crea una copia JSON al día mientras CyberPaste está en ejecución, elige la carpeta y la retención, o crea copias bajo demanda
- **Logros y progreso**: hitos locales opcionales para el uso a largo plazo, incluidos en las copias manuales y automáticas. Consulta [la guía de logros](docs/ACHIEVEMENTS.md)
- **Excepciones de privacidad**: ignora apps sensibles (gestores de contraseñas, herramientas bancarias) por nombre de proceso o por ruta completa del ejecutable

### 🖥️ Integración con escritorio
- **Atajo global**: alterna la ventana del portapapeles (predeterminado: `Ctrl+Shift+V`)
- **Consciente de múltiples pantallas**: General comparte la posición Inteligente, Cursor o Caret entre ambas vistas; Completo usa esa opción para elegir el monitor
- **Ecosistema de ventanas modulares**: ventanas optimizadas y separadas para el Portapapeles principal, el menú de la bandeja del sistema, Configuración con varias pestañas, el Visor de imágenes y OCR, y las notificaciones emergentes
- **Marca animada en la bandeja**: las marcas CyberPaste y CyberGems se iluminan juntas al pasar el cursor, con un zoom sutil en ambos iconos
- **Inyección de pegado automático**: pega los clips seleccionados directamente en la aplicación activa

### 🎨 Personalización
- **3 temas + Sistema:** CyberPaste, Gris y Claro, más Sistema para seguir a Windows (CyberPaste si está en oscuro, Claro si está en claro); diez tintes de acento (Cian, Azul, Violeta, Fucsia, Rosa, Rojo, Coral, Ámbar, Verde y Plata) recolorean todos los temas, y Plata convierte Gris en monocromo
- **Efectos Mica**: vibrancias nativas de Windows Mica y Mica-Alt con radios de esquina personalizados
- **6 idiomas + automático**: inglés, español, alemán, francés, italiano y portugués (Brasil), con traducción completa y detección automática del idioma del sistema

Estado de la redacción por idioma: todos los idiomas cubren todas las claves y pasan las comprobaciones automáticas. El alemán, el francés, el italiano y el portugués (Brasil) no tienen revisor nativo registrado, así que considera su redacción sin verificar. Las correcciones son bienvenidas.

---

## ⬇️ Instalación

### Instalación (recomendada)

1. Descarga el instalador más reciente o la build portable desde [GitHub Releases](https://github.com/CyberGems/CyberPaste/releases)
2. Ejecuta el instalador o el ejecutable portable
3. Inicia CyberPaste. No necesitas ningún otro requisito: **no** necesitas Node.js ni Rust

> El instalador NSIS pregunta el idioma al iniciarse: inglés, español, alemán, francés, italiano o portugués de Brasil. Esa elección afecta solo al instalador; el idioma de la app se ajusta en la configuración rápida o en Configuración. El instalador también ofrece la opción **Iniciar con Windows**, desmarcada por defecto; puedes cambiarla más adelante en Configuración.

> **WinGet:** se tiene previsto darle soporte, pero `CyberGems.CyberPaste` aún no se ha publicado en la fuente comunitaria oficial de WinGet. El comando `winget install CyberGems.CyberPaste` aún no está disponible.

### 💼 Edición portable

El ZIP portable no necesita instalador. Guarda el historial del portapapeles, los ajustes, las imágenes y las copias de seguridad en una carpeta `data` junto a `CyberPaste.exe`, así que todo el perfil viaja en un USB. Para llevar tu historial actual, copia el contenido de `%APPDATA%\CyberPaste` en esa carpeta `data` antes del primer inicio. La versión portable no registra el inicio con Windows ni instala actualizaciones dentro de la app.

### 🛡️ Windows SmartScreen

Windows puede mostrar un aviso de SmartScreen la primera vez que ejecutas el instalador de CyberPaste: esta es una app de hobby sin firmar, así que Windows aún no ha construido reputación para el archivo. Esto es esperado; el código fuente es público para que puedas inspeccionar exactamente qué hace. Lo mismo puede ocurrir al lanzar la versión portable.

Para continuar:

<details>
<summary><strong>Cómo ejecutar el instalador (paso a paso)</strong></summary>

Windows muestra este aviso para cualquier instalador sin un certificado de firma de código de pago; no significa que el archivo sea inseguro. No hagas clic en "No ejecutar":

1. Ejecuta el instalador `CyberPaste_<version>_x64-setup.exe`. Windows puede mostrar el diálogo azul "Windows protegió tu PC".

![Aviso de Windows SmartScreen](https://cybergems.org/branding/smartscreen-warning.svg)

2. Haz clic en el pequeño enlace **Más información**. El diálogo expandido muestra tu instalador: `CyberPaste_<version>_x64-setup.exe`.

![Diálogo de SmartScreen tras Más información](https://cybergems.org/branding/smartscreen-runanyway.svg)

3. Haz clic en **Ejecutar de todos modos**. El instalador arranca con normalidad.

Puedes verificar el archivo de forma independiente: compara el SHA con el release de GitHub, escanéalo en VirusTotal o compila desde el código fuente. Más detalles: [guía de SmartScreen en el sitio web](https://cybergems.org/es/download#smartscreen).

</details>

---

## 🧭 Cómo usar la app

### Primer inicio

Un perfil nuevo abre la configuración rápida de tres pasos. Los perfiles existentes abren su historial como siempre.

1. **Bienvenida:** elige el idioma de la aplicación y de los clips de ejemplo, y selecciona un tema y un acento. Los cambios se aplican al instante.
2. **Vista y clips de ejemplo:** elige COMPACT o Completa con los esquemas y decide si quieres incluir cinco clips de ejemplo. Los ejemplos están activados por defecto.
3. **Listo:** consulta el atajo global y prueba a copiar la frase de práctica.

![Configuración rápida: esquemas de las vistas y clips de ejemplo](./docs/screenshots/onboarding-appearance-es.png)

La captura comienza al terminar, omitir o cerrar la configuración rápida y la ventana del portapapeles se abre sin fijar. Omitir o cerrar guarda igualmente el idioma, el tema y la vista que ya hayas elegido; los clips de ejemplo solo se añaden al pulsar **Empezar** con la opción marcada.

Para volver a verla, usa **Configuración → General → Configuración rápida → Mostrar configuración rápida**. Reabrir la configuración rápida conserva tu historial y no vuelve a añadir ejemplos. Consulta los tres pasos en la [guía de inicio ilustrada](https://github.com/CyberGems/CyberPaste/wiki/How-Do-You-Use-es#primer-inicio).

### Uso cotidiano

CyberPaste guarda todo lo que copias y lo conserva en tu PC: sin cuenta y sin nube.

1. Copia cualquier cosa como siempre. CyberPaste la guarda automáticamente.
2. Pulsa `Ctrl+Shift+V` para abrir tu historial del portapapeles.
3. Búscalo o desplázate y haz clic para volver a pegarlo.

Usa `Shift+M` para alternar entre la vista completa y la compacta, y organiza los clips en carpetas y favoritos. Puedes personalizar el atajo global en Configuración. En Pantalla Completa, pulsa `I` para abrir la columna de detalles integrada; permanece abierta al borrar y recuerda su visibilidad y el zoom del texto.

Los perfiles nuevos empiezan con Detalles abierto. Por defecto, reabrir CyberPaste limpia la búsqueda anterior y vuelve a la vista y carpeta configuradas; cambia **Restablecer vista al pegar** en Configuración para conservar el contexto de navegación.

Consulta [¿Cómo se usa CyberPaste?](https://github.com/CyberGems/CyberPaste/wiki/How-Do-You-Use-es) para ver ejemplos cotidianos y las guías completas.

---

## 🛠️ Stack tecnológico y arquitectura


### Requisitos del sistema

| Requisito | Mínimo |
|---|---|
| **Sistema operativo** | Windows 10 de 64 bits o posterior |
| **Arquitectura** | x64 |
| **Procesador** | Doble núcleo a 1 GHz o equivalente |
| **Memoria** | 2 GB |
| **Espacio en disco** | ~50 MB |
| **Entorno de ejecución** | WebView2 Evergreen Runtime (el instalador lo descarga; la versión portable lo requiere instalado) |
| **Privilegios** | Usuario estándar |

- **Plataforma:** Windows 10 / 11
- **Backend:** Rust + Tauri 2.x
- **Frontend:** React 18 + TypeScript + Tailwind CSS
- **Base de datos:** SQLite (modo WAL)
- **Gestor de paquetes:** npm

```
CyberPaste/
├── src-tauri/               Backend en Rust y configuración de Tauri
│   ├── src/
│   │   ├── main.rs          Punto de entrada
│   │   ├── lib.rs           Inicialización de la app, atajos y gestores de ventana
│   │   ├── commands.rs      Manejadores de comandos IPC y avisos
│   │   ├── clipboard.rs     Monitorización del portapapeles y motor de captura
│   │   ├── database.rs      Esquema SQLite y persistencia
│   │   ├── models.rs        Estructuras de datos y definiciones de configuración
│   │   ├── ai.rs            Integración de IA (API compatible con OpenAI)
│   │   ├── highlight.rs     Resaltado de sintaxis
│   │   ├── ocr.rs           Extracción de texto por OCR
│   │   └── settings_manager.rs
│   ├── Cargo.toml
│   └── tauri.conf.json
├── frontend/                Frontend React + TypeScript
│   ├── src/
│   │   ├── components/      Componentes de UI (ClipCard, ClipList, ControlBar, Modales)
│   │   ├── windows/         Vistas de ventana dedicadas (Toast, Viewer, About, TrayMenu)
│   │   ├── hooks/           Custom hooks de React (tema, idioma, teclado)
│   │   ├── i18n/            Internacionalización (6 idiomas + detección automática)
│   │   ├── types/           Definiciones TypeScript
│   │   ├── utils/           Utilidades auxiliares
│   │   └── App.tsx          Aplicación de la ventana principal
│   └── package.json
└── README.md
```

### Compilar desde el código fuente (desarrolladores)

Solo necesario si quieres modificar CyberPaste o compilarlo tú mismo; los usuarios normales pueden omitir esta sección.

#### Desarrollo

**Requisitos previos:** Node.js 20.19+, npm y una herramienta Rust estable actual (CI usa `dtolnay/rust-toolchain@stable`).

```bash
npm install
npm run tauri dev
```

#### Compilación

```bash
npm run tauri build
```

### 🌍 Ayuda a traducir

¿Encontraste una redacción mejor o un error en una traducción? Abre un pull request contra el catálogo de un idioma en este repositorio. Cambia solo el valor traducido, usa un pull request por idioma y ejecuta la verificación de localización antes de enviarlo. Consulta la [guía de traducciones](https://cybergems.org/es/translations/) o la [ruta del catálogo y el comando](https://github.com/CyberGems/CyberPaste/wiki/Languages-and-Localization-es).

### 🤝 Contribuir

Las contribuciones son bienvenidas. Abre un issue describiendo el cambio antes de empezar trabajos grandes y envía pull requests contra la rama principal.

### 🙏 Agradecimientos

Originalmente hace un fork de [PastePaw](https://github.com/XueshiQiao/PastePaw) de [XueshiQiao](https://github.com/XueshiQiao). Desde entonces, CyberPaste ha sido reescrito y ampliado extensamente por [CyberGems](https://cybergems.org/es/).

Este proyecto también se construye sobre componentes de código abierto como Tauri, React, SQLite y Rust, gracias a sus autores y mantenedores.

---

## ⌨️ Atajos de teclado

Abre la hoja de atajos integrada con `Ctrl+/`, desde **Más → Ayuda → Atajos de teclado** o desde el menú Ayuda de la bandeja. Agrupa todos los atajos por contexto e incluye un campo de búsqueda.

### Global

| Tecla | Acción |
|---|---|
| `Ctrl+Shift+V` | Alternar la ventana del portapapeles (personalizable) |
| `Shift+M` | Alternar el modo de vista Completo / COMPACT (personalizable) |

### Ventana

| Tecla | Acción |
|---|---|
| `F1` | Acerca de |
| `Alt+M` | Más |
| `Alt+F4` | Salir |
| `Win+Up` | Maximizar |
| `Win+Down` | Restaurar o minimizar |

### Navegación

| Tecla | Acción |
|---|---|
| `↑` `↓` | Navegar por los clips (dirección de la lista) |
| `←` `→` | Moverse entre tarjetas (Modo Pantalla Completa) o cambiar de carpeta (Modo COMPACT) |
| `Ctrl+←` / `Ctrl+→` | Cambia de carpeta en ambos modos; en COMPACT, Izquierda/Derecha solas también cambian de carpeta. |
| `Intro` | Pegar el clip seleccionado (con inyección de pegado automático) |
| `Ctrl+C` | Copiar el clip seleccionado al portapapeles (sin pegar) |
| `Ctrl+Intro` | Copiar el clip seleccionado como texto plano (sin pegar) |
| `Mayús+Intro` | Abrir la vista previa a pantalla completa del clip seleccionado |
| `RePág` / `AvPág` / `Inicio` / `Fin` | Navegación extendida con auto-desplazamiento |

### Acciones

| Tecla | Acción |
|---|---|
| `Espacio` | Abrir el menú de acciones del clip seleccionado (flechas + Intro para elegir) |
| `I` | Alternar el panel de detalles integrado de Pantalla Completa |
| `Alt+P` | Fijar / desfijar el clip seleccionado |
| `Ctrl+P` | Fijar / desfijar la ventana (mantenerla abierta) |
| `Alt+L` | Bloquear la app ahora (con App Lock activado) |
| `Ctrl+K` | Pausar / reanudar el monitoreo del portapapeles |
| `Ctrl+Z` | Deshacer el borrado |
| `Ctrl+F` | Enfocar el campo de búsqueda |
| `Ctrl+H` | Completo: muestra la búsqueda y alterna el historial; COMPACT: alterna el historial. |
| `Ctrl+A` | Seleccionar todos los clips visibles (modo por lotes) |
| `Ctrl+1` … `Ctrl+9` | Pegar directamente el clip n.º N (Modo COMPACT) |
| `Mayús+F10` / tecla Menú contextual | Abrir el menú contextual del clip seleccionado |
| `Supr` | Eliminar el elemento seleccionado |
| `Escape` | Limpiar la búsqueda / cerrar la ventana o el modal |
| `Ctrl+Rueda` | Ajustar el zoom de la cuadrícula en el Modo Pantalla Completa (0,6x – 1,75x) o la densidad de filas en el Modo COMPACT (Pequeño / Mediano / Grande); las vistas previas del panel usan sus propios controles |
| `Ctrl+↑` / `Ctrl+↓` | Aumentar / reducir el zoom de la cuadrícula en modo Completo en 10 puntos porcentuales (60 %–175 %) |

> **Zoom de cuadrícula:** `Ctrl+↑` y `Ctrl+↓` funcionan fuera de los campos editables en modo Completo. Los botones de zoom también muestran estos atajos; el botón central del porcentaje restablece la cuadrícula al 100 %.

> **Historial de búsqueda:** Enfocar un campo de búsqueda vacío en modo Completo o COMPACT abre automáticamente las búsquedas recientes debajo del campo.

### Editor

| Tecla | Acción |
|---|---|
| `Tab` | Insertar 2 espacios |
| `Ctrl+S` / `Ctrl+Intro` | Guardar |
| `Escape` | Cancelar |

---

## ⭐ Dale una estrella a CyberPaste

¿Te sirve **CyberPaste**? Deja una ⭐ en GitHub para apoyar el desarrollo y ayudar a más personas a encontrarla.

<p align="center">
  <a href="https://github.com/CyberGems/CyberPaste">
    <img src="https://cybergems.org/media/star/cyberpaste-star-es.gif" alt="Dale una estrella a CyberPaste en GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donar

**CyberPaste** es 100% gratis y de código abierto. Si te resulta útil, por favor considera [donar](https://cybergems.org/es/donate) o [dar una estrella al repo en GitHub](https://github.com/CyberGems/CyberPaste) para apoyar el desarrollo continuo. [Lee la historia completa](https://cybergems.org/es/about/) del proyecto. ¡Gracias! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Patrocinar CyberGems en GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donar-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donar con PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Apóyame_en_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Apóyame en Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Invítame_a_un_café-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Invítame a un café" /></a>
</p>

<div align="center">

<details>
<summary><b>Donaciones cripto (BTC, ETH, USDT, LTC, DOGE): haz clic para ver las direcciones</b></summary>

| Activo | Dirección | QR |
|---|---|---|
| **<img src="assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="assets/donate/qr-btc.png" width="90" height="90" alt="QR de BTC" /> |
| **<img src="assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="QR de ETH" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="QR de USDT" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="assets/donate/qr-usdt-tron.png" width="90" height="90" alt="QR de USDT TRC20" /> |
| **<img src="assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="assets/donate/qr-ltc.png" width="90" height="90" alt="QR de LTC" /> |
| **<img src="assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="assets/donate/qr-doge.png" width="90" height="90" alt="QR de DOGE" /> |

> ⚠️ Envía solo el activo seleccionado en la red indicada. Usar la red incorrecta provocará la pérdida permanente de fondos.

</details>

</div>

---

## 📄 Licencia

CyberPaste se distribuye bajo los términos de la Licencia Pública General GNU v3.0. Consulta [LICENSE](LICENSE) para el texto completo de la licencia.

Este proyecto usa asistentes de programación con IA. Consulta la [declaración de uso de IA](AI-DISCLOSURE.es.md).

Copyright (C) 2026 CyberGems

---

## ❓ Preguntas frecuentes

Para preguntas frecuentes, guías de solución de problemas e instrucciones detalladas de configuración, visita las [Preguntas frecuentes](https://github.com/CyberGems/CyberPaste/wiki/FAQ-es) o la [documentación en línea](https://cybergems.org/es/docs/cyberpaste/FAQ).

---

<div align="center" style="background:#0D0F17; border:1px solid rgba(0,255,255,0.12); border-radius:12px; padding:28px 20px; margin-top:32px;">

### ¡Gracias por usar CyberPaste! 🎉

Creado por [**CyberGems**](https://cybergems.org/es/)

</div>
<p align="center">
  <a href="https://www.reddit.com/submit?url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberpaste%2F&title=CyberPaste%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows"><img src="https://img.shields.io/badge/Compartir_en_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Compartir en Reddit" /></a>
  &nbsp;<a href="https://twitter.com/intent/tweet?text=CyberPaste%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows&url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Compartir_en_X-1DA1F2?style=for-the-badge&logo=x&logoColor=white" alt="Compartir en X" /></a>
  &nbsp;<a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Compartir_en_Facebook-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Compartir en Facebook" /></a>
  &nbsp;<a href="mailto:?subject=CyberPaste%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows&body=CyberPaste%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows%20https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Compartir_por_Email-EA4335?style=for-the-badge&logo=gmail&logoColor=white" alt="Compartir por correo" /></a>
  &nbsp;<a href="https://t.me/share/url?url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberpaste%2F&text=CyberPaste%3A%20herramienta%20de%20escritorio%20gratuita%20y%20de%20c%C3%B3digo%20abierto%20para%20Windows"><img src="https://img.shields.io/badge/Compartir_en_Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Compartir en Telegram" /></a>
  &nbsp;<a href="https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fcybergems.org%2Fes%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Compartir_en_LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Compartir en LinkedIn" /></a>
</p>

---

## 🔗 Ver también

Más aplicaciones gratuitas, de código abierto y con la privacidad primero de [**CyberGems**](https://github.com/CyberGems):

| App | Descripción |
|:---:|---|
| 🕐&nbsp;[**CyberClock**](https://github.com/CyberGems/CyberClock#readme) | Reloj de escritorio con analógico y digital, calendario, temporizador, cronómetro y módulo de relajación. |
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | Lector RSS y Atom de alto rendimiento y local-first, creado para la velocidad, la privacidad y la lectura limpia. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Lanzador de aplicaciones de Windows con esquinas calientes, programador, monitor de sistema y terminal integrada. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | Gestor de tareas ligero y de alto rendimiento, virtualizado y nativo de NT, una potente alternativa al Administrador de Tareas. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | App de notas centrada en la privacidad con texto enriquecido, carpetas, pestañas y almacenamiento local protegido con bcrypt. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Suite de captura y anotación de pantalla con herramientas vectoriales, OCR de alta velocidad, grabación de pantalla y selector de color. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | Lanzador de bandeja de alto rendimiento con hotspots, monitoreo de sistema, gestor de procesos y una estantería con búsqueda de apps, archivos y enlaces. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Visor y editor de imágenes completo diseñado para usuarios casuales y avanzados. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | Cortafuegos de Windows fácil de usar con reglas por aplicación en tiempo real gracias al motor kernel WFP. |

➡️ **[Todas las aplicaciones en cybergems.org](https://cybergems.org/es/)**
