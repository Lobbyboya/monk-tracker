![The Monk Tracker dashboard with the demo profile](docs/painel.png)

# Monk Tracker

**Monk Mode**

A habit tracker and personal organizer for Linux. The Rust executable creates the GTK window and handles saving. WebKitGTK renders HTML, CSS and JavaScript embedded in the binary. The dashboard and file imports work offline. Connections to external services are optional.

The interface is only available in Brazilian Portuguese. This README gives the labels as they appear on screen, with a translation in parentheses.

## Getting started

The first time you open the app, it shows Sofia's routine, a demo profile. In **Ajustes → Usar meu perfil** (Settings → Use my profile), type your name to start with empty records. **Ver demonstração** (View demo) goes back to the examples without deleting your personal data. On narrow screens, use the grid button next to the menu.

- **Hábitos** (Habits). Click the circle to advance one unit. Clicking after the habit is complete removes one unit. Use **Ver tudo** (View all) to edit, check streaks, change the date or mark a previous day. The dashboard shows up to seven habits.
- **Humor** (Mood). Drag the bar or use the arrow keys to record the day. Click a date to see the history and add notes.
- **Tarefas** (Tasks) and **Agenda** (Calendar). The **Hoje** (Today) filter includes overdue tasks. **Todas** (All) also includes future ones. Click the name to edit and the circle to complete. Select a day in the calendar to schedule a block.
- **Finanças** (Finances). Record expenses in Brazilian reais, browse the months and set the budget. Categories have their own targets.
- **Metas** (Goals) and **Entretenimento** (Entertainment). Track goals, next actions, books, series and movies.
- **Saúde** (Health), **Fitness** and **Nutrição** (Nutrition). Record steps, sleep, workouts and meals by hand.
- **Casa** (Home), **Diário** (Journal), **Estudos** (Studies) and **Carreira** (Career). Keep household tasks, journal entries, study sessions and professional goals.

The home screen was rebuilt from a reference image. The illustrations are vector graphics, and the sections that did not appear in the image were interpreted from the visible names and controls. The greeting and the cards use local time and the same count of the day's pending items. The theme is light and cannot be changed.

## Home screen

In **Ajustes → Tela inicial** (Settings → Home screen), choose **Completo** (Full) to see all the cards or **Foco** (Focus) to limit the dashboard to the day's summary, habits, tasks and calendar. The quick shortcuts are available in both. The choice applies only to the current profile, and all sections stay in the menu.

## Integrations

Open **Ajustes** (Settings) in your personal profile. The app shows the setup steps and opens the providers' pages in the browser. To connect accounts, install `secret-tool` (the `libsecret` package on Arch) and use a keyring compatible with Secret Service.

- **Google Calendar** (**Google Agenda** in the app): go to **Agenda → Conectar** (Calendar → Connect), enable the API in [Google Cloud](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com), create an OAuth client for a desktop app, select the JSON and authorize the account. The app reads the primary calendar. See the [calendar guide](docs/google.md).
- **Goodreads**: download the CSV from [Export Library](https://www.goodreads.com/review/import), select the file in the app and review the books. To update, import a new CSV. Page progress is tracked locally.
- **Trakt**: in **Vincular conta** (Link account), create the app in [My Apps](https://developer.trakt.tv/apps), enter the Client ID and authorize with the code. Use **Atualizar do Trakt** (Update from Trakt) to fetch movies and series from your watchlist and history. You can also import a JSON list with `movie` or `show` objects and `ids.trakt` identifiers.

Review the titles before importing. A new import recognizes the same external identifier, keeps the highest progress and does not send changes to the services. **Ctrl + Z** undoes the import in the current session.

Monk Tracker uses Trakt but is not endorsed or certified by Trakt.

## Shortcuts

| Keys | Action |
| --- | --- |
| Ctrl + H | New habit |
| Ctrl + N | New task |
| Ctrl + D | Journal entry |
| Ctrl + Z and Ctrl + Shift + Z | Undo and redo in the current session |
| Esc | Close the dialog or go back to the home screen |
| ? or F1 | Shortcuts |
| Ctrl + Q or Ctrl + W | Quit |

## Local data

Monk Tracker is compatible with data from Ritmo, its former name, and keeps saving changes in the same format to `$XDG_DATA_HOME/ritmo/dados.json` or, by default, `~/.local/share/ritmo/dados.json`. Both profiles are in the same file, in plain text. Each write is validated and atomically replaces the previous one. To make a backup, close the app and copy that file. Run `monk-tracker check` with the app closed to validate the structure of the profiles.

## Build and install

Use stable Rust with Cargo, GTK 3, WebKitGTK 4.1 and an emoji font. On Arch, the runtime packages are `gtk3`, `webkit2gtk-4.1` and `noto-fonts-emoji`. To build, you also need `base-devel` and `rust` or rustup. To run the tests off screen, install `xorg-server-xvfb`.

```sh
cargo build --release --locked
bin/test
bin/install-local
```

The installer copies the binary to `~/.local/bin/monk-tracker`, along with the icon and menu entry for your user. The test suite uses a temporary data folder and goes through the app's sections in WebKitGTK itself. Without Xvfb, it briefly opens the test window on the desktop.

The Manrope and Instrument Serif fonts and the Lucide icons are bundled in `ui/vendor`, with their licenses.

## Edit the dashboards with OpenUI

The files [full.openui](tools/openui/full.openui) and [focus.openui](tools/openui/focus.openui) define how the cards are arranged, in [OpenUI Lang](https://github.com/thesysdev/openui). The [local compiler](tools/openui/compile.mjs) uses `@openuidev/lang-core` and Zod to define the component library and convert the two dashboards into calls to the app's interactive cards. Profile data only comes in when WebKitGTK draws the screen.

The generated file [home.generated.js](ui/home.generated.js) is included with the code. This lets you build with Cargo and run offline, without Node, a Thesys account or an API key. To change the dashboards, use Node and pnpm and include the generated file in the same commit.

```sh
pnpm --dir tools/openui install --frozen-lockfile --ignore-scripts
pnpm --dir tools/openui run build
pnpm --dir tools/openui run check
bin/test
```

## Web version

The next version runs in the browser, in TypeScript with Supabase, and is being built in `web/` and `supabase/`. The Rust app is still the version in use.

- `web/src/core/legacy.ts` converts `dados.json` into database rows and back, and lists everything it had to adjust or skip.
- `supabase/migrations/` holds the tables, the per-user permissions and the transactional functions.

```sh
pnpm install
pnpm typecheck
pnpm test
```

The tests start a temporary Postgres and PostgREST in Docker.

### New tab extension

With `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `web/.env.local`, run `bin/install-extension`. In `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the folder the command prints. To update, run the command again and click reload on the extension's card.
