<p align="center">
  English · <a href="./README.es.md">Español</a>
</p>

<p align="center">
  <a href="https://cybergems.org/apps/cyberpaste/">
    <img src="https://cybergems.org/banners/cyberpaste.png" alt="A local history of everything you copy" />
  </a>
</p>

<p align="center">
  <a href="https://github.com/CyberGems/CyberPaste/releases/latest"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FCyberGems%2FCyberPaste%2Fmain%2Fpackage.json&query=%24.version&prefix=%20Download%20v&suffix=%20&style=for-the-badge&label=&labelColor=0891B2&color=0891B2" alt="Download Latest Release" /><img src="https://img.shields.io/badge/Windows_10%2F11_(64--bit)-2563EB?style=for-the-badge" alt="Windows 10/11 (64-bit)" /></a>
  &nbsp;<a href="https://github.com/CyberGems/CyberPaste/releases"><img src="https://img.shields.io/badge/All_releases-30363D?style=for-the-badge&logo=github&logoColor=white" alt="All Releases" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/License-GPL--3.0-1F2428.svg?style=flat-square&color=334155" alt="License" />&nbsp;
  <img src="https://img.shields.io/badge/Platform-Windows_10%2F11-1F2428.svg?style=flat-square&color=334155" alt="Platform" />&nbsp;
  <img src="https://img.shields.io/badge/Tauri-2.x-1F2428.svg?style=flat-square&logo=tauri&logoColor=white&color=334155" alt="Tauri" />&nbsp;
  <a href="https://github.com/CyberGems/CyberPaste/wiki"><img src="https://img.shields.io/badge/Wiki-Documentation-1F2428?style=flat-square&logo=gitbook&logoColor=white&color=334155" alt="Wiki" /></a>&nbsp;
  <a href="https://github.com/CyberGems/CyberPaste/blob/main/CHANGELOG.md"><img src="https://img.shields.io/badge/Changelog-475569?style=flat-square" alt="Changelog" /></a>
</p>

---

<div align="center">

### Recall anything you copy — text, code, images or files — from a fully local clipboard history.

</div>

<p align="center">
  <a href="https://cybergems.org/apps/cyberpaste/">
    <img src="https://cybergems.org/featured/cyberpaste-en.webp" alt="CyberPaste featured desktop preview" width="840" />
  </a>
</p>

---

## 📑 Table of Contents

- [👋 Introduction](#-introduction)
- [🖼️ Screenshots](#️-screenshots)
- [📋 Why CyberPaste?](#-why-cyberpaste)
- [✨ Key Features](#-key-features)
- [⬇️ Installation](#️-installation)
- [🧭 Using the App](#-using-the-app)
- [🛠️ Tech Stack & Architecture](#️-tech-stack--architecture)
- [⌨️ Keyboard Shortcuts](#️-keyboard-shortcuts)
- [⭐ Give CyberPaste a Star](#-give-cyberpaste-a-star)
- [❤️ Donate](#️-donate)
- [📄 License](#-license)
- [❓ FAQ](#-faq)
- [🔗 See also](#-see-also)

<details>
<summary><strong>🔗 Related links (outside this README)</strong></summary>

- 🌐 [CyberPaste on the web](https://cybergems.org/apps/cyberpaste/) — overview, download and SmartScreen guide
- 📚 [Documentation & FAQ — Wiki](https://github.com/CyberGems/CyberPaste/wiki) — troubleshooting and deep-dives
- 💾 [Releases](https://github.com/CyberGems/CyberPaste/releases) — installers, portable builds and changelog
- 🟣 [CyberGems suite](https://github.com/CyberGems) — all open-source apps

</details>

---

## 👋 Introduction

Copy something, copy three more things, and the first one is already gone. CyberPaste keeps a searchable history of everything you copy — text, code, images, links and files, with rich HTML and RTF content preserved natively — in a local SQLite database with folders, favorites, pinning and editing. Find a clip with instant search or the global hotkey, paste it straight into the app you were using, pull text out of an image with OCR, and let an optional AI provider summarize or transform a clip once you connect one. Automatic backups, configurable retention and a PIN or password lock keep it practical. Built with **Tauri 2** and **React**.

*Free and open source (GPL-3.0-only): no ads, no network analytics, no telemetry, and no cloud collection. Optional achievements and progress stay on your device.*

- **Privacy:** see [PRIVACY.md](PRIVACY.md). CyberPaste keeps clipboard content, images and settings local. Optional update checks contact GitHub, and AI actions contact your configured provider only when run. Internet servers can see your IP address.

> 🌐 The interface supports multiple languages. See [Languages and localization](https://github.com/CyberGems/CyberPaste/wiki/Languages-and-Localization) for the current list and how to switch.

---

## 🖼️ Screenshots

<p align="center">
  <img src="./docs/screenshots/main-en.png" alt="CyberPaste Full mode with clip grid, folder tabs, type filter counts and Details column" />
</p>
<p align="center"><em>Full mode with searchable clipboard grid, folders, filter chips, image previews and the integrated Details panel.</em></p>

<p align="center">
  <img src="./docs/screenshots/compact-en.png" alt="CyberPaste COMPACT mode showing high-density clipboard list and folder pills" width="620" />
</p>
<p align="center"><em>COMPACT mode (<code>Ctrl+M</code>) with a focused high-density list, inline thumbnails and folder navigation.</em></p>

See the full screenshot gallery on [cybergems.org](https://cybergems.org/apps/cyberpaste#screenshots).

---

## 📋 Why CyberPaste?

Most clipboard managers either send your data to the cloud or are too basic to be useful. CyberPaste gives you **the best of both worlds**: rich content support, optional AI assistance, and strong local-first privacy, all in a lightweight Tauri app with a sleek modern neon aesthetic. Your clipboard history stays on your machine unless you choose an AI provider or export a backup.

| Need | Solution |
|---|---|
| Recall anything you've copied | Full clipboard history with instant search and type filtering |
| Keep sensitive data private | Local-only SQLite, zero network analytics, zero telemetry, no cloud sync |
| Work with rich content | Text, code (syntax highlighting, HTML included), images (with OCR), rich text (RTF), files, URLs |
| Process clips with AI | Summarize, translate, explain code, fix grammar — works with any OpenAI-compatible provider |
| Stay organized | Folders, favorites, bulk management, dual view modes |
| Access anywhere | Global hotkey, multi-monitor aware, auto-paste injection |
| Don't lose your history | Daily JSON backups to a folder you choose, with retention and on-demand backup |

---

## ✨ Key Features

### 📋 Clipboard Engine
- **Rich Content Support** — Automatically captures formatted Text, Code (with syntax highlighting, language badges and native HTML handling), Rich Text (RTF), Images (with universal Visor inspection & OCR text extraction), URLs, and Files
- **Predictable Image Files** — Pasting a history image into Explorer creates `Clipboard_image.png`, then `Clipboard_image(01).png`, `Clipboard_image(02).png`, and so on
- **Smart Monitoring** — Detects cut operations (Ctrl+X, Shift+Delete) via global keyboard hooks, suppresses duplicate events, and includes a titlebar monitoring toggle
- **Instant Search & App Filters** — Real-time full-text search with quick filter chips (Text, Code, Images, Links, Files) and source application filtering with live database counters

### 🗂️ Organization
- **Folders** — Organize clips into custom folders with drag & drop, horizontal navigation chevrons, and safe deletion confirmation
- **Favorites & Pinning** — Pin frequently used clips that stay at the top
- **Bulk Management** — `Ctrl+Click` / `Shift+Click` for multi-select, marquee drag selection, and `Ctrl+A` to select all visible clips; marquee highlighting follows only the selected set
- **Dual View Modes** — Full Screen Mode (screen-filling multi-column grid that respects the taskbar, panoramic cards, marquee selection) or COMPACT Mode (high-density list with hover peek and horizontal folder navigation)
- **Reactive Details Panel** — Press `I` for a Full-mode layout column with live preview, clip slot, metadata, previous/next navigation, persistent text zoom, centered image zoom and pan, plus a selected-count preview for bulk selections
- **Emoji Mode & Instant Paste** — Dedicated emoji picker with the full Unicode emoji set, search in all six interface languages, category tabs, isolated search history, and multi-paste when pinned
- **Automatic History Retention** — Configurable background auto-deletion to automatically clean up older clips

### 🤖 AI Actions
- **Optional by design:** CyberPaste works without a provider or API key. AI actions run only when you choose one.
- **Smart Actions** — Summarize, translate, explain code, or fix grammar
- **Provider Support:** OpenAI, DeepSeek, Kimi, Gemini, Grok and Meta, plus any OpenAI-compatible custom endpoint such as Ollama, Groq or OpenRouter
- **Fully Customizable** — Custom prompts and action names for each AI operation

### 🔔 Notifications & Feedback
- **Smart HUD Toasts** — Corner notifications with countdown timer bars, duplicate detection, cut detection
- **Sound Effects** — Synthesized or custom sound effects for clipboard capture, duplicates, and activation

### 🔒 Privacy & Security
- **100% Local-First** — SQLite storage in WAL mode with fast indexes. No network analytics or telemetry. Optional achievements and progress remain local
- **Optional App Lock:** Hide the interface behind a PIN or password, with a recovery key, lock-on-hide and Windows session lock. This protects the UI; it does not encrypt clipboard data on disk
- **Automatic Backups:** Create one JSON backup per day while CyberPaste is running, choose the folder and retention, or back up on demand
- **Achievements & Progress:** Optional local milestones for long-term use, included in manual and automatic backups. See [the achievements guide](docs/ACHIEVEMENTS.md)
- **Privacy Exceptions** — Ignore sensitive apps (password managers, banking tools) by process name or full executable path

### 🖥️ Desktop Integration
- **Global Hotkey** — Toggle the clipboard window (default: `Ctrl+Shift+V`)
- **Multi-Display Aware**: General settings share Smart, Cursor or Caret positioning across both views; Full uses that choice to select the monitor
- **Modular Window Ecosystem** — Separate optimized windows for Main Clipboard, System Tray Menu, Multi-tab Settings, Image Viewer & OCR, and Toast Notifications
- **Animated Tray Branding** — CyberPaste and CyberGems marks brighten together on hover, with a subtle zoom on both icons
- **Auto-Paste Injection** — Paste selected clips directly into the active application

### 🎨 Customization
- **3 Themes + System:** CyberPaste, Gray and Light, plus System to follow Windows (CyberPaste when dark, Light when light); ten accent tints (Cyan, Blue, Violet, Pink, Rose, Red, Coral, Amber, Green and Silver) recolor every theme, and Silver turns Gray monochrome
- **Mica Effects** — Native Windows Mica & Mica-Alt vibrancies with custom corner radiuses
- **6 Languages + Auto:** English, Spanish, German, French, Italian and Portuguese (Brazil), fully translated, with automatic system-language detection

Wording status per language: every language covers all keys and passes the automated checks. German, French, Italian and Portuguese (Brazil) have no native reviewer on record, so treat their wording as unverified. Corrections are welcome.

---

## ⬇️ Installation

### Install (Recommended)

1. Download the latest installer or portable build from [GitHub Releases](https://github.com/CyberGems/CyberPaste/releases)
2. Run the installer or the portable executable
3. Launch CyberPaste. No other requirements needed: you do **not** need Node.js or Rust

> The NSIS installer asks for a language at startup: English, Spanish, German, French, Italian or Portuguese (Brazil). That choice affects the installer only; the app language is set in the welcome assistant or Settings. The installer also offers an unchecked **Start with Windows** option; you can change it later in Settings.

> **WinGet:** Support is planned, but `CyberGems.CyberPaste` has not yet been published in the official WinGet community source. The `winget install CyberGems.CyberPaste` command is not available yet.

### 💼 Portable Edition

The portable ZIP needs no installer. It keeps clipboard history, settings, images and backups in a `data` folder beside `CyberPaste.exe`, so the whole profile travels on a USB stick. To bring your existing history along, copy the contents of `%APPDATA%\CyberPaste` into that `data` folder before the first launch. Portable builds do not register Windows startup or install updates in-app.

### 🛡️ Windows SmartScreen

Windows may show a SmartScreen warning the first time you run the CyberPaste installer: this is an unsigned hobby app, so Windows hasn't built reputation for the file yet. This is expected; the source is public so you can inspect exactly what it does. The same can appear when launching the portable build.

To continue:

<details>
<summary><strong>See how to run the installer (step by step)</strong></summary>

Windows shows this warning for any installer without a paid code-signing certificate; it does not mean the file is unsafe. Do <strong>not</strong> click "Don't run":

1. Run the `CyberPaste_<version>_x64-setup.exe` installer. Windows may show the blue "Windows protected your PC" dialog.

![Windows SmartScreen warning](https://cybergems.org/branding/smartscreen-warning.svg)

2. Click the small **More info** link. The expanded dialog shows your installer: `CyberPaste_<version>_x64-setup.exe`.

![SmartScreen dialog after More info](https://cybergems.org/branding/smartscreen-runanyway.svg)

3. Click **Run anyway**. The installer starts normally.

You can verify the file independently: compare the SHA with the GitHub release, scan it on VirusTotal, or build from source. More details: [SmartScreen guide on the website](https://cybergems.org/download#smartscreen).

</details>

---

## 🧭 Using the App

### First launch

A new profile opens a three-step welcome guide. Existing profiles open their history as usual.

1. **Welcome:** choose the language for the app and the example clips, then select a theme and accent. Changes apply immediately.
2. **View and sample clips:** choose COMPACT or Full with the schematic previews, and decide whether to include five example clips. Examples are enabled by default.
3. **Ready:** review the global shortcut and try copying the practice phrase.

![Welcome guide: schematic view previews and sample clips](./docs/screenshots/onboarding-appearance-en.png)

Clipboard capture starts when you finish, skip, or close the welcome guide, with the clipboard window unpinned. Skipping or closing still saves the language, theme and view choices you already made; sample clips are only added when you choose **Get started** with the option enabled.

To revisit it, use **Settings → General → Welcome guide → Show welcome guide**. Reopening the guide preserves your history and does not add examples again. See the [illustrated getting-started guide](https://github.com/CyberGems/CyberPaste/wiki/How-Do-You-Use#first-launch) for all three steps.

### Everyday use

CyberPaste records everything you copy and keeps it on your PC: no account, no cloud.

1. Copy anything as usual; CyberPaste saves it automatically.
2. Press `Ctrl+Shift+V` to open your clipboard history.
3. Search or scroll to the clip you need, then click to paste it back.

Use `Ctrl+M` to switch between Full and COMPACT view, and organise clips into folders and favourites. You can customize the global shortcut in Settings. In Full mode, press `I` to open the integrated details column; it stays open after deletion and remembers its visibility and text zoom.

New profiles start with Details open. By default, reopening CyberPaste clears the previous search and returns to the configured view and folder; change **Reset view on paste** in Settings to keep your browsing context.

See [How Do You Use CyberPaste?](https://github.com/CyberGems/CyberPaste/wiki/How-Do-You-Use) for everyday examples and the full guides.

---

## 🛠️ Tech Stack & Architecture


### System Requirements

| Requirement | Minimum |
|---|---|
| **Operating system** | Windows 10 (64-bit) or later |
| **Architecture** | x64 |
| **Processor** | Dual-core 1 GHz or equivalent |
| **Memory** | 2 GB |
| **Disk space** | ~50 MB |
| **Runtime** | WebView2 Evergreen Runtime (installer bootstraps it; portable needs it present) |
| **Privileges** | Standard user |

- **Platform:** Windows 10 / 11
- **Backend:** Rust + Tauri 2.x
- **Frontend:** React 18 + TypeScript + Tailwind CSS
- **Database:** SQLite (WAL mode)
- **Package Manager:** npm

```
CyberPaste/
├── src-tauri/               Rust backend & Tauri configuration
│   ├── src/
│   │   ├── main.rs          Entry point
│   │   ├── lib.rs           App initialization, shortcuts & window managers
│   │   ├── commands.rs      IPC command handlers & toasts
│   │   ├── clipboard.rs     Clipboard monitoring & capture engine
│   │   ├── database.rs      SQLite schema & persistence
│   │   ├── models.rs        Data structures & settings definitions
│   │   ├── ai.rs            AI integration (OpenAI-compatible API)
│   │   ├── highlight.rs     Syntax highlighting
│   │   ├── ocr.rs           OCR text extraction
│   │   └── settings_manager.rs
│   ├── Cargo.toml
│   └── tauri.conf.json
├── frontend/                React + TypeScript frontend
│   ├── src/
│   │   ├── components/      UI components (ClipCard, ClipList, ControlBar, Modals)
│   │   ├── windows/         Dedicated window views (Toast, Viewer, About, TrayMenu)
│   │   ├── hooks/           Custom React hooks (theme, language, keyboard)
│   │   ├── i18n/            Internationalization (6 languages + automatic detection)
│   │   ├── types/           TypeScript definitions
│   │   ├── utils/           Helper utilities
│   │   └── App.tsx          Main window application
│   └── package.json
└── README.md
```

### Building from Source (Developers)

Only needed if you want to work on CyberPaste or build it yourself; regular users can skip this section.

#### Development

**Prerequisites:** Node.js 20.19+, npm, and a current stable Rust toolchain (CI uses `dtolnay/rust-toolchain@stable`).

```bash
npm install
npm run tauri dev
```

#### Build

```bash
npm run tauri build
```

### 🌍 Help translate

Found a wording issue or a better translation? Open a pull request against one language catalog in this repository. Change only the translated value, keep one language per pull request, and run the localization check before submitting. See the [translation guide](https://cybergems.org/translations/) or the [catalog path and check command](https://github.com/CyberGems/CyberPaste/wiki/Languages-and-Localization).

### 🤝 Contributing

Contributions are welcome. Please open an issue describing the change before starting large work, and submit pull requests against the main branch.

### 🙏 Acknowledgments

Originally forked from [PastePaw](https://github.com/XueshiQiao/PastePaw) by [XueshiQiao](https://github.com/XueshiQiao). CyberPaste has since been extensively rewritten and expanded by [CyberGems](https://cybergems.org/).

This project also builds on open-source components including Tauri, React, SQLite, and Rust, thanks to their authors and maintainers.

---

## ⌨️ Keyboard Shortcuts

Open the in-app shortcuts sheet with `Ctrl+/`, from **More → Help → Keyboard shortcuts**, or from the tray Help menu. It groups every shortcut by context and includes a search field.

### Global

| Key | Action |
|---|---|
| `Ctrl+Shift+V` | Toggle clipboard window (customizable) |
| `Ctrl+M` | Toggle Full / COMPACT view mode (customizable) |

### Window

| Key | Action |
|---|---|
| `F1` | About |
| `Alt+M` | More |
| `Alt+F4` | Exit |
| `Win+Up` | Maximize |
| `Win+Down` | Restore or minimize |

### Navigation

| Key | Action |
|---|---|
| `↑` `↓` | Navigate clips (list direction) |
| `←` `→` | Move between cards (Full Screen mode) or switch folders (COMPACT mode) |
| `Ctrl+←` / `Ctrl+→` | Switch folders in both modes; in COMPACT, Left/Right alone also switch folders. |
| `Enter` | Paste selected clip (with auto-paste injection) |
| `Ctrl+C` | Copy selected clip to clipboard (no paste) |
| `Ctrl+Enter` | Copy selected clip as plain text (no paste) |
| `Shift+Enter` | Open full-screen preview of selected clip |
| `PageUp` / `PageDown` / `Home` / `End` | Extended navigation with auto-scroll |

### Actions

| Key | Action |
|---|---|
| `Space` | Open the selected clip's action menu (arrows + Enter to choose) |
| `I` | Toggle the integrated Full-mode clip details panel |
| `Alt+P` | Pin / unpin selected clip |
| `Ctrl+P` | Pin / unpin the window (keep it open) |
| `Alt+L` | Lock the app now (when App Lock is enabled) |
| `Ctrl+K` | Pause / resume clipboard monitoring |
| `Ctrl+Z` | Undo delete |
| `Ctrl+F` | Focus search input |
| `Ctrl+H` | Full: reveal search and toggle history; COMPACT: toggle history. |
| `Ctrl+A` | Select all visible clips (bulk mode) |
| `Ctrl+1` … `Ctrl+9` | Paste clip #N directly (COMPACT mode) |
| `Shift+F10` / Context Menu key | Open the selected clip's context menu |
| `Delete` | Delete selected item |
| `Escape` | Clear search / close modal or window |
| `Ctrl+Wheel` | Adjust grid zoom in Full Screen mode (0.6x – 1.75x) or row density in COMPACT mode (Small / Medium / Large); details previews use their own zoom controls |
| `Ctrl+↑` / `Ctrl+↓` | Increase / decrease the Full-mode grid zoom by 10 percentage points (60%–175%) |

> **Grid zoom:** `Ctrl+↑` and `Ctrl+↓` work outside editable fields in Full mode. The zoom buttons also show these shortcuts; the center percentage button resets the grid to 100%.

> **Search history:** Focusing an empty search field in Full or COMPACT mode automatically opens recent searches below the field.

### Editor

| Key | Action |
|---|---|
| `Tab` | Insert 2 spaces |
| `Ctrl+S` / `Ctrl+Enter` | Save |
| `Escape` | Cancel |

---

## ⭐ Give CyberPaste a Star

Enjoying **CyberPaste**? Leave a ⭐ on GitHub to support development and help others find it.

<p align="center">
  <a href="https://github.com/CyberGems/CyberPaste">
    <img src="https://cybergems.org/media/star/cyberpaste-star-en.gif" alt="Give CyberPaste a Star on GitHub" width="680" />
  </a>
</p>

---

## ❤️ Donate

**CyberPaste** is 100% free and open source. If it helps you, please consider [donating](https://cybergems.org/donate) or [starring the repo on GitHub](https://github.com/CyberGems/CyberPaste) to support continued development. [Read the full story](https://cybergems.org/about/) behind the project. Thank you! 🙏

<p align="center">
  <a href="https://github.com/sponsors/CyberGems"><img src="https://img.shields.io/badge/Sponsor-GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor CyberGems on GitHub" /></a>
</p>

<p align="center">
  <a href="https://www.paypal.com/donate/?hosted_button_id=M4PY3UPJA5Y6Q"><img src="https://img.shields.io/badge/Donate-PayPal-0070BA?style=for-the-badge&logo=paypal" alt="Donate via PayPal" /></a>
</p>

<p align="center">
  <a href="https://ko-fi.com/cybergems"><img src="https://img.shields.io/badge/Support_me_on_Ko--fi-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support me on Ko-fi" /></a>
</p>

<p align="center">
  <a href="https://buymeacoffee.com/cybergems"><img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-FFDD00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee" /></a>
</p>

<div align="center">

<details>
<summary><b>Crypto donations (BTC, ETH, USDT, LTC, DOGE) — click to view addresses</b></summary>

| Asset | Address | QR |
|---|---|---|
| **<img src="assets/donate/btc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;BTC** | <pre><code>bc1q5mxzz05nmvsheqzx7970euswta3fksxzcfzag4</code></pre> | <img src="assets/donate/qr-btc.png" width="90" height="90" alt="BTC QR" /> |
| **<img src="assets/donate/eth.svg" width="18" height="18" alt="" />&nbsp;&nbsp;ETH** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="ETH QR" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (ERC20 / BEP20)** | <pre><code>0x79b703Ec0f77493679Fcd280aF3b983E20c580B8</code></pre> | <img src="assets/donate/qr-eth.png" width="90" height="90" alt="USDT QR" /> |
| **<img src="assets/donate/usdt.svg" width="18" height="18" alt="" />&nbsp;&nbsp;USDT (TRC20)** | <pre><code>TSVbSk1HSyZ1NprCnAYiw56ECwXgH887mD</code></pre> | <img src="assets/donate/qr-usdt-tron.png" width="90" height="90" alt="USDT TRC20 QR" /> |
| **<img src="assets/donate/ltc.svg" width="18" height="18" alt="" />&nbsp;&nbsp;LTC** | <pre><code>LWGnEHgcFCE2BRkzLnsdPDD8Y8ZeDK577X</code></pre> | <img src="assets/donate/qr-ltc.png" width="90" height="90" alt="LTC QR" /> |
| **<img src="assets/donate/doge.svg" width="18" height="18" alt="" />&nbsp;&nbsp;DOGE** | <pre><code>DRJ8XKP6PiSZ2amMWDeBawkfD2Sy2WTBsy</code></pre> | <img src="assets/donate/qr-doge.png" width="90" height="90" alt="DOGE QR" /> |

> ⚠️ Send only the selected asset on the indicated network. Using the wrong network will result in permanent loss of funds.

</details>

</div>

---

## 📄 License

CyberPaste is distributed under the terms of the GNU General Public License v3.0. See [`LICENSE`](LICENSE) for the full license text.

This project uses AI coding assistants. See [AI disclosure](AI-DISCLOSURE.md).

Copyright (C) 2026 CyberGems

---

## ❓ FAQ

For frequently asked questions, troubleshooting guides, and detailed configuration instructions, visit the [FAQ](https://github.com/CyberGems/CyberPaste/wiki/FAQ) or the [online documentation](https://cybergems.org/docs/cyberpaste/FAQ).

---

<div align="center" style="background:#0D0F17; border:1px solid rgba(0,255,255,0.12); border-radius:12px; padding:28px 20px; margin-top:32px;">

### Thanks for using CyberPaste! 🎉

Made by [**CyberGems**](https://cybergems.org)

</div>
<p align="center">
  <a href="https://www.reddit.com/submit?url=https%3A%2F%2Fcybergems.org%2Fapps%2Fcyberpaste%2F&title=CyberPaste%3A%20free%20%26%20open-source%20desktop%20tool%20for%20Windows"><img src="https://img.shields.io/badge/Share_on_Reddit-FF4500?style=for-the-badge&logo=reddit&logoColor=white" alt="Share on Reddit" /></a>
  &nbsp;<a href="https://twitter.com/intent/tweet?text=CyberPaste%3A%20free%20%26%20open-source%20desktop%20tool%20for%20Windows&url=https%3A%2F%2Fcybergems.org%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Share_on_X-1DA1F2?style=for-the-badge&logo=x&logoColor=white" alt="Share on X" /></a>
  &nbsp;<a href="https://www.facebook.com/sharer/sharer.php?u=https%3A%2F%2Fcybergems.org%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Share_on_Facebook-1877F2?style=for-the-badge&logo=facebook&logoColor=white" alt="Share on Facebook" /></a>
  &nbsp;<a href="mailto:?subject=CyberPaste%3A%20free%20%26%20open-source%20desktop%20tool%20for%20Windows&body=CyberPaste%3A%20free%20%26%20open-source%20desktop%20tool%20for%20Windows%20https%3A%2F%2Fcybergems.org%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Share_by_Email-EA4335?style=for-the-badge&logo=gmail&logoColor=white" alt="Share by Email" /></a>
  &nbsp;<a href="https://t.me/share/url?url=https%3A%2F%2Fcybergems.org%2Fapps%2Fcyberpaste%2F&text=CyberPaste%3A%20free%20%26%20open-source%20desktop%20tool%20for%20Windows"><img src="https://img.shields.io/badge/Share_on_Telegram-26A5E4?style=for-the-badge&logo=telegram&logoColor=white" alt="Share on Telegram" /></a>
  &nbsp;<a href="https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fcybergems.org%2Fapps%2Fcyberpaste%2F"><img src="https://img.shields.io/badge/Share_on_LinkedIn-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white" alt="Share on LinkedIn" /></a>
</p>

---

## 🔗 See also

More free, open-source, privacy-first apps from [**CyberGems**](https://github.com/CyberGems):

| App | Description |
|:---:|---|
| 🕐&nbsp;[**CyberClock**](https://github.com/CyberGems/CyberClock#readme) | Desktop clock with analog & digital display, calendar, timer, stopwatch and relaxation module. |
| 📢&nbsp;[**CyberFeeds**](https://github.com/CyberGems/CyberFeeds#readme) | High-performance, local-first RSS and Atom reader built for speed, privacy and clean reading. |
| 🚀&nbsp;[**CyberLauncher**](https://github.com/CyberGems/CyberLauncher#readme) | Windows application launcher with hot corners, scheduler, system monitor and integrated terminal. |
| 💻&nbsp;[**CyberManager**](https://github.com/CyberGems/CyberManager#readme) | Lightweight, high-performance task manager, virtualized and NT-native, a powerful Task Manager alternative. |
| 📝&nbsp;[**CyberNotes**](https://github.com/CyberGems/CyberNotes#readme) | Privacy-focused note-taking app with rich text, folders, tabs and bcrypt-protected local storage. |
| 📸&nbsp;[**CyberSnap**](https://github.com/CyberGems/CyberSnap#readme) | Screen capture and annotation suite with vector tools, high-speed OCR, screen recording and color picker. |
| ⭐&nbsp;[**CyberTray**](https://github.com/CyberGems/CyberTray#readme) | High-performance tray launcher with hotspots, system monitoring, process manager and a searchable shelf for apps, files and links. |
| 💫&nbsp;[**CyberViewer**](https://github.com/CyberGems/CyberViewer#readme) | Full-featured image viewer and editor engineered for casual and power users. |
| 🛡️&nbsp;[**CyberWall**](https://github.com/CyberGems/CyberWall#readme) | User-friendly Windows firewall with real-time per-app rules powered by the WFP kernel engine. |

➡️ **[Browse all apps at cybergems.org](https://cybergems.org)**
