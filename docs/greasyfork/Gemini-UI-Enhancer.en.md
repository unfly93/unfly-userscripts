# Gemini UI Enhancer: Turn Navigator, Usage Bar & Code Collapse (v1.7.10-gb)

An all-in-one UI enhancement userscript for Google Gemini (`https://gemini.google.com/*`), focused on long-conversation navigation, organization, and reading comfort.

## Features

- **Local Sidebar Folders & Resizable Sidebar**: Create local folders in the sidebar, drag or click to organize chats, filter views by folder, back up/restore via JSON, and resize the sidebar width.
- **Adaptive Turn Dial**:
  - Automatically docks beside the conversation column (left or right side toggle) with narrow-viewport gutter protection and wide-screen alignment.
  - Built-in **in-chat search**, **batch/full history loading**, and **Markdown (`.md`) / plain text (`.txt`) export**.
- **Widescreen & UI Settings Panel**:
  - Multiple widescreen presets (including `1160px` / `Full`) and text/code auto-wrap.
  - **Code block auto-folding**, **long prompt folding**, **tool confirmation card auto-folding**, **quick composer clear**, and **L3 long-chat slimming**.
  - **`Ctrl+Enter` send** (with IME composition awareness) and **anti-auto-scroll guard** during streaming responses.
- **GraphQL Usage Monitor**: Displays usage limits and reset timers in the sidebar footer using direct GraphQL queries with a locked background-tab fallback.
- **Gemini Bridge Compatibility**: Safely ignores and avoids interfering with Gemini Bridge overlays, `GB_FILES_V1` file card blocks, and hijacked confirmation cards.

## Menu Commands

- Sync usage now / Re-probe usage RPC
- Open UI settings panel
- Export conversation as Markdown (`.md`) or TXT (`.txt`)
- Toggle dial side (left / right)
- Toggle top-right buttons visibility
- Clear usage cache / Reset sidebar width
- Inspect usage DOM (on `/usage` pages)

## Requirements

- Target site: `https://gemini.google.com/*`
- Recommended manager: Tampermonkey or Violentmonkey.

## Permissions & Privacy

- `unsafeWindow`: Reads page runtime context for GraphQL usage queries and scroll guarding.
- `GM_addStyle`: Injects layout and light/dark theme CSS.
- `GM_getValue` / `GM_setValue` / `GM_addValueChangeListener`: Stores folders, UI preferences, usage cache, and multi-tab sync lock locally.
- `GM_registerMenuCommand`: Adds quick-action commands under the userscript icon.
- `GM_openInTab` / `window.close`: Fallback background `/usage` tab sync when direct GraphQL fails.
- `GM_xmlhttpRequest` (`@connect google.com`, `googleusercontent.com`): Official Google domain requests only.

**Privacy**: All folders, settings, and caches stay strictly in local browser storage. No data is sent to any third-party server.

## Changelog

### v1.7.10-gb
- Fixed right-side turn dial overlapping the composer (`data-gfix-dial-gutter` right padding `36px → 46px`, left `34px → 40px`, plus 24px hysteresis to prevent jitter).
- Raised wide composer cap when Gemini Bridge is present (`960px → 1160px`).
- Extended `isGbFilesCodeBlock` to detect `GB_FILES_V1` blocks inside CodeMirror / wrapper `div`s.
- Prevented `syncL3TurnFolding` from collapsing turns containing active Bridge-hijacked confirmation cards.
- Hardened `pointerDownOnScroller` and `folderPointerDown` cleanup on `blur`, `pointercancel`, `contextmenu`, and `dragend`.
- Wrapped `loadConversationHistory` in `try/finally` with early route-change return; improved Markdown inline code backtick & link escaping.
- Guarded `LOCK_KEY` release by ownership and extended staleness window to `22s`.
- Guarded unchanged root CSS variable writes in `runAllUIPatches`, skipped hidden/off-chat timer ticks, and fixed light-theme usage label colors.
- Deduplicated superseded CSS blocks (`[data-gfix-fab-toast="1"]`, `#gfix-float-collapse`, `#gfix-done-toast.is-persistent`, `#gfix-usage-bar.gfix-compact`).
- Fixed `patchConfirmationCardsCollapse` to aggregate multi-card state per response and avoid folding during `data-gb-hijacked="clicking"`.
- Normalized folder chat URLs in `addChatToFolder`, `toggleChatInFolder`, and `navigateToFolderChat` via `normalizeChatUrlPath` while preserving the active `/u/N/` account prefix.
- Updated `@license` to `GPL-3.0-or-later`.

## Source & Feedback

- Repository: https://github.com/unfly93/unfly-userscripts
- Issues: https://github.com/unfly93/unfly-userscripts/issues
- License: `GPL-3.0-or-later`
