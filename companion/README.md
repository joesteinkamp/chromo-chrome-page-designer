# chromo

Connects the [Page Designer](https://github.com/joesteinkamp/chromo-chrome-page-designer) Chrome extension to a project on your computer, so a coding agent can change the real code behind the page you are looking at.

## Use it

You need Node 20 or later, the Page Designer extension, and at least one coding agent installed and signed in.

Open the **Agent** tab in the extension's side panel, copy the setup command and run it once:

```bash
npx chromo@latest setup <extension id>
```

After that you add and open projects in the panel. No terminal is needed. This works on macOS and Linux.

To start it by hand instead, run `npx chromo` in your project folder and paste the code it prints.

## Options

| Option | What it does |
|---|---|
| `setup <extension id>` | Let the extension start projects |
| `setup --remove` | Undo that |
| `[folder]` | Project folder. The current folder is the default. |
| `--command "<cmd>"` | Command that starts your site. `{port}` is replaced with a free port. |
| `--code` | Print the pairing code and exit |
| `--help` | Show help |

## What it does

- Runs the agents you already have: Claude Code, Codex, Cursor, Grok Build, Antigravity, or any agent that speaks ACP. So far only Claude Code and Codex are tested with real edits.
- Works in a separate Git worktree, so your files change only when you choose **Keep changes**. It can also edit your files directly.
- Saves canvases in `design/` and shares comments through a `chromo/comments` Git branch.

## Safety

- Setup adds one small file to each Chrome-based browser's data folder and a copy of this program to `~/.chromo`. Only the extension you name can use it, and it opens only folders you picked yourself.
- It accepts connections only from your own computer, and only with the pairing code.
- It never reads or stores your agents' logins.
- Agents can edit files and run commands in your project. Choose how much they may do without asking in the side panel.

## License

MIT
