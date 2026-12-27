# chromo

Connects the [Page Designer](https://github.com/joesteinkamp/chromo-chrome-page-designer) Chrome extension to a project on your computer, so a coding agent can change the real code behind the page you are looking at.

## Use it

You need Node 20 or later, the Page Designer extension, and at least one coding agent installed and signed in.

Open the **Agent** tab in the extension's side panel, choose **Copy prompt** and paste it into your coding agent. It runs this once for you:

```bash
npx chromo@latest setup <extension id> --project <your website folder>
```

After that you add and open projects in the panel. This works on macOS, Linux and Windows.

To start it by hand instead, run `npx chromo` in your project folder and paste the code it prints.

## Options

| Option | What it does |
|---|---|
| `setup <extension id>` | Let the extension start projects |
| `setup <id> --project <folder>` | The same, and add this project to its list |
| `setup --remove` | Undo that |
| `mcp` | MCP server for agents you run elsewhere. They start it by themselves. |
| `[folder]` | Project folder. The current folder is the default. |
| `--command "<cmd>"` | Command that starts your site. `{port}` is replaced with a free port. |
| `--code` | Print the pairing code and exit |
| `--help` | Show help |

## What it does

- Runs the agents you already have: Claude Code, Codex, Cursor, Grok Build, Antigravity, or any agent that speaks ACP. Claude Code, Codex and Antigravity are tested with real edits. Cursor and Grok Build are not yet.
- Works in a separate Git worktree, so your files change only when you choose **Keep**. It can also edit your files directly.
- Saves canvases in `design/` and shares comments through a `chromo/comments` Git branch.

## Safety

- Setup adds one small file to each Chrome-based browser's data folder (on Windows, registry entries under your user instead) and a copy of this program to `~/.chromo`. Only the extension you name can use it, and it opens only folders you or your agent added.
- Agents you run elsewhere reach Page Designer through a socket file (a named pipe on Windows) that only your user account can open, and only while Page Designer is open.
- It accepts connections only from your own computer, and only with the pairing code.
- It never reads or stores your agents' logins.
- Agents can edit files and run commands in your project. Choose how much they may do without asking in the side panel.

## License

MIT
