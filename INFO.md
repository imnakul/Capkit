## Tech stack

- Workspace: pnpm 11.14.0, TypeScript, strict mode
- Desktop: Tauri 2.11, Rust 2024, React 19, Vite 8, Tailwind CSS 4, Zod 4, Rough.js 4.6 (generator only, for sketchy strokes), webview2-com 0.38.2 + windows-core 0.61 (camera permission only, pinned to versions already in the tree)
- Landing page: Next.js 16.2 App Router, React 19, TypeScript 5, Tailwind CSS 4, Framer Motion 12
- Tooling: ESLint 9, Vitest 4, Testing Library, Cargo
- Targets: Windows 11 supported; macOS, Ubuntu, and Fedora provisional
- CI: `ci.yml` on every PR to master; `release.yml` publishes a GitHub Release when the version changes on master
