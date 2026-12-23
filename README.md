<div align="center">

# Project Manager

**A private, local-first task and project manager for one person.**<br>
Plan the day, weigh what matters, and see how far along it really is.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.webp">
  <img src="docs/media/hero-light.webp" width="920" alt="The Today page on a desktop with the same day on a phone in front of it. The day stands at 41 percent, drawn on a ruler of ticks above the task list.">
</picture>

React · TypeScript · Cloudflare Pages, Functions and D1 · Installable on iPhone and desktop

[Tour](#tour) · [Motion](#motion) · [On a phone](#on-a-phone) · [Two skins](#two-skins) · [Shortcuts](#keyboard-shortcuts) · [How it works](#how-it-works) · [Run it](#run-it-locally)

</div>

---

A finished errand and a finished milestone should not count the same. Every task here has an importance, every task moves in quarters, and the day's number is the weighted sum: **Core ×3 · Maintain ×2 · Optional ×1 · Defer ×½**.

- **Works offline.** Every edit lands on the device first and syncs when it can.
- **Yours alone.** One owner, one passcode, your own Cloudflare account and database.
- **No save button, and few dialogs.** Things happen at once, and moving, rolling over or deleting a task comes with an Undo.
- **English and Simplified Chinese**, light and dark, with a reduced-motion mode.

<p><img src="docs/media/tour.webp" width="100%" alt="Moving through Today, Projects, Calendar and Ideas from the sidebar. The highlight stretches between items and each page settles into place."></p>

## Tour

### Today

The day opens with its weighted progress and what is stuck. Each task carries four cells: click one to set the progress, and the number, the ruler and the ring all follow.

<p><img src="docs/media/progress.webp" width="100%" alt="Setting a task's progress. The cells fill one after another, the ring closes, the big number rolls and the ruler's needle sweeps to the new value."></p>

The ruler is made of the tasks themselves. Every tick belongs to a task and takes its project's colour, so pointing at a run of ticks names the task behind it. Pointing at a cell shows where the day would land before you click.

A task opens in place, on the page you are already on. **Today's Output**, **Blocked On** and **First Step Tomorrow** are the three questions worth answering at the end of a day.

<p><img src="docs/media/task.webp" width="100%" alt="A task row unfolding into its importance, project, date, output, blocker, first step and notes, then folding shut."></p>

Not today? Send a task to the next day, copy it there, or roll over everything unfinished in one press.

<p><img src="docs/media/move.webp" width="100%" alt="Moving a task to the next day. The row folds away, the numbers follow, and an Undo bar brings it back."></p>

### Projects

Each project keeps one colour everywhere it appears: its ticks on the ruler, its dot beside a task, its share of a month.

<p><img src="docs/media/projects.webp" width="100%" alt="Switching between projects. The highlight springs to the new project and takes its colour while the numbers roll and the ruler redraws."></p>

### Calendar

A week shows the tasks, a month shows the rhythm, a year shows the pattern. Any period can be read by weighted progress or by done rate.

<p><img src="docs/media/calendar.webp" width="100%" alt="Choosing days in the month view, then switching to the week and the year."></p>

<table>
  <tr>
    <td width="50%"><img src="docs/media/week-light.webp" alt="The week view: seven columns with each day's progress and tasks, beside the week's summary."></td>
    <td width="50%"><img src="docs/media/year-light.webp" alt="The year view: twelve rows of days, each day a bar as tall as its progress."></td>
  </tr>
  <tr>
    <td align="center">Week</td>
    <td align="center">Year</td>
  </tr>
</table>

### Ideas

A place for what has no date yet. Group ideas any way you like, edit them where they stand, and turn one into a task for today when its time comes.

<p><img src="docs/media/ideas-light.webp" width="100%" alt="The Ideas page with four groups: Product Ideas, Reading List, Weekend Plans and Writing."></p>

### Search

<kbd>⌘</kbd> <kbd>K</kbd> from anywhere. It covers tasks, ideas and projects, filters in place as you type, and previews the result beside the list. Open the day a task belongs to, or copy it to today.

<p><img src="docs/media/search.webp" width="100%" alt="Opening search over the page, typing, and moving through the results with a live preview."></p>

## Motion

Motion is here to answer one question: what just changed, and where did it go? The recordings on this page are the real app at real speed.

| What you see | How it moves |
|---|---|
| **The highlight** in the sidebar, lists and calendar | Two ends on two springs. The front leaves first and the back follows 40 ms later, so it stretches on the way, overshoots by about 2 px and settles in roughly 0.45 s. |
| **Opening and closing** a task, a group or a card | One spring drives the height, the content and the page scroll together, so they land on the same frame. |
| **Numbers** | Each digit is a wheel. It rolls the short way in the direction the value moved, units first, 45 ms apart. |
| **Progress** | One change, one timeline. The cells answer at once, the ring follows, then the needle and the number land together. |
| **Lists** | A row that leaves folds, a row that arrives unfolds, and everything between them slides. |
| **Changing pages** | The new page is there in the same frame. Its parts settle from 10 px below. |

Three rules hold it together:

1. **Anything you can reverse can be interrupted.** Click again halfway and the motion turns around from where it is, without a restart.
2. **Your data never waits for an animation.** The change is saved first, then shown.
3. **Reduced motion is a real mode.** It keeps every state change and drops the travel. It follows the device, or you can set it in Settings.

The engine is small and has no animation library behind it: [`elastic.ts`](src/lib/elastic.ts) for the highlight, [`disclosure.ts`](src/lib/disclosure.ts) for opening and closing, [`listMotion.ts`](src/lib/listMotion.ts) for lists, [`Ruler.tsx`](src/folio/Ruler.tsx) and [`Odometer.tsx`](src/folio/Odometer.tsx) for the instruments.

## On a phone

The phone layout is its own design, and the first screen belongs to the work. The summary folds to a single card, the title shares a row with the menu button, and empty fields wait behind small "+" buttons.

<table>
  <tr>
    <td width="50%" align="center"><img width="320" src="docs/media/phone-drawer.webp" alt="The page lifts and slides aside to show the navigation underneath, then drops back on another page."></td>
    <td width="50%" align="center"><img width="320" src="docs/media/phone-brief.webp" alt="The summary card opening to show the day's figures, then the page scrolling under a top row that fades to transparent."></td>
  </tr>
  <tr>
    <td align="center">The page lifts aside, and the navigation is underneath</td>
    <td align="center">The summary opens on a tap, and the top row fades in as you scroll</td>
  </tr>
</table>

<p align="center">
  <img src="docs/media/phone-still-task-light.webp" width="24%" alt="An opened task on a phone, showing only the fields that are filled in.">
  <img src="docs/media/phone-still-projects-light.webp" width="24%" alt="The project list on a phone.">
  <img src="docs/media/phone-still-month-light.webp" width="24%" alt="The month view on a phone, with the chosen day's tasks right below it.">
  <img src="docs/media/phone-still-today-dark.webp" width="24%" alt="Today on a phone in the dark theme.">
</p>

A narrow desktop window gets a layout of its own too: secondary panels step aside before anything is squeezed.

To install it on an iPhone, open the site in Safari and choose **Share → Add to Home Screen**.

## Two skins

**Soft Glass** is the default: a pale ground, white surfaces, heavy numerals. **Spectrum** is the editorial one: warm paper, serif titles, a single band of deep ink. Both come in light and dark, and switching between them is one glide.

<p><img src="docs/media/skins.webp" width="100%" alt="Switching from Soft Glass to Spectrum, then to the dark theme and back, from Settings."></p>

<table>
  <tr>
    <td width="50%"><img src="docs/media/spectrum-today-light.webp" alt="Today in the Spectrum skin, light."></td>
    <td width="50%"><img src="docs/media/spectrum-today-dark.webp" alt="Today in the Spectrum skin, dark."></td>
  </tr>
  <tr>
    <td align="center">Spectrum, light</td>
    <td align="center">Spectrum, dark</td>
  </tr>
</table>

Colour always means something. Each page has a hue, each project has a hue, and green is progress, amber is output, and magenta (red in Spectrum) is blocked.

## Keyboard shortcuts

| Where | Keys | What happens |
|---|---|---|
| Anywhere | <kbd>⌘</kbd> <kbd>K</kbd> | Open search |
| Anywhere | <kbd>⌘</kbd> <kbd>Z</kbd> | Undo, while the Undo bar is showing |
| On a task | <kbd>0</kbd> to <kbd>4</kbd> | Set progress to 0, 25, 50, 75 or 100% |
| On a task | <kbd>Space</kbd> | Done, or not done |
| On a task | <kbd>Enter</kbd> | Open or close it |
| On a task | <kbd>↑</kbd> <kbd>↓</kbd> | Go to the previous or next task |
| On a task | <kbd>⌘</kbd> <kbd>←</kbd> / <kbd>⌘</kbd> <kbd>→</kbd> | Move it a day back or forward |
| On a task | <kbd>Delete</kbd> | Delete it, with Undo |
| In search | <kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Enter</kbd>, <kbd>⌘</kbd> <kbd>Enter</kbd> | Select, open, copy to today |

On Windows and Linux, use <kbd>Ctrl</kbd> in place of <kbd>⌘</kbd>.

## How it works

```mermaid
flowchart LR
  UI["React app"] <--> IDB[("IndexedDB<br>on the device")]
  IDB -->|"queued edits, in batches"| API["Pages Functions"]
  API --> D1[("Cloudflare D1")]
  D1 -.->|"change signal"| API
  API -.->|"long poll, up to 25 s"| UI
  SW["Service worker"] --- UI
```

- **Local first.** The app reads from and writes to IndexedDB, so it opens and works without a network. Edits wait in a queue and are sent about a second after you stop.
- **Every device catches up.** A long-polled request notices changes made elsewhere. Open tabs share one watcher and tell each other what changed.
- **Edits are not lost to each other.** Each write names the version it was based on. If another device got there first, the pending edit is rebased onto the newer record and sent again.
- **Opens offline.** The service worker keeps the app shell and swaps in a new version as a whole.
- **Your data can leave.** Export to Excel or JSON at any time, restore from JSON, or import an existing workbook.

**Security.** The app is for a single owner. The passcode is stored only as a salted PBKDF2-SHA256 hash. Sessions are HMAC-signed, `HttpOnly`, `Secure` cookies. Sign-in attempts are rate-limited per address and overall. A strict Content Security Policy is set, and search engines are told not to index the site. Because four digits are short, put [Cloudflare Access](#cloudflare-access) in front if you want a stronger door.

### Project layout

```text
src/folio/        The interface: pages, navigation, ruler, both skins
src/lib/          Motion engine, sync engine, IndexedDB, Excel, i18n
src/state/        App state
functions/api/    Auth, bootstrap, mutations, change polling, backups
migrations/       D1 schema
public/           Service worker, manifest, icons, headers
docs/, plans/     Design notes and the media on this page
```

## Run it locally

You need **Node.js 20 or newer**.

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Create `.dev.vars` in the project root. Both secrets should be long and random, and `SETUP_TOKEN` needs at least 16 characters.

   ```text
   AUTH_MODE=local_password
   OWNER_EMAIL=owner@project-manager.local
   SETUP_TOKEN=<long-random-first-run-token>
   SESSION_SECRET=<long-random-secret>
   ENABLE_R2_BACKUPS=false
   ```

3. Create the local database:

   ```bash
   npm run db:migrate:local
   ```

4. Start it, then open the address it prints:

   ```bash
   npm run pages:dev
   ```

The first visit asks for the `SETUP_TOKEN` and lets you choose a 4-digit passcode.

> [!NOTE]
> Use Chrome for the local copy. The session cookie is `Secure`, and Safari does not keep it over plain `http://localhost`. A deployed copy runs on HTTPS and works in both.

Run the tests with `npm test`, and type-check and build with `npm run build`.

## Deploy to Cloudflare

1. Sign in and create the database, then copy the `database_id` it prints into `wrangler.toml`:

   ```bash
   npx wrangler login
   npx wrangler d1 create project_manager
   ```

2. Apply the schema:

   ```bash
   npm run db:migrate:remote
   ```

3. Create the Pages project and set its secrets:

   ```bash
   npx wrangler pages project create project-manager-pwa --production-branch main
   npx wrangler pages secret put SESSION_SECRET --project-name project-manager-pwa
   npx wrangler pages secret put SETUP_TOKEN --project-name project-manager-pwa
   ```

4. Build and deploy:

   ```bash
   npm run build
   npx wrangler pages deploy dist --project-name project-manager-pwa --branch main
   ```

### Passcode

- **First run.** A fresh database asks for the `SETUP_TOKEN` before it accepts a passcode, so a visitor cannot claim an unclaimed deployment.
- **Changing it.** Settings → Security. The current passcode is required, and the old one stops working at once.
- **Setting it ahead of time.** Run `npm run hash-password -- "<passcode>"` and store the result as the `APP_PASSWORD_HASH` secret. It is accepted until a passcode is set in the app. There is no built-in default.
- **Redeploying** never resets it. The passcode lives in D1, and a deploy only replaces code.

### Cloudflare Access

To sign in through Cloudflare Access instead of a passcode, set:

```text
AUTH_MODE=cloudflare_access
OWNER_EMAIL=you@example.com
ACCESS_TEAM_DOMAIN=https://<team-name>.cloudflareaccess.com
ACCESS_AUD=<application-audience-tag>
```

### R2 backups (optional)

Create an R2 bucket, uncomment the `[[r2_buckets]]` block in `wrangler.toml`, set `ENABLE_R2_BACKUPS=true` and redeploy. The app then keeps the current workbook and the four before it. Without R2, Excel export still works as a download.

### Importing a workbook

The importer recognises common English headers and their Chinese equivalents: Project, Task, Importance, Progress, Today's output, Blocked on, Tomorrow's first step and Notes. Columns it does not know are kept with the task.

---

<sub>All projects, tasks and figures in the pictures are made up.</sub>
