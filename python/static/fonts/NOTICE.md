# Fonts

The interface ships self-hosted webfonts so no request leaves the browser for a
font CDN.

| File | Family | Source | License |
|---|---|---|---|
| `space-grotesk-latin.woff2` | Space Grotesk (variable) | google/fonts `ofl/spacegrotesk` | SIL Open Font License 1.1 (`OFL-spacegrotesk.txt`) |
| `jetbrains-mono-latin.woff2` | JetBrains Mono (variable) | google/fonts `ofl/jetbrainsmono` | SIL Open Font License 1.1 (`OFL-jetbrainsmono.txt`) |
| `noto-sans-sc-ui.woff2` | Noto Sans SC (variable, subset) | google/fonts `ofl/notosanssc` | SIL Open Font License 1.1 (`OFL-notosanssc.txt`) |

`noto-sans-sc-ui.woff2` is a build-time subset containing only the Chinese
characters the interface uses, generated through the Google Fonts `text=`
subsetting API; characters outside that set fall back to the system CJK font.
