# Todoist Sort

A small web app for reviewing your Todoist tasks one card at a time, by swiping (phone) or with the arrow keys (computer).

- **↑ / ↓**: raise or lower the priority
- **←**: keep the date, next card
- **→**: push to next week (on a weekend: the coming Friday). Undated tasks get next Monday; a **Tomorrow** button is shown for them too
- Buttons for **Undo**, **New task** (with Todoist-style dates, `p1`–`p4` and a `#project` picker), **Edit** and **Done**
- Overdue daily and weekly recurring tasks can be completed automatically when a deck loads, with "Undo all"

Review either *Overdue + Today* or a selection of projects (a ticked project brings its subprojects; a switch limits it to overdue + today tasks). Cards come P1 first, then oldest date first. Subtasks are not shown.

## Privacy

The app has no server. It talks directly from your browser to the [Todoist API](https://developer.todoist.com/api/v1/) with your personal API token (Todoist → Settings → Integrations → Developer). The token is stored only in that browser's local storage, on that device. "Forget token" removes it.

Not affiliated with Doist / Todoist.

## Development

Requires Node 24.

```sh
npm install
npm run dev      # local server
npm test         # unit tests (repeat rules, dates, quick-add parsing)
npm run build    # static files in dist/
```

Every push to `main` runs the tests and publishes `dist/` to GitHub Pages (see `.github/workflows/deploy.yml`).
