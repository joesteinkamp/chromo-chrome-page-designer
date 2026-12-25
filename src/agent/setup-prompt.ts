/** The text people paste into their own coding agent to set up this computer. */
export const setupCommand = (id: string) => `npx -y chromo@latest setup ${id}`;

/** How to add our MCP server. Used by both prompts. */
const ADD_MCP = `Add a local MCP server to your own settings, for all my projects and not only this one:
   - name: page-designer
   - type: stdio
   - command: the full path of .chromo/chromo in my home folder
   - argument: mcp
   In Claude Code that is: claude mcp add --scope user page-designer -- "$HOME/.chromo/chromo" mcp
   In Codex that is: codex mcp add page-designer -- "$HOME/.chromo/chromo" mcp`;

/** Connects an agent the person uses outside Page Designer. */
export const mcpPrompt = (id: string) => `Connect yourself to Page Designer, a Chrome extension I installed, so you can see what I select and edit on a web page and try changes there. It runs only on this computer.

1. Check that the file .chromo/chromo exists in my home folder. If it does not, run this first. It writes outside the project folder, so ask me for permission if your sandbox blocks that:

   ${setupCommand(id)}

2. ${ADD_MCP}

3. Tell me if I need to restart you before the new tools appear. They work while Page Designer's side panel is open in my browser.

If something fails, show me the message and stop. Do not change my project's code.
`;

export const setupPrompt = (id: string, update = false) => `${update ? "Update" : "Set up"} the local helper for Page Designer, a Chrome extension I installed. It lets the extension open my website projects and run coding agents on them. Please do this for me and keep me out of the terminal.

What it changes: it copies the open source npm package "chromo" to ~/.chromo and adds one small settings file (a native messaging host) to each Chrome-based browser on this computer, for this extension only. To undo it: npx chromo setup --remove

1. Run "node --version". It must be 20 or later. If Node.js is missing or older, ask me before you install or update it.

2. Find my website project. If the folder you are working in holds a website's code, use its full path. If not, leave out the --project part of the next command. Do not guess or search my computer.

3. Run this, with the real path in place of the example. It writes outside the project folder, so ask me for permission if your sandbox blocks that:

   ${setupCommand(id)} --project "/full/path/to/my/website"

4. It worked if it prints a line that starts with "Done". If it prints anything else, show me the message and stop. Do not write the files by hand or try another package.

5. Then ask me if I also want to use Page Designer from you directly, so you can see what I select and edit in the browser. Only if I say yes: ${ADD_MCP}

Do not change my project's code and do not start a server. When it is done, tell me to go back to Page Designer. It continues by itself.
`;
