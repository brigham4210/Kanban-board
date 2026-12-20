# Kanban board

A Kanban board for every team. The app holds all your teams, and each team has exactly one board of its own.

Each board works like the original Ticket Board: four columns (To-do, In-Progress, In-test, Done), tickets of four types (Epic, Story, Task, Defect), and drag and drop between columns.

## Features

- **Product teams**: the app comes with a team for each product, **HobbyCards** and **Probation**, each starting with an empty board. Browsers that already had saved teams get the product teams added once, on the next visit, and lose the sample teams from earlier versions unless someone added real tickets to them.
- **Teams**: create, rename, recolour and delete teams from the sidebar. Switching teams switches the board.
- **One board per team**: each team's tickets and columns are separate.
- **Ticket numbers with the project's initials**: every team has a ticket prefix, and its tickets count up from it: `HOB-001`, `HOB-002` for HobbyCards, `PRO-001` for Probation. A new team gets the first three letters of its name; change it in **Team settings**. Changing a prefix doesn't renumber tickets that already exist.
- **Assignee**: each ticket can be assigned to an engineering role: software engineer, platform engineer, security engineer, data engineer or quality assurance engineer. Cards show the role, and you can filter the board by assignee or search by role name.
- **Epics as rows**: stories, tasks and defects are grouped under their epic. Rows show progress and cost totals and can be collapsed.
- **Tickets** have a title, description, acceptance criteria you can tick off, comments, a parent, and a cost in US dollars and tokens that rolls up to parents.
- **Drag and drop** cards within an epic row, or use the ‹ › buttons on each card (works with the keyboard too).
- **Filter** by ticket type or assignee, and **search** by ID, title, description or assignee.
- **Export and import JSON** for one team's board or for all teams. A board exported from the original Ticket Board artifact imports straight into a team.
- Light and dark themes (follows your system, or choose one in the sidebar).

## Run it

It is plain HTML, CSS and JavaScript with no build step and no dependencies.

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server 8000
```

then go to <http://localhost:8000>.

## Desktop launcher (Linux)

The app has an icon (`icons/`) and a web app manifest, so it can open in its own window. On Linux with Google Chrome, a launcher like this one opens it like an app (save it as `~/.local/share/applications/kanban-board.desktop` for the app menu, or on the Desktop and mark it trusted):

```ini
[Desktop Entry]
Type=Application
Name=Kanban board
Exec=google-chrome --app=https://brigham4210.github.io/Kanban-board/
Icon=/path/to/Kanban-board/icons/icon-512.png
Terminal=false
StartupWMClass=brigham4210.github.io__Kanban-board
Categories=Office;ProjectManagement;
```

In Chrome you can also use the menu's **Cast, save and share → Install page as app**.

## Loading tickets from a file next to the app

If the app is served with a `tickets.json` teams file beside `index.html`, it loads that file on its own the first time, replacing the boards the file covers. When the file changes later (its `revision` or `exportedAt` differs), the app asks before loading it again. The public site has no such file, so nothing happens there. This is how a private local copy can open with tickets already in it, without putting them on GitHub.

## Where the data lives

Everything is saved in your browser's local storage, on your own machine. Nothing is sent to a server. That means:

- Each browser (and each device) has its own copy of the teams.
- Clearing site data in the browser deletes the teams. Use **JSON → All teams → Download .json** to keep a backup, and **Import file…** to restore it or move it to another browser.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Page layout: teams sidebar, toolbar, board |
| `styles.css` | Colours, layout, light and dark themes |
| `app.js` | Teams, boards, tickets, drag and drop, JSON export and import |
| `icons/` | App icon: `icon.svg` and PNG sizes for the favicon, phones and the launcher |
| `manifest.webmanifest` | Lets browsers open or install the app in its own window |

## JSON formats

One team's board (same shape as the original artifact's export):

```json
{
  "team": "HobbyCards",
  "key": "HOB",
  "to-do": [{ "id": "HOB-001", "type": "story", "title": "…", "assignee": "software-engineer" }],
  "in-progress": [],
  "in-test": [],
  "done": []
}
```

All teams:

```json
{
  "app": "kanban-board",
  "version": 1,
  "teams": [
    { "name": "HobbyCards", "key": "HOB", "color": 5, "board": { "to-do": [], "in-progress": [], "in-test": [], "done": [] } }
  ]
}
```

Importing a teams file matches teams by name (creating any that are missing, with the file's `key` as their prefix) and replaces tickets that have the same ID. Tick **Replace the boards I import into** to make each imported board take the place of what's there, for example to reload a fresh copy of every ticket.
