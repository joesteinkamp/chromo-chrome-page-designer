/** Every page of the docs. The stories themselves are in stories/ and overlay.ts. */
export interface DocStory { id: string; name: string; note?: string; size?: [number, number] }
export interface DocPage {
  id: string;
  title: string;
  about: string;
  /** File in stories/ that draws it. "overlay" is overlay.ts */
  module: string;
  /** Components it shows, by export name. Checked by `npm run docs:check` */
  covers?: string[];
  /** Least height of a specimen page, when something opens inside it */
  height?: number;
  /** Width and height of its stories */
  size?: [number, number];
  /** Leave out for a specimen page, which lists its own states */
  stories?: DocStory[];
}
const s = (id: string, name: string, note?: string, size?: [number, number]): DocStory => ({ id, name, note, size });
const PANEL: [number, number] = [380, 640], CANVAS: [number, number] = [1240, 700], PAGE: [number, number] = [1100, 900];

export const groups: Array<{ title: string; pages: DocPage[] }> = [
  { title: "Foundations", pages: [
    { id: "color", title: "Color", module: "foundations", about: "Colors come from the Chromo theme in src/ds/theme/chromo.ts. Each one shows the value it has in the current mode." },
    { id: "type", title: "Type", module: "foundations", about: "Body text is 12px, because the panel is narrow and holds a lot. Everything else steps from there." },
    { id: "space", title: "Space and shape", module: "foundations", about: "Spacing, control heights, corners and shadows." },
    { id: "icons", title: "Icons", module: "foundations", about: "Icons take the color of the text around them." },
  ] },
  { title: "Astryx components", pages: [
    { id: "button", title: "Button", module: "components", covers: ["Button"], about: "Runs an action. Labels say what will happen." },
    { id: "icon-button", title: "Icon button", module: "components", covers: ["IconButton"], about: "For common actions in a tight toolbar. Always has a label and a tooltip." },
    { id: "toggle-button", title: "Toggle button", module: "components", covers: ["ToggleButton"], about: "Turns one thing on or off. Chromo makes the pressed state stronger than Astryx does, so it is easy to find in a toolbar." },
    { id: "segmented", title: "Segmented control", module: "components", covers: ["SegmentedControl", "SegmentedControlItem"], about: "Switches between a few views of the same thing." },
    { id: "tabs", title: "Tabs", module: "components", covers: ["TabList", "Tab"], about: "The main sections of the side panel and the canvas." },
    { id: "text-input", title: "Text input", module: "components", covers: ["TextInput"], about: "One line of text in forms. The inspector uses inline fields instead." },
    { id: "text-area", title: "Text area", module: "components", covers: ["TextArea"], about: "Prompts, comments and notes." },
    { id: "selector", title: "Selector", module: "components", covers: ["Selector"], height: 380, about: "Picks one option from a list." },
    { id: "checkbox", title: "Checkbox", module: "components", covers: ["CheckboxInput"], about: "A yes or no choice in a form or filter." },
    { id: "radio", title: "Radio list", module: "components", covers: ["RadioList", "RadioListItem"], about: "A choice between options that need explaining." },
    { id: "switch", title: "Switch", module: "components", covers: ["Switch"], about: "Takes effect at once. Turns edit mode on and off." },
    { id: "popover", title: "Popover", module: "components", covers: ["Popover"], height: 260, about: "Settings behind one button, such as a prompt's permissions. For a list of actions, use a dropdown menu." },
    { id: "menu", title: "Dropdown menu", module: "components", covers: ["DropdownMenu", "DropdownMenuItem"], height: 220, about: "A short list of actions behind one button." },
    { id: "dialog", title: "Dialog", module: "components", covers: ["Dialog", "DialogHeader"], height: 340, about: "Stops the work to ask something that cannot wait." },
    { id: "banner", title: "Banner", module: "components", covers: ["Banner"], about: "A message about the whole panel or page. For one about a single thing, use a notice." },
    { id: "empty-state", title: "Empty state", module: "components", covers: ["EmptyState"], about: "Says why there is nothing here and what to do next." },
    { id: "badge", title: "Badge", module: "components", covers: ["Badge"], about: "A short status or category." },
    { id: "token", title: "Token", module: "components", covers: ["Token"], about: "Names a thing, such as the element a prompt is about." },
    { id: "status-dot", title: "Status dot", module: "components", covers: ["StatusDot"], about: "The state of an agent, tool or variant. Always beside the words." },
    { id: "spinner", title: "Spinner", module: "components", covers: ["Spinner"], about: "Something is loading and there is no telling how long it takes." },
    { id: "kbd", title: "Keyboard key", module: "components", covers: ["Kbd"], about: "Shows the right symbols for the computer it is on." },
    { id: "link", title: "Link", module: "components", covers: ["Link"], about: "Goes to another page." },
    { id: "text", title: "Heading and text", module: "components", covers: ["Heading", "Text"], about: "Titles and body text with the theme's sizes." },
    { id: "collapsible", title: "Collapsible", module: "components", covers: ["Collapsible"], about: "Hides settings that few people need." },
  ] },
  { title: "Chromo components", pages: [
    { id: "property-section", title: "Property section", module: "chromo", covers: ["PropertySection"], about: "One group of properties in the inspector. Astryx has nothing this dense." },
    { id: "inline-field", title: "Inline field", module: "chromo", covers: ["InlineField"], about: "A text field with its label on the same line. It saves on Enter or when you leave it, and Escape puts the old value back." },
    { id: "inline-select", title: "Inline select", module: "chromo", covers: ["InlineSelect"], height: 260, about: "The selector version of an inline field." },
    { id: "toggle-group", title: "Toggle group", module: "chromo", covers: ["ToggleGroup"], about: "One CSS value from a few. None has to be on, which a segmented control does not allow." },
    { id: "settings", title: "Settings and modes", module: "chromo", covers: ["ModeMenu", "SettingsPopover"], height: 300, about: "The gear beside a property, for settings that are not needed often." },
    { id: "notice", title: "Notice", module: "chromo", covers: ["Notice"], about: "Feedback beside the thing it is about. With a title it becomes a question that needs an answer." },
    { id: "pin", title: "Pin", module: "chromo", covers: ["Pin"], about: "Ties a comment to its place on a page or canvas." },
    { id: "shortcuts", title: "Shortcut list", module: "chromo", covers: ["Shortcut", "ShortcutList"], about: "Keys and gestures with what they do." },
  ] },
  { title: "Inspector controls", pages: [
    { id: "number", title: "Number input", module: "controls", covers: ["NumberInput"], height: 300, about: "Type a value or a sum such as 24*2, use the arrow keys, or drag the label." },
    { id: "unit", title: "Unit input", module: "controls", covers: ["UnitInput"], height: 260, about: "A number that keeps the unit it was written in." },
    { id: "slider", title: "Slider", module: "controls", covers: ["SliderInput"], about: "For a value with a clear lowest and highest point." },
    { id: "color-picker", title: "Color picker", module: "controls", covers: ["ColorPicker"], height: 560, about: "Offers the site's own variables and colors first." },
    { id: "gradient", title: "Gradient editor", module: "controls", covers: ["GradientEditor"], height: 420, about: "Edits linear and radial gradients stop by stop." },
    { id: "font", title: "Font picker", module: "controls", covers: ["FontPicker"], height: 380, about: "Fonts already on the page and on this computer." },
    { id: "select", title: "Select", module: "controls", covers: ["SelectDropdown"], height: 300, about: "A selector for CSS values. It also shows a value that is not in its list." },
    { id: "alignment", title: "Alignment grid", module: "controls", covers: ["AlignmentGrid"], about: "Sets both alignment directions with one press." },
    { id: "direction", title: "Direction toggle", module: "controls", covers: ["DirectionToggle"], about: "Which way auto layout runs." },
    { id: "radius", title: "Corner radius input", module: "controls", covers: ["CornerRadiusInput"], about: "One value for every corner, or one each." },
    { id: "var-label", title: "Variable label", module: "controls", covers: ["VarLabel"], about: "Shows that a value comes from a CSS variable." },
  ] },
  { title: "Inspector sections", pages: [
    { id: "component", title: "Component", module: "sections", covers: ["ComponentSection"], about: "Shown when the element belongs to a component we can recognize." },
    { id: "presets", title: "Style presets", module: "sections", covers: ["StylePresetsSection"], about: "Ready-made styles to start from." },
    { id: "dimensions", title: "Dimensions", module: "sections", covers: ["DimensionsSection"], height: 300, about: "Width and height, with an optional lock on the shape." },
    { id: "position", title: "Position", module: "sections", covers: ["PositionSection"], height: 300, about: "Only for elements that auto layout does not place." },
    { id: "spacing", title: "Spacing", module: "sections", covers: ["SpacingSection"], height: 380, about: "Padding and margin. It opens in the simplest mode that fits the values." },
    { id: "layout", title: "Auto layout", module: "sections", covers: ["AutoLayoutSection"], height: 380, about: "Flexbox and grid, in the words designers use." },
    { id: "typography", title: "Typography", module: "sections", covers: ["TypographyTab"], height: 560, about: "Only for elements that hold text." },
    { id: "fill", title: "Fill", module: "sections", covers: ["FillSection"], height: 520, about: "Background color, gradient, or the fill of an SVG." },
    { id: "stroke", title: "Stroke", module: "sections", covers: ["StrokeSection"], height: 520, about: "Borders, on every side or on some." },
    { id: "corners", title: "Corner radius", module: "sections", covers: ["CornerRadiusSection"], about: "Rounds the corners." },
    { id: "shadow", title: "Shadow", module: "sections", covers: ["ShadowSection"], height: 520, about: "Drop shadows and inner shadows." },
    { id: "opacity", title: "Opacity", module: "sections", covers: ["OpacitySection"], height: 320, about: "How see-through the element is, and how it blends." },
    { id: "blur", title: "Blur", module: "sections", covers: ["BlurSection"], about: "Blurs the element or what is behind it." },
    { id: "sources", title: "Style sources", module: "sections", covers: ["StyleSourcesSection"], about: "Which rule each value comes from, so a developer edits the right one." },
  ] },
  { title: "Side panel", pages: [
    { id: "edit", title: "Edit tab", module: "panel", size: PANEL, covers: ["App", "DesignTab", "ElementInfo"], about: "The whole panel with data recorded from the sample page. Edits stick, so you can try the controls.", stories: [
      s("empty", "Nothing selected"), s("blocked", "Page cannot be edited"), s("saved", "Edits saved from last time"), s("deselected", "Edits, but nothing selected"),
      s("heading", "Text"), s("button", "Component with Tailwind classes"), s("layout", "Auto layout"), s("image", "Image"), s("absolute", "Free position"),
      s("matching", "Editing every match"), s("multi", "Several elements", "Values that differ show as Mixed"),
    ] },
    { id: "changes", title: "Changes", module: "panel", size: PANEL, covers: ["ChangesTab"], about: "What was edited on the page, and what was already sent.", stories: [s("all", "Every kind of change"), s("none", "No changes"), s("sent", "After sending"), s("menu", "Send menu")] },
    { id: "toolbar", title: "Toolbar", module: "panel", size: [380, 480], about: "The top of the panel.", stories: [s("viewport", "Phone size", "Chrome cannot make a window this narrow, so the panel shows the width it got"), s("off", "Edit mode off"), s("layers", "Layers pane on, undo and redo ready"), s("canvas", "Agent tab while the canvas is open")] },
    { id: "crash", title: "Crash screen", module: "panel", size: [380, 260], covers: ["ErrorBoundary", "CrashScreen"], about: "Replaces the panel if its code fails.", stories: [s("crash", "The panel crashed")] },
  ] },
  { title: "Agents", pages: [
    { id: "projects", title: "Setup and projects", module: "agent", size: [380, 480], covers: ["Projects", "OtherAgents"], about: "Copy a prompt to set up this computer once, then open projects from here. Agents used elsewhere connect here too.", stories: [
      s("looking", "Looking for projects"), s("first", "First time"), s("copied", "Prompt copied"), s("prompt", "Reading the prompt"), s("windows", "Reading the prompt on Windows"), s("terminal", "Setting up by hand"), s("wrong-code", "Wrong pairing code"), s("outdated", "Helper needs an update"),
      s("none", "No projects"), s("list", "Projects"), s("opening", "Opening a project"), s("failed", "Project did not open"), s("other-agents", "Connecting other agents"), s("switching", "Switching project"), s("loading", "Loading project details"),
    ] },
    { id: "start", title: "Starting a session", module: "agent", size: [380, 540], covers: ["AgentPanel"], about: "The first prompt starts the site. Everything else is under Options.", stories: [s("git", "Git project"), s("consent", "First run, with every option"), s("project-config", "Commands from chromo.config.json"), s("config-error", "Config with a mistake"), s("running", "Site already running"), s("no-git", "Not a Git project"), s("starting", "Starting"), s("failed", "Did not start")] },
    { id: "session", title: "Session", module: "agent", size: PANEL, about: "The project bar, the work so far, and the prompt box.", stories: [
      s("empty", "New session"), s("options", "Permissions and versions"), s("menu", "More menu"), s("other-site", "Viewing another site"), s("typing", "Prompt written"), s("drafts", "Edits waiting on the page"), s("diff", "Showing changes"), s("kept", "Changes kept"), s("conflict", "Could not keep"), s("discard", "Discarding"),
      s("before-updating", "Before is updating"), s("before-missing", "No Before"), s("inplace", "In place"), s("server-starting", "Site is starting"), s("server-failed", "Site stopped"), s("no-agents", "No agent ready"), s("looking-for-agents", "Looking for agents"),
    ] },
    { id: "turns", title: "Conversation", module: "agent", size: PANEL, covers: ["Diff"], about: "What the agent said, did and changed.", stories: [
      s("running", "Working"), s("permission", "Asking permission"), s("done", "Done"), s("many-files", "Several files, one to check"), s("failed", "Failed"), s("cancelled", "Stopped"), s("undone", "Undone"), s("undo-refused", "Could not undo"), s("conversations", "Several conversations"), s("send-failed", "Prompt not sent"),
    ] },
    { id: "variants", title: "Variants", module: "agent", size: PANEL, about: "Several answers to one prompt.", stories: [s("ask", "Asking for three"), s("working", "In progress"), s("ready", "Ready"), s("low-memory", "Low on memory"), s("applied", "One on the page"), s("failed", "One failed"), s("tweak", "Changing one")] },
    { id: "picker", title: "Agent picker", module: "agent", size: PANEL, covers: ["Picker"], about: "Picks the agent, model and effort.", stories: [s("open", "Open"), s("effort", "Model with effort levels"), s("search", "Searching"), s("needs-setup", "Agent needs setup")] },
    { id: "agents", title: "Agent setup", module: "agent", size: PANEL, covers: ["Setup"], about: "Installs, updates and signs in to agents.", stories: [
      s("list", "Every agent state"), s("ready", "All ready"), s("looking", "Looking for agents"), s("more", "Adding more agents"), s("other-agents", "Connecting other agents"), s("installing", "Installing"), s("failed", "Sign-in failed"), s("account", "Adding an account"), s("custom", "Adding another agent"),
    ] },
  ] },
  { title: "Comments", pages: [
    { id: "comments", title: "Comments", module: "comments", size: [380, 560], covers: ["Comments"], about: "Threads on a site or canvas, shared through Git or a file.", stories: [
      s("list", "Open threads"), s("thread", "A thread"), s("resolved", "Resolved"), s("moved", "Element is gone"), s("fix", "Sending one to an agent"), s("failed", "Reply not saved"), s("empty", "No comments"), s("name", "No name yet"),
      s("local", "Only in this browser"), s("unsent", "Not sent to Git"), s("imported", "Imported from a file"), s("connect", "Site offers a canvas"), s("connected", "Connected to a canvas"), s("no-canvas", "Site has no canvas"), s("no-site", "No site open"),
    ] },
  ] },
  { title: "Canvas", pages: [
    { id: "canvas-start", title: "Opening the canvas", module: "canvas", size: CANVAS, covers: ["Canvas"], about: "What you see before there is anything to work with.", stories: [
      s("loading", "Opening"), s("empty", "Empty, site running"), s("no-site", "Empty, no site"), s("browser", "Saved in this browser"), s("view-only", "View only"), s("deployed", "Live site", "Pages load only when asked"), s("problem", "Broken canvas file"), s("files", "Switching canvas"), s("naming", "New canvas"),
    ] },
    { id: "canvas-pages", title: "Pages", module: "canvas", size: CANVAS, covers: ["Screen"], about: "Pictures of real pages, side by side.", stories: [
      s("pages", "Nothing selected"), s("page", "Page selected"), s("element", "Element selected"), s("element-loading", "Reading an element"), s("element-gone", "Element not on the live page"), s("save-picture", "Saving a picture"), s("full", "Full page"), s("compare", "Compared with Before"),
      s("loading", "Loading"), s("failed", "Did not load"), s("stale", "Out of date"), s("stopped", "Site not running"), s("add", "Adding pages"),
    ] },
    { id: "canvas-objects", title: "Designs", module: "canvas", size: CANVAS, covers: ["Stage", "Inspector", "NodeView"], about: "Every kind of object, and the inspector for each.", stories: [
      s("all", "Everything at once"), s("none", "Nothing selected"), s("frame", "Frame with auto layout"), s("plain-frame", "Frame, building"), s("in-row", "Inside auto layout"), s("section", "Section"), s("text", "Text"), s("rect", "Rectangle"), s("ellipse", "Ellipse"), s("line", "Line"), s("path", "Path"), s("image", "Image"), s("icon", "Icon"), s("note", "Note"),
      s("group", "Group"), s("shape", "Combined shape"), s("mask", "Mask"), s("reusable", "Reusable"), s("copy", "Linked copy"), s("options", "Design options"), s("many", "Several objects"), s("missing", "Missing original and image"),
    ] },
    { id: "canvas-tools", title: "Tools and layers", module: "canvas", size: CANVAS, about: "Drawing, moving and organizing.", stories: [
      s("layers", "Layers open", "The first shape is in a section. Locked and hidden objects are marked"), s("rename", "Renaming a layer"), s("drawing", "Drawing a rectangle"), s("pen", "Drawing with the pen"), s("marquee", "Dragging to select"), s("resizing", "Resizing"), s("snapping", "Snapping while moving"), s("editing-text", "Editing text"), s("moved", "Undo ready"), s("zoomed", "Zoomed in"), s("message", "File not supported"),
    ] },
    { id: "canvas-comments", title: "Comments on the canvas", module: "canvas", size: CANVAS, about: "Comments on pages and on designs.", stories: [s("pins", "Pins and threads"), s("writing", "Writing on a page"), s("on-design", "Writing on a design"), s("no-name", "Name needed first")] },
    { id: "canvas-agent", title: "Agents on the canvas", module: "canvas", size: CANVAS, about: "Prompts about designs, and variants beside the page they change.", stories: [s("prompt", "Build this design"), s("session", "After a change"), s("working", "Variants in progress"), s("variants", "Variants ready"), s("failed", "One applied, one failed")] },
  ] },
  { title: "On the web page", pages: [
    { id: "overlay-select", title: "Selecting", module: "overlay", size: PAGE, about: "The real page script on a sample page. Hover and click to try it.", stories: [
      s("ready", "Edit mode on"), s("hover", "Hover"), s("selected", "Section selected"), s("text", "Text selected"), s("image", "Image selected"), s("position", "Free position selected"), s("spacing", "Padding and margin"), s("measure", "Measuring distance", "Hold Option or Alt while hovering"), s("matching", "Every match"), s("multi", "Several selected"), s("marquee", "Dragging to select"),
    ] },
    { id: "overlay-change", title: "Changing", module: "overlay", size: PAGE, about: "Direct edits on the page.", stories: [s("editing-text", "Editing text"), s("resizing", "Resizing"), s("reorder", "Reordering"), s("snapping", "Moving with guides"), s("menu", "Context menu")] },
    { id: "overlay-layers", title: "Layers pane", module: "overlay", size: PAGE, about: "The page's structure, on its left edge.", stories: [s("layers", "Element selected"), s("layers-search", "Searching")] },
    { id: "overlay-comments", title: "Comments on the page", module: "overlay", size: PAGE, about: "Notes for the agent travel with your edits. Review comments are shared with other people.", stories: [
      s("comment-new", "Note for the agent"), s("comment-pins", "Notes on the page"), s("comment-edit", "Changing a note"), s("pins", "Review comments"), s("pin-hot", "Review comment opened"), s("pin-place", "Choosing where to comment"), s("pin-write", "Writing a review comment"),
    ] },
    { id: "overlay-before", title: "Before", module: "overlay", size: PAGE, about: "Hold B to see the page as it was.", stories: [s("before", "Showing Before"), s("before-updating", "Updating"), s("before-missing", "No Before")] },
  ] },
  { title: "Other pages", pages: [
    { id: "popup", title: "Popup", module: "small", size: [320, 330], covers: ["Popup"], about: "Opens from the toolbar icon when the side panel is closed.", stories: [s("popup", "Popup")] },
    { id: "options", title: "Options", module: "small", size: [640, 760], covers: ["Options", "OnlineRelay"], about: "The extension's settings page.", stories: [s("empty", "First time"), s("saved", "Saved"), s("failed", "Did not save"), s("relay", "Online relay on")] },
  ] },
];
export const pages = groups.flatMap((g) => g.pages);
export const byId = (id: string) => pages.find((p) => p.id === id);
