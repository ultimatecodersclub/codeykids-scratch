// Checks a built Scratch editor (`npm run build`, then this) for the way a
// child changes a number and runs the program again: type a number into a
// block, press the green flag without pressing Enter, tap the number again
// and type another. The new number must replace the old one (2, then 4, is
// 4, not 24), with a mouse and with touch (the number pad), and the green
// flag and the stop sign must close the field's editor as Enter does. A
// variable's dropdown is checked too, as something that must not change.
//
//   node scripts/check-field-editor.mjs [dist]    (default: dist)
//
// Needs Node 22 or later (its WebSocket) and Chrome (CHROME, default the
// macOS app), which runs headless with its profile in the system's temporary
// folder (TMPDIR). Nothing leaves 127.0.0.1. Exits 1 when a check fails.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const DIST = resolve(process.argv[2] ?? "dist");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WIDTH = 1280;
const HEIGHT = 800;
// The strip above the editor stands in for the lesson page around it.
const PAGE_STRIP = 40;

// A stage with one script, its variables shown on the stage:
// when flag clicked, set [my number] to (5) (a text field),
// set [step] to (0), change [step] by (1) (a number field).
const PROJECT = JSON.stringify({
  extensions: [],
  meta: { semver: "3.0.0", vm: "0.2.0", agent: "" },
  monitors: [
    { id: "vNumber", mode: "default", opcode: "data_variable", params: { VARIABLE: "my number" }, spriteName: null, value: "5", width: 0, height: 0, x: 5, y: 5, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true },
    { id: "vStep", mode: "default", opcode: "data_variable", params: { VARIABLE: "step" }, spriteName: null, value: "0", width: 0, height: 0, x: 5, y: 35, visible: true, sliderMin: 0, sliderMax: 100, isDiscrete: true },
  ],
  targets: [
    {
      isStage: true,
      name: "Stage",
      variables: { vNumber: ["my number", "5"], vStep: ["step", "0"] },
      lists: {},
      broadcasts: {},
      blocks: {
        hat: { opcode: "event_whenflagclicked", next: "setNumber", parent: null, inputs: {}, fields: {}, shadow: false, topLevel: true, x: 40, y: 40 },
        setNumber: { opcode: "data_setvariableto", next: "setStep", parent: "hat", inputs: { VALUE: [1, "numberText"] }, fields: { VARIABLE: ["my number", "vNumber"] }, shadow: false, topLevel: false },
        numberText: { opcode: "text", next: null, parent: "setNumber", inputs: {}, fields: { TEXT: ["5"] }, shadow: true, topLevel: false },
        setStep: { opcode: "data_setvariableto", next: "changeStep", parent: "setNumber", inputs: { VALUE: [1, "stepText"] }, fields: { VARIABLE: ["step", "vStep"] }, shadow: false, topLevel: false },
        stepText: { opcode: "text", next: null, parent: "setStep", inputs: {}, fields: { TEXT: ["0"] }, shadow: true, topLevel: false },
        changeStep: { opcode: "data_changevariableby", next: null, parent: "setStep", inputs: { VALUE: [1, "stepNumber"] }, fields: { VARIABLE: ["step", "vStep"] }, shadow: false, topLevel: false },
        stepNumber: { opcode: "math_number", next: null, parent: "changeStep", inputs: {}, fields: { NUM: ["1"] }, shadow: true, topLevel: false },
      },
      comments: {},
      currentCostume: 0,
      costumes: [{ assetId: "cd21514d0531fdffb22204e0ec5ed84a", name: "backdrop1", md5ext: "cd21514d0531fdffb22204e0ec5ed84a.svg", dataFormat: "svg", rotationCenterX: 240, rotationCenterY: 180 }],
      sounds: [],
      volume: 100,
      layerOrder: 0,
      tempo: 60,
      videoTransparency: 50,
      videoState: "on",
      textToSpeechLanguage: null,
    },
  ],
});

const HOST = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; overflow: hidden; }
  #page { height: ${PAGE_STRIP}px; }
  iframe { border: 0; display: block; height: calc(100% - ${PAGE_STRIP}px); width: 100%; }
</style></head><body>
<div id="page">The lesson page</div>
<iframe id="editor"></iframe>
<script>
  const editor = document.getElementById("editor");
  editor.src = "/";
  window.messages = [];
  window.addEventListener("message", (event) => {
    if (event.source === editor.contentWindow) window.messages.push(event.data.type);
  });
  window.send = (message) => editor.contentWindow.postMessage(message, "*");
</script></body></html>`;

const TYPES = { ".css": "text/css", ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm" };

const serve = () =>
  new Promise((done) => {
    const server = createServer((request, response) => {
      const path = decodeURIComponent(new URL(request.url, "http://x").pathname);
      if (path === "/check/host.html" || path === "/check/project.json") {
        response.writeHead(200, { "Content-Type": TYPES[extname(path)] });
        response.end(path.endsWith(".html") ? HOST : PROJECT);
        return;
      }
      let file = join(DIST, normalize(path));
      if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
      if (!file.startsWith(DIST) || !existsSync(file)) {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" });
      response.end(readFileSync(file));
    });
    server.listen(0, "127.0.0.1", () => done(server));
  });

const connect = async (url) => {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = fail;
  });
  let id = 0;
  const pending = new Map();
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(data);
    const waiting = pending.get(reply.id);
    if (!waiting) return;
    pending.delete(reply.id);
    if (reply.error) waiting.fail(new Error(reply.error.message));
    else waiting.done(reply.result);
  };
  return {
    close: () => socket.close(),
    send: (method, params = {}) =>
      new Promise((done, fail) => {
        id += 1;
        pending.set(id, { done, fail });
        socket.send(JSON.stringify({ id, method, params }));
      }),
  };
};

// One fresh Chrome per check, so nothing carries over between them.
const openEditor = async (base) => {
  const profile = mkdtempSync(join(tmpdir(), "check-field-editor-"));
  const chrome = spawn(
    CHROME,
    ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--window-size=${WIDTH},${HEIGHT}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--lang=en", "about:blank"],
    { stdio: "ignore" },
  );
  // A Chrome that fails to start or to load the editor is closed, not left running.
  try {
    // Chrome writes its port to this file once it listens (the file can be
    // there, still empty, a moment before).
    const portFile = join(profile, "DevToolsActivePort");
    let port = "";
    for (let i = 0; i < 100 && !port; i += 1) {
      await sleep(100);
      if (existsSync(portFile)) port = readFileSync(portFile, "utf8").split("\n")[0].trim();
    }
    if (!port) throw new Error("Chrome did not start");
    const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((target) => target.type === "page");
    const cdp = await connect(page.webSocketDebuggerUrl);
    await cdp.send("Emulation.setDeviceMetricsOverride", { deviceScaleFactor: 1, height: HEIGHT, mobile: false, width: WIDTH });
    await cdp.send("Page.navigate", { url: `${base}/check/host.html` });

    // Runs an expression with `inside` as the editor's document.
    const evaluate = async (expression) => {
      const { exceptionDetails, result } = await cdp.send("Runtime.evaluate", {
        awaitPromise: true,
        expression: `(async () => { const inside = document.getElementById("editor").contentDocument; return (${expression}); })()`,
        returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    const waitFor = async (expression, what, seconds = 30) => {
      for (let i = 0; i < seconds * 10; i += 1) {
        const value = await evaluate(expression).catch(() => null);
        if (value) return value;
        await sleep(100);
      }
      throw new Error(`waited ${seconds} s for ${what}`);
    };
    // The centre of what the expression finds, in the window's pixels.
    const centreOf = (expression) =>
      waitFor(
        `(() => { const found = ${expression}; if (!found) return null; const r = found.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2 + (found.ownerDocument === document ? 0 : ${PAGE_STRIP})] : null; })()`,
        expression,
        10,
      );

    await waitFor(`window.messages.includes("ready")`, "the editor to start", 120);
    await evaluate(`(window.send({ type: "load", url: location.origin + "/check/project.json" }), true)`);
    await waitFor(`window.messages.includes("loaded")`, "the project to load");
    await sleep(1500);

    const editor = {
      evaluate,
      close: () => {
        cdp.close();
        chrome.kill();
      },
      click: async ([x, y]) => {
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await cdp.send("Input.dispatchMouseEvent", { button: "left", buttons: 1, clickCount: 1, type: "mousePressed", x, y });
        await cdp.send("Input.dispatchMouseEvent", { button: "left", buttons: 0, clickCount: 1, type: "mouseReleased", x, y });
        await sleep(400);
      },
      tap: async ([x, y]) => {
        await cdp.send("Input.dispatchTouchEvent", { touchPoints: [{ x, y }], type: "touchStart" });
        await sleep(50);
        await cdp.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
        await sleep(400);
      },
      touchScreen: () => cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }),
      type: async (text) => {
        await cdp.send("Input.insertText", { text });
        await sleep(250);
      },
      // A block's editable field (by the block's id), the green flag, the stop
      // sign, a key of the number pad, and the strip of lesson page.
      field: (blockId) => centreOf(`inside.querySelector('.blocklySvg g[data-id="${blockId}"] .blocklyEditableField')`),
      flag: () => centreOf(`inside.querySelector('[class*="green-flag_green-flag"]')`),
      stop: () => centreOf(`inside.querySelector('[class*="stop-all_stop-all"]')`),
      numPadKey: (key) => centreOf(`[...inside.querySelectorAll('.blocklyDropDownDiv .blocklyNumPadButton')].find((b) => b.title === ${JSON.stringify(key)})`),
      page: () => centreOf(`document.getElementById("page")`),
      // A block's own dropdown (not one of the blocks inside it), and an item
      // of the menu it opened.
      dropdown: (blockId) => centreOf(`inside.querySelector('.blocklySvg g[data-id="${blockId}"]').querySelector(':scope > .blocklyEditableField')`),
      menuItem: (text) => centreOf(`[...inside.querySelectorAll('.blocklyDropDownDiv .blocklyMenuItem')].find((item) => item.textContent.trim() === ${JSON.stringify(text)})`),
      // The field's editor as it is now, and what the stage shows.
      state: () =>
        evaluate(`(() => {
          const div = inside.querySelector(".blocklyWidgetDiv");
          const input = div && div.style.display !== "none" ? div.querySelector("input.blocklyHtmlInput") : null;
          const pad = inside.querySelector(".blocklyDropDownDiv");
          const monitors = {};
          for (const monitor of inside.querySelectorAll('[class*="monitor_default-monitor"]')) {
            const label = monitor.querySelector('[class*="monitor_label"]');
            const value = monitor.querySelector('[class*="monitor_value"]');
            if (label && value) monitors[label.textContent.trim()] = value.textContent.trim();
          }
          return {
            open: !!input,
            value: input ? input.value : null,
            selected: input ? input.value.slice(input.selectionStart, input.selectionEnd) : null,
            focused: !!input && inside.activeElement === input,
            numPad: !!pad && pad.style.display !== "none" && pad.style.opacity !== "0" && !!pad.querySelector(".blocklyNumPadButton"),
            monitors,
            fields: Object.fromEntries(["numberText", "stepNumber"].map((id) => [id, inside.querySelector('.blocklySvg g[data-id="' + id + '"] .blocklyEditableField')?.textContent.replace(/\\u00a0/g, " ").trim()])),
          };
        })()`),
    };
    return editor;
  } catch (error) {
    chrome.kill();
    throw error;
  }
};

// Each check is what a child does; `expect` records what must hold.
const CHECKS = {
  "mouse: type, green flag, tap the number again, type": async (editor, expect) => {
    await editor.click(await editor.field("numberText"));
    await editor.type("2");
    await editor.click(await editor.flag());
    await sleep(800);
    let state = await editor.state();
    expect(!state.open, "the green flag closes the field's editor", state);
    expect(state.monitors["my number"] === "2", "the program runs with the typed 2", state);

    await editor.click(await editor.field("numberText"));
    state = await editor.state();
    expect(state.open && state.selected === "2", "tapping the number again selects all of it", state);
    await editor.type("4");
    await editor.click(await editor.flag());
    await sleep(800);
    state = await editor.state();
    expect(state.fields.numberText === "4", "the new 4 replaces the 2 (not 24)", state);
    expect(state.monitors["my number"] === "4", "the program runs with 4", state);
  },

  "mouse: the stop sign closes the editor and keeps the number": async (editor, expect) => {
    await editor.click(await editor.field("stepNumber"));
    await editor.type("3");
    await editor.click(await editor.stop());
    await sleep(500);
    const state = await editor.state();
    expect(!state.open, "the stop sign closes the field's editor", state);
    expect(state.fields.stepNumber === "3", "the typed 3 is kept", state);
  },

  "mouse: an editor left open (the lesson page clicked) selects all when clicked": async (editor, expect) => {
    await editor.click(await editor.field("numberText"));
    await editor.type("7");
    await editor.click(await editor.page());
    let state = await editor.state();
    expect(state.open && !state.focused, "clicking the lesson page leaves the editor open, unfocused", state);
    await editor.click(await editor.field("numberText"));
    state = await editor.state();
    expect(state.open && state.focused && state.selected === "7", "clicking the number selects all of it", state);
    await editor.type("8");
    state = await editor.state();
    expect(state.value === "8", "typing replaces it", state);
    // A click inside the editor that is already focused still places the caret.
    await editor.click(await editor.field("numberText"));
    state = await editor.state();
    expect(state.open && state.selected === "", "a second click places the caret, as before", state);
  },

  "mouse: a dropdown still picks, and the green flag runs with it": async (editor, expect) => {
    // change [step] by (1) becomes change [my number] by (1).
    await editor.click(await editor.dropdown("changeStep"));
    await editor.click(await editor.menuItem("my number"));
    await editor.click(await editor.flag());
    await sleep(800);
    const state = await editor.state();
    expect(state.monitors["my number"] === "6" && state.monitors.step === "0", "the picked variable is the one changed (my number 6, step 0)", state);
  },

  "touch: number pad, green flag, tap again, number pad": async (editor, expect) => {
    await editor.touchScreen();
    await editor.tap(await editor.field("stepNumber"));
    let state = await editor.state();
    expect(state.open && state.numPad && state.selected === "1", "a tap opens the number pad with the 1 selected", state);
    await editor.tap(await editor.numPadKey("2"));
    await editor.tap(await editor.flag());
    await sleep(800);
    state = await editor.state();
    expect(!state.open && !state.numPad, "the green flag closes the editor and the number pad", state);
    expect(state.monitors.step === "2", "the program runs with the typed 2", state);

    await editor.tap(await editor.field("stepNumber"));
    state = await editor.state();
    expect(state.open && state.numPad && state.selected === "2", "tapping the number again selects all of it", state);
    await editor.tap(await editor.numPadKey("4"));
    await editor.tap(await editor.flag());
    await sleep(800);
    state = await editor.state();
    expect(state.fields.stepNumber === "4" && state.monitors.step === "4", "the new 4 replaces the 2 (not 24)", state);
  },

  "touch: a text field left open (the lesson page tapped) selects all when tapped": async (editor, expect) => {
    await editor.touchScreen();
    await editor.tap(await editor.field("numberText"));
    await editor.type("6");
    await editor.tap(await editor.page());
    let state = await editor.state();
    expect(state.open && !state.focused, "tapping the lesson page leaves the editor open, unfocused", state);
    await editor.tap(await editor.field("numberText"));
    state = await editor.state();
    expect(state.open && state.selected === "6", "tapping the number selects all of it", state);
    await editor.type("9");
    state = await editor.state();
    expect(state.value === "9", "typing replaces it", state);
  },
};

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
let failed = 0;
for (const [name, check] of Object.entries(CHECKS)) {
  const misses = [];
  const expect = (ok, what, state) => {
    if (!ok) misses.push(`${what}: ${JSON.stringify(state)}`);
  };
  let editor;
  try {
    editor = await openEditor(base);
    await check(editor, expect);
  } catch (error) {
    misses.push(String(error));
  } finally {
    editor?.close();
  }
  failed += misses.length ? 1 : 0;
  console.log(`${misses.length ? "FAIL" : "ok  "} ${name}`);
  for (const miss of misses) console.log(`     ${miss}`);
}
server.close();
process.exit(failed ? 1 : 0);
