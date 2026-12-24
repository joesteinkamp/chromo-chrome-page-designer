# chromo

Connects the [Page Designer](https://github.com/joesteinkamp/chromo-chrome-page-designer) Chrome extension to a project on your computer, so a coding agent can change the real code behind the page you are looking at.

## Use it

You need Node 20 or later, the Page Designer extension, and at least one coding agent installed and signed in.

In your project folder, run:

```bash
npx chromo
```

It prints a pairing code. Paste it in the **Agent** tab of the extension's side panel. You only do this once.

## Options

| Option | What it does |
|---|---|
| `[folder]` | Project folder. The current folder is the default. |
| `--command "<cmd>"` | Command that starts your site. `{port}` is replaced with a free port. |
| `--code` | Print the pairing code and exit |
| `--help` | Show help |

## What it does

- Runs the agents you already have: Claude Code, Codex, Cursor, Grok Build, Antigravity, or any agent that speaks ACP. So far only Claude Code and Codex are tested with real edits.
- Works in a separate Git worktree, so your files change only when you choose **Keep changes**. It can also edit your files directly.
- Saves canvases in `design/` and shares comments through a `chromo/comments` Git branch.

## Safety

- It accepts connections only from your own computer, and only with the pairing code.
- It never reads or stores your agents' logins.
- Agents can edit files and run commands in your project. Choose how much they may do without asking in the side panel.

## License

MIT
