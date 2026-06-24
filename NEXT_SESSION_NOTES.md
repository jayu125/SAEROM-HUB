# Next Session Notes

## Project State

- Project path: `C:\Users\taein\Desktop\Code\saerom\chromebook-main-site`
- Current structure is frontend-only.
- `public/index.html` is now the only HTML entry file.
- `settings.html`, `admin.html`, and `onboarding.html` were removed.
- SPA routing is hash-based:
  - Main: `#/`
  - Settings: `#/settings`
  - Admin: `#/admin`
  - Onboarding: `#/onboarding`
- Runtime backend dependencies were replaced by local frontend storage through `public/js/gas-shim.js`.
- Recommended local run:
  - From `public`: `python -m http.server 8000`
  - Open `http://127.0.0.1:8000`

## Git / GitHub

- Git was initialized locally after an empty or broken `.git` directory blocked normal status.
- Current state:
  - No commits yet.
  - No remote is configured.
  - GitHub repository URL provided by user: `https://github.com/jayu125/SAEROM-HUB.git`
- Suggested first publish steps:
  ```powershell
  git branch -M main
  git add public NEXT_SESSION_NOTES.md
  git commit -m "Migrate to frontend-only SPA"
  git remote add origin https://github.com/jayu125/SAEROM-HUB.git
  git push -u origin main
  git tag stable-frontend-spa
  git push origin stable-frontend-spa
  ```

## Important Behavior Decisions

- General view may use responsive visual reflow for narrow viewports.
- Layout edit mode must never save responsive reflow coordinates.
- Layout edit mode now uses canonical saved coordinates only.
- If the viewport is too narrow, edit mode expands the canvas and allows horizontal scrolling instead of clamping/saving wrapped positions.
- Page count and layout save had a bug where page 2 placements were saved/rendered on page 1. This was fixed by preserving `desktopPageCount` with layout updates and recalculating drop target on pointerup.
- Same-cell drag snap was fixed by forcing position rewrite after a drop.

## UI Changes Already Made

- Single HTML SPA consolidation.
- Taskbar no longer wraps on narrow viewports; it scrolls horizontally.
- Widget resize handles were simplified:
  - visible handle is white, pill-shaped
  - current visible size: horizontal `45px x 6px`, vertical `6px x 45px`
  - hit area remains larger for usability
- Selection glow/border was reduced by about half.
- Edit mode wiggle animation was restored.
- Edit enter/exit transitions were added so app positions move more smoothly.
- Grid snap transition in edit mode was slowed to `360ms`.
- Delete area highlighting:
  - uses rectangular zones instead of clip-path
  - fades in/out
  - header area is treated as delete area
- Toast logic was centralized:
  - normal toast duration: `2800ms`
  - error toast duration: `4000ms`
  - external `setTimeout(hideHint)` calls were removed to avoid older timers hiding newer messages.

## Debug / Diagnostics

- Layout debug logs were added in `main.js` and `gas-shim.js`.
- They are enabled by default unless:
  ```js
  window.DEBUG_LAYOUT = false
  ```
- Console filters:
  - `[layout]`
  - `[layout-store]`

## Known Pending Work

- Background editor UX improvement:
  - User wants a more user-friendly crop interaction, similar in spirit to widget resize.
  - Desired direction: show the original image and adjust a frame/viewport more directly.
  - Also requested: when pressing the background editor apply/save button, show a loading animation/state until save/apply completes and the widget closes.
- This work was not completed yet.

## Notes For Future Work

- Be careful with PowerShell output encoding. Some Korean text appears mojibake in terminal output, even when browser/file behavior is separate.
- When patching files with Korean comments/text, prefer matching ASCII identifiers or code lines.
- Avoid using responsive display coordinates (`displayCol`, `displayRow`, `displayPage`) as saved layout coordinates.
- Backup directory previously referenced by user must not be modified:
  `C:\Users\taein\Desktop\Code\past\chromebook-main-site 백업\public`
