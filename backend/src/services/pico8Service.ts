const MAX_GAME_BYTES = 8 * 1024 * 1024;
const MAX_GAME_FILES = 8;
const FILE_NAME = /^[a-z0-9][a-z0-9_. -]{0,114}\.(html|js|wasm)$/i;
const WIDGET_ORIGIN = "https://www.lexaloffle.com";

export function pico8WidgetUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || !["www.lexaloffle.com", "lexaloffle.com"].includes(url.hostname) ||
        url.port || url.username || url.password ||
        !["/bbs/", "/bbs/index.php", "/bbs/widget.php"].includes(url.pathname)) return null;
    const [pid, ...duplicates] = url.searchParams.getAll("pid");
    if (duplicates.length || !pid || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(pid)) return null;
    return `${WIDGET_ORIGIN}/bbs/widget.php?pid=${pid}`;
  } catch {
    return null;
  }
}

// Lexaloffle decides per cart whether its widget can run inside an embed. When it can't,
// the widget's play button is only a link out to the BBS, which our sandboxed frame blocks.
export function widgetPlaysInline(html: string): boolean {
  return /onclick\s*=\s*["']\s*activate_p8_player\(/i.test(html);
}

// Fetches the widget and reports whether its cart plays inline, or null if Lexaloffle couldn't be reached.
export async function checkPico8Widget(widgetUrl: string): Promise<boolean | null> {
  try {
    const response = await fetch(widgetUrl, { signal: AbortSignal.timeout(8000), redirect: "error" });
    if (!response.ok) return response.status === 404 ? false : null;
    return widgetPlaysInline(await response.text());
  } catch {
    return null;
  }
}

export function gameFileType(name: string): string | null {
  switch (FILE_NAME.exec(name)?.[1]?.toLowerCase()) {
    case "html": return "text/html; charset=utf-8";
    case "js": return "text/javascript; charset=utf-8";
    case "wasm": return "application/wasm";
    default: return null;
  }
}

export function centerPico8Export(html: string): string {
  if (!/\bid=["']p8_frame_0["']/i.test(html)) return html;
  // The stock player moves the frame out of body_0 during touch play.
  const style = `<style>
    #body_0:has(> #p8_frame_0) { display: grid; min-height: 100vh; align-content: center; }
    #body_0 > #p8_frame_0 { width: 100%; }
  </style>`;
  return html.replace(/<head\b[^>]*>/i, (head) => head + style);
}

export function readGameFiles(value: unknown) {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_GAME_FILES) {
    return { error: "Upload the exported HTML and JavaScript, plus any WASM files (up to 8 files)." };
  }

  let size = 0;
  let hasScript = false;
  const files = new Map<string, Buffer<ArrayBuffer>>();
  for (const file of value) {
    const { name, data } = file ?? {};
    const type = typeof name === "string" ? gameFileType(name) : null;
    if (!type || typeof data !== "string" || !data.length) {
      return { error: "Select nonempty .html, .js, or .wasm files with simple filenames." };
    }
    if (data.length > Math.ceil(MAX_GAME_BYTES / 3) * 4) {
      return { error: "The game export must be 8 MB or smaller in total." };
    }
    const content = Buffer.from(data, "base64");
    if (content.toString("base64") !== data) return { error: "Invalid game file data." };
    size += content.length;
    if (size > MAX_GAME_BYTES) return { error: "The game export must be 8 MB or smaller in total." };

    const storedName = type.startsWith("text/html") ? "index.html" : name;
    if (files.has(storedName)) return { error: "Upload one HTML file and give each game file a unique name." };
    if (type.startsWith("text/javascript")) hasScript = true;
    files.set(storedName, content);
  }
  if (!files.has("index.html") || !hasScript) {
    return { error: "The game export needs one HTML file and at least one JavaScript file." };
  }
  return { files: Array.from(files, ([name, content]) => ({ name, content })) };
}
