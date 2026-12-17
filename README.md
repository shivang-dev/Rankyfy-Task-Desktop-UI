# Rankyfy Task (desktop)

Team chat for Rankyfy agencies on Windows, macOS and Linux. Built with Tauri 2, React 19 and Tailwind 4.

People sign in with their Rankyfy email and password. They then get the same chat as the agency web app:

- a conversation for each project they are on, and direct messages with anyone on those projects
- threads, @mentions (and @everyone in a project), linked tasks, and who has seen each message
- unsent messages kept as drafts for each chat and thread, on this computer
- a note only the sender sees when they mention someone outside the chat, with a button to add them to the project for those who may
- a task picker with filters, grouped by project; in a direct message it can add the other person to a task or project first
- chat history by day, in each person's own time zone
- the same permissions in chat as the web app, kept in `src/lib/permissions.ts`; the server checks each again
- edit (with history), unsend, remove for everyone (the owner, or the project's lead), and delete for me
- AI summaries for the owner, team leads, managers, and roles granted Chat Summaries
- unread counts in the list, the window title and the dock or taskbar badge
- a bell with task alerts: new, due, overdue and waiting tasks, and "Needs your attention" when no manager opened one in time. They arrive live over gRPC
- a sound, a voice and a shake of the window for new alerts, each with its own switch in Settings
- the workspace's task alert rules in Settings, for the Root User only
- who to ask, with their email, when the plan or a permission stops someone: Team Leader, then management, then the Account Owner
- notifications for messages and alerts that arrive while the app is in the background; muted conversations only notify for a mention
- stays in the tray when its window is closed, while signed in (Settings can turn this and notifications off); quit from the tray icon

## Develop

```sh
npm install
npm run tauri dev
```

## Release build

```sh
npm run tauri build
```

No keys or config files are needed. Every API call goes through the `api` command in `src-tauri/src/lib.rs`, and live notifications come over one gRPC-Web stream in `src-tauri/src/live.rs`. Its messages are written by hand there and must match `protobuf/agency.proto` in the backend. Both send the fixed origin `tauri://localhost`, and the server trusts this origin through `CORS_ORIGINS`, the same way it trusts the browser extensions. The origin is the same in dev and release, on every OS, and whatever port the UI runs on. Nothing secret ships inside the app.

The API address defaults to `https://api.rankyfy.com`. To build against another one, such as staging, set `RANKYFY_API_TARGET` (see `.env.example`).

Build each OS on that OS (or in CI): `.msi`/`.exe` on Windows, `.dmg`/`.app` on macOS, `.deb`/`.rpm`/`.AppImage` on Linux.

### Installers

| OS | Installer | Where it is built |
|---|---|---|
| Ubuntu, Debian | `Rankyfy Task_<version>_amd64.deb` | Linux: `npm run tauri build -- --bundles deb,rpm,appimage` |
| Fedora, RHEL | `Rankyfy Task-<version>-1.x86_64.rpm` | same |
| Any Linux | `Rankyfy Task_<version>_amd64.AppImage` | same |
| Windows | `.msi` and `-setup.exe` | GitHub Actions, `windows` job |
| macOS (Apple silicon and Intel) | `.dmg` | GitHub Actions, `macos` job |

The Linux files land in `src-tauri/target/release/bundle/{deb,rpm,appimage}/`.

`.github/workflows/installers.yml` builds all of them on GitHub's Windows, macOS and Linux machines. Run it from the Actions tab with "Run workflow", or push a tag like `v0.1.5`. The run installs and opens the app on Windows, and opens it on macOS, before it offers the files. Each OS's installers appear on the run page as an artifact to download.

Install on Linux:

```sh
sudo apt install ./"Rankyfy Task_0.1.5_amd64.deb"       # Ubuntu, Debian
sudo dnf install ./"Rankyfy Task-0.1.5-1.x86_64.rpm"     # Fedora, RHEL
chmod +x "Rankyfy Task_0.1.5_amd64.AppImage" && ./"Rankyfy Task_0.1.5_amd64.AppImage"
```

The installers are not code-signed yet. Windows SmartScreen shows "Windows protected your PC": choose More info, then Run anyway. macOS says the app "cannot be opened": right-click it in Applications and choose Open, or run `xattr -dr com.apple.quarantine "/Applications/Rankyfy Task.app"`. Signing needs a Windows code-signing certificate and an Apple Developer ID.

To ship a new version, raise `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json` first.

## Icons

`src-tauri/icons` is generated from the Rankyfy bolt mark with `npx tauri icon <1024px png>`. To redo it from a sharper original, run that command again.
