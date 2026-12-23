import { expect, test, type Locator, type Page } from "@playwright/test";
import type { DrawingInteractionTestHarness } from "../../src/components/chart/drawing/testing/testHarnessTypes";
import { ownMarket, ownPhase2Indicators, phase2PanesSettled } from "./ownMarket";

declare global {
  interface Window {
    __drawingInteractionTest?: DrawingInteractionTestHarness;
  }
}

const FIXTURE_URL = "/?chartFixture=900&chartFixtureTail=500&chartBenchmarkProfile=phase2";

async function drawingSnapshot(page: Page) {
  return page.evaluate(() => {
    if (!window.__drawingInteractionTest) {
      throw new Error("Drawing test harness unavailable");
    }
    return window.__drawingInteractionTest.snapshot();
  });
}

/** Centre of the first drawing's text, or of "+ Add text" in its place. */
async function textCentre(page: Page) {
  const read = () => page.evaluate(() => {
    const harness = window.__drawingInteractionTest!;
    const text = harness.placedText(harness.snapshot().drawings[0].id);
    if (!text) return null;
    const cx = text.x + text.width / 2, cy = text.y + text.height / 2;
    return { x: cx, y: cy };
  });
  await expect.poll(read).not.toBeNull();
  return (await read())!;
}

/** Hovers the selected drawing's edge so that "+ Add text" shows, and clicks it. */
async function clickAddText(page: Page) {
  const edge = await page.evaluate(() => {
    const harness = window.__drawingInteractionTest!;
    const [a, b] = harness.projectDrawing(harness.snapshot().selectedDrawingId!)!;
    return { x: a.x + (b.x - a.x) * 0.25, y: a.y };
  });
  await page.mouse.move(edge.x, edge.y, { steps: 3 });
  const { x, y } = await textCentre(page);
  await page.mouse.move(x, y, { steps: 3 });
  await page.mouse.click(x, y);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/push/**", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  await ownMarket(page);
  await ownPhase2Indicators(page);
  await page.goto(FIXTURE_URL, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForFunction(() =>
    Boolean(window.__drawingInteractionTest && window.__chartInteractionTest),
  );
  await phase2PanesSettled(page);
  await page.evaluate(() => window.__drawingInteractionTest?.clear());
});

test("all persistent tools register and satisfy the executable adapter contract", async ({ page }) => {
  for (let iteration = 0; iteration < 3; iteration++) {
    const audit = await page.evaluate(() =>
      window.__drawingInteractionTest!.auditAdapters(),
    );
    expect(audit.expectedToolIds).toHaveLength(89);
    expect(audit.registeredToolIds).toEqual(audit.expectedToolIds);
    expect(audit.fixtureToolIds).toEqual(audit.expectedToolIds);
    expect(audit.errors).toEqual([]);
  }
});

test("all cursor tools activate and own their distinct chart behavior", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const point = {
    x: pane.x + pane.width * 0.48,
    y: pane.y + pane.height * 0.48,
  };
  const cursors = [
    ["Cross", "crosshair"],
    ["Horizontal cursor", "horizontalCursor"],
    ["Vertical cursor", "verticalCursor"],
    ["Dot", "dotCursor"],
    ["Arrow", "cursor"],
    ["Demonstration", "demonstrationCursor"],
    ["Magic", "magicCursor"],
    ["Eraser", "eraser"],
  ] as const;

  for (const [label, id] of cursors) {
    await page.getByRole("button", { name: "Cursors", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(`^${label}\\b`) }).last().click();
    await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe(id);
  }

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Dot\b/ }).last().click();
  await page.mouse.move(point.x, point.y);
  // TradingView: Dot and Magic are pointer images on the panes, not overlay marks.
  const paneCursor = () => page.locator("[data-chart-cursor]").first().evaluate(
    (node) => getComputedStyle(node).getPropertyValue("--chart-pane-cursor"),
  );
  await expect.poll(paneCursor).toContain("11 11");
  await expect(page.locator("[data-cursor-mode-overlay] circle")).toHaveCount(0);

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Magic\b/ }).last().click();
  await page.mouse.move(point.x, point.y);
  await expect.poll(paneCursor).toContain("data:image/svg+xml");

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Horizontal cursor\b/ }).last().click();
  await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe("horizontalCursor");

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Demonstration\b/ }).last().click();
  await page.mouse.move(point.x, point.y);
  await expect(page.locator("[data-cursor-mode-overlay] circle")).toHaveCount(1);
  await page.keyboard.down("Alt");
  await page.mouse.move(point.x - 30, point.y - 20);
  await page.mouse.down();
  const crosshairAt = async () => page.evaluate(() => window.__chartInteractionTest!.snapshot().lastCrosshairTime);
  const rangeBefore = await page.evaluate(() => window.__chartInteractionTest!.snapshot().actualLogicalRange);
  const crosshairBefore = await crosshairAt();
  await page.mouse.move(point.x + 30, point.y + 20, { steps: 4 });
  // TradingView: the crosshair stays on the pointer during the stroke and the chart does not pan.
  await expect.poll(crosshairAt).toBeGreaterThan(crosshairBefore ?? Number.POSITIVE_INFINITY);
  expect(await page.evaluate(() => window.__chartInteractionTest!.snapshot().actualLogicalRange)).toEqual(rangeBefore);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(page.locator("[data-cursor-mode-overlay] polyline")).toHaveCount(1);
  expect((await drawingSnapshot(page)).drawings).toHaveLength(0);
});

test("Phase 8 Wave A range, cycle, and inline-text gestures commit transactionally", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const a = { x: pane.x + pane.width * 0.28, y: pane.y + pane.height * 0.66 };
  const b = { x: pane.x + pane.width * 0.58, y: pane.y + pane.height * 0.36 };

  await page.getByRole("button", { name: "Forecasting and measurement tools", exact: true }).click();
  await page.getByRole("button", { name: /^Date and price range\b/ }).last().click();
  await page.mouse.click(a.x, a.y); await page.mouse.click(b.x, b.y);

  await page.getByRole("button", { name: "Patterns", exact: true }).click();
  await page.getByRole("button", { name: /^Cyclic lines\b/ }).last().click();
  await page.mouse.click(a.x + 40, a.y); await page.mouse.click(b.x + 40, b.y);

  await page.getByRole("button", { name: "Annotation tools", exact: true }).click();
  await page.getByRole("button", { name: /^Text\b/ }).last().click();
  await page.mouse.click(a.x, b.y);
  const editor = page.locator("[data-inline-text-editor]");
  // TradingView: Enter inserts a newline, Escape (or a click away) commits.
  await editor.fill("Wave A note"); await editor.press("Escape");

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((drawing) => drawing.tool))
    .toEqual(["datePriceRange", "cyclicLines", "text"]);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((drawing) => drawing.tool))
    .toEqual(["datePriceRange", "cyclicLines"]);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[2]?.text).toBe("Wave A note");
});

test("Phase 8 Wave B level, radial, grid, and pitchfork gestures use manifest contracts", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const a = { x: pane.x + pane.width * 0.24, y: pane.y + pane.height * 0.66 };
  const b = { x: pane.x + pane.width * 0.48, y: pane.y + pane.height * 0.36 };
  const c = { x: pane.x + pane.width * 0.64, y: pane.y + pane.height * 0.56 };
  const create = async (
    group: "Gann and Fibonacci tools" | "Trend tools",
    name: RegExp,
    points: typeof a[],
  ) => {
    await page.getByRole("button", { name: group, exact: true }).click();
    await page.getByRole("button", { name }).click();
    for (const point of points) await page.mouse.click(point.x, point.y);
  };
  // tradingview.com flyout names are sentence case (2026-12-14).
  await create("Gann and Fibonacci tools", /^Fib channel\b/, [a,b,c]);
  await create("Gann and Fibonacci tools", /^Fib speed resistance fan\b/, [a,b]);
  await create("Gann and Fibonacci tools", /^Fib circles\b/, [a,b]);
  // Gann tools are hidden from the Fibonacci flyout; Fib wedge takes 3 clicks like TradingView.
  await create("Gann and Fibonacci tools", /^Fib wedge\b/, [a,b,c]);
  await create("Gann and Fibonacci tools", /^Pitchfan\b/, [a,b,c]);
  await create("Trend tools", /^Pitchfork\b/, [a,b,c]);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((drawing) => drawing.tool))
    .toEqual(["fibChannel","fibSpeedFan","fibCircles","fibWedge","pitchfan","pitchfork"]);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(5);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(6);
});

test("Phase 8 Wave C harmonic, Elliott, and cycle gestures use fixed manifest topologies", async ({ page }) => {
  const chart=await page.evaluate(()=>window.__chartInteractionTest!.snapshot());const pane=chart.paneBoxes[0];
  const points=Array.from({length:7},(_,index)=>({x:pane.x+pane.width*(.18+index*.09),y:pane.y+pane.height*(index%2===0?.65:.35)}));
  const create=async(name:RegExp,count:number)=>{await page.getByRole("button",{name:"Patterns",exact:true}).click();await page.getByRole("button",{name}).click();for(const point of points.slice(0,count))await page.mouse.click(point.x,point.y);};
  await create(/^ABCD pattern\b/,4);
  await create(/^Head and shoulders\b/,7);
  await create(/^Elliott impulse wave\b/,6);
  await create(/^Time cycles\b/,2);
  await expect.poll(async()=>(await drawingSnapshot(page)).drawings.map((drawing)=>drawing.tool)).toEqual(["abcdPattern","headShouldersPattern","elliottImpulse","timeCycles"]);
  await expect.poll(async()=>(await drawingSnapshot(page)).machineState).toBe("Idle");
  await expect.poll(async()=>(await drawingSnapshot(page)).activeTool).toBe("crosshair");
  await expect.poll(async()=>(await drawingSnapshot(page)).history.lastUndoLabel).toBe("Create Drawing");
  await page.keyboard.press("Control+z");
  await expect.poll(async()=>(await drawingSnapshot(page)).drawings.length).toBe(3);
  await page.keyboard.press("Control+Shift+z");await expect.poll(async()=>(await drawingSnapshot(page)).drawings.length).toBe(4);
});

test("Phase 8 Wave D data, projection, and rich-content gestures persist their contracts", async ({ page }) => {
  const chart=await page.evaluate(()=>window.__chartInteractionTest!.snapshot());const pane=chart.paneBoxes[0];
  const a={x:pane.x+pane.width*.24,y:pane.y+pane.height*.62},b={x:pane.x+pane.width*.62,y:pane.y+pane.height*.36};
  await page.getByRole("button",{name:"Magnets",exact:true}).click();await page.getByRole("menuitemradio",{name:"Strong magnet",exact:true}).click();
  const create=async(group:"Trend tools"|"Forecasting and measurement tools"|"Annotation tools",name:RegExp,points:(typeof a)[])=>{await page.getByRole("button",{name:group,exact:true}).click();await page.getByRole("button",{name}).click();for(const point of points)await page.mouse.click(point.x,point.y);};
  // TradingView groups Anchored VWAP with the volume-based measurement tools.
  await create("Forecasting and measurement tools",/^Anchored VWAP\b/,[a]);
  await create("Trend tools",/^Regression trend\b/,[a,b]);
  await create("Forecasting and measurement tools",/^Fixed range volume profile\b/,[a,b]);
  // TradingView's Position forecast takes two clicks (source, target).
  await create("Forecasting and measurement tools",/^Position forecast\b/,[a,b]);
  // TradingView's Image tool opens its upload dialog instead of waiting for a click.
  await create("Annotation tools",/^Image\b/,[]);
  const png=Buffer.from(await page.evaluate(()=>{const canvas=document.createElement("canvas");canvas.width=40;canvas.height=20;canvas.getContext("2d")!.fillRect(0,0,40,20);return canvas.toDataURL("image/png").split(",")[1];}),"base64");
  const imageDialog=page.locator("[data-image-upload-dialog]");
  await imageDialog.locator("input[type=file]").setInputFiles({name:"probe.png",mimeType:"image/png",buffer:png});
  await imageDialog.getByRole("button",{name:"Ok",exact:true}).click();
  await expect(imageDialog).toHaveCount(0);
  await expect.poll(async()=>{const drawings=(await drawingSnapshot(page)).drawings;return drawings.map(d=>({tool:d.tool,samples:d.dataSnapshot?.samples.length??0,text:d.text??""}));}).toEqual([
    {tool:"anchoredVWAP",samples:expect.any(Number),text:""},{tool:"regressionTrend",samples:expect.any(Number),text:""},{tool:"fixedVolumeProfile",samples:expect.any(Number),text:""},{tool:"forecast",samples:0,text:""},{tool:"image",samples:0,text:""},
  ]);
  const drawings=(await drawingSnapshot(page)).drawings;expect(drawings.slice(0,3).every(d=>(d.dataSnapshot?.samples.length??0)>0)).toBe(true);
});

test("settings dialog exposes keyboard semantics and returns focus on Escape", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.62, y: pane.y + pane.height * 0.35 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const created = await drawingSnapshot(page);
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(
    projected![0].x + (projected![1].x - projected![0].x) * 0.75,
    projected![0].y + (projected![1].y - projected![0].y) * 0.75,
  );

  const settingsButton = page.getByRole("button", { name: "Settings", exact: true });
  await settingsButton.focus();
  await settingsButton.click();
  const dialog = page.getByRole("dialog", { name: "Trendline settings" });
  await expect(dialog).toBeFocused();
  await expect(dialog.getByRole("tab", { name: "style", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("tablist", { name: "Drawing settings sections" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(settingsButton).toBeFocused();
});

test("rectangle resize and generic double-click settings preserve chart state", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = {
    x: pane.x + pane.width * 0.28,
    y: pane.y + pane.height * 0.68,
  };
  const second = {
    x: pane.x + pane.width * 0.62,
    y: pane.y + pane.height * 0.38,
  };

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await page.mouse.click(second.x, second.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  let snapshot = await drawingSnapshot(page);
  const drawingId = snapshot.drawings[0].id;
  const originalPoints = snapshot.drawings[0].points;
  if (snapshot.activeTool !== "crosshair") {
    await page.getByRole("button", { name: "Cursors", exact: true }).click();
    await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  }
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    drawingId,
  );
  expect(projected).toHaveLength(2);

  // Unselected, only its lines select it; the fill pans the chart
  // (TradingView). Then resize through one of the virtual corner handles.
  await page.mouse.click(pane.x + pane.width * 0.15, pane.y + pane.height * 0.2);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBe(null);
  await page.mouse.click(
    projected![0].x + (projected![1].x - projected![0].x) * 0.25,
    projected![0].y + (projected![1].y - projected![0].y) * 0.25,
  );
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBe(null);
  await page.mouse.click(
    projected![0].x + (projected![1].x - projected![0].x) * 0.25,
    projected![0].y,
  );
  await expect.poll(async () =>
    (await drawingSnapshot(page)).selectedDrawingId
  ).toBe(drawingId);
  const handleHit = await page.evaluate(
    ({ x, y }) => window.__drawingInteractionTest!.inspectClientPoint(x, y),
    projected![0],
  );
  expect(handleHit.overDrawingUi).toBe(false);
  expect(
    handleHit.hits.some((hit) =>
      hit.id === drawingId && hit.anchorIndex != null && hit.anchorIndex >= 0
    ),
  ).toBe(true);
  await page.mouse.move(projected![0].x, projected![0].y);
  await page.mouse.down();
  await expect.poll(async () =>
    (await drawingSnapshot(page)).machineState
  ).toBe("ResizingHandle");
  await page.mouse.move(projected![0].x - 30, projected![0].y + 24, {
    steps: 4,
  });
  await page.mouse.up();
  await expect.poll(async () =>
    (await drawingSnapshot(page)).history.lastUndoLabel
  ).toBe("Move Drawing");
  snapshot = await drawingSnapshot(page);
  expect(snapshot.drawings).toHaveLength(1);
  expect(snapshot.drawings[0].points).not.toEqual(originalPoints);

  const resized = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    drawingId,
  );
  const body = {
    x: resized![0].x + (resized![1].x - resized![0].x) * 0.25,
    y: resized![0].y + (resized![1].y - resized![0].y) * 0.25,
  };
  const drawingBeforeDoubleClick = await drawingSnapshot(page);
  const chartBeforeDoubleClick = await page.evaluate(() =>
    window.__chartInteractionTest!.snapshot()
  );
  await page.mouse.dblclick(body.x, body.y);

  await expect(
    page.getByRole("dialog", { name: "Rectangle settings" }),
  ).toBeVisible();
  const drawingAfterDoubleClick = await drawingSnapshot(page);
  const chartAfterDoubleClick = await page.evaluate(() =>
    window.__chartInteractionTest!.snapshot()
  );
  expect(drawingAfterDoubleClick.drawings).toEqual(
    drawingBeforeDoubleClick.drawings,
  );
  expect(drawingAfterDoubleClick.history).toEqual(
    drawingBeforeDoubleClick.history,
  );
  expect(drawingAfterDoubleClick.machineState).toBe("Idle");
  expect(chartAfterDoubleClick.visibleTimeRange).toEqual(
    chartBeforeDoubleClick.visibleTimeRange,
  );
  expect(chartAfterDoubleClick.barSpacing).toBe(
    chartBeforeDoubleClick.barSpacing,
  );
  expect(chartAfterDoubleClick.priceScaleRanges).toEqual(
    chartBeforeDoubleClick.priceScaleRanges,
  );
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("dialog", { name: "Rectangle settings" }),
  ).toHaveCount(0);
});

test("save-template dialog validates, saves, reselects, and deletes a preset", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.62, y: pane.y + pane.height * 0.35 };
  const presetName = "Browser behavior preset";

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const created = await drawingSnapshot(page);
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(
    projected![0].x + (projected![1].x - projected![0].x) * 0.75,
    projected![0].y + (projected![1].y - projected![0].y) * 0.75,
  );

  const templates = page.getByRole("button", { name: "Templates", exact: true });
  await templates.click();
  await page.getByRole("button", { name: /Save as template/ }).click();
  let dialog = page.getByRole("dialog", { name: "Save drawing template" });
  await expect(dialog).toBeVisible();
  const nameInput = dialog.getByRole("textbox", { name: "New template name" });
  await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await nameInput.fill(`  ${presetName}  `);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await templates.click();
  await expect(page.getByRole("button", { name: presetName, exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Save as template/ }).click();
  dialog = page.getByRole("dialog", { name: "Save drawing template" });
  await dialog.getByRole("button", { name: "Show saved templates" }).click();
  await dialog.getByRole("button", { name: presetName, exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "New template name" })).toHaveValue(presetName);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await templates.click();
  await page.getByRole("button", { name: `Delete ${presetName}` }).click();
  await templates.click();
  await templates.click();
  await expect(page.getByRole("button", { name: presetName, exact: true })).toHaveCount(0);
});

test("a template saved from a labelled line gives its text to the next line", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const at = (x: number, y: number) => ({ x: pane.x + pane.width * x, y: pane.y + pane.height * y });
  const drawLine = async (start: { x: number; y: number }, end: { x: number; y: number }) => {
    await page.getByRole("button", { name: "Trend tools", exact: true }).click();
    await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
    await page.mouse.click(start.x, start.y);
    await page.mouse.click(end.x, end.y);
  };
  const templates = page.getByRole("button", { name: "Templates", exact: true });

  await drawLine(at(0.25, 0.3), at(0.6, 0.3));
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Trendline settings" });
  await settings.getByRole("tab", { name: "text", exact: true }).click();
  await settings.getByPlaceholder("Add text").fill("34324242");
  await settings.getByRole("button", { name: "Ok", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.text).toBe("34324242");
  await templates.click();
  await page.getByRole("button", { name: /Save as template/ }).click();
  const dialog = page.getByRole("dialog", { name: "Save drawing template" });
  await dialog.getByRole("textbox", { name: "New template name" }).fill("Labelled line");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();

  await drawLine(at(0.25, 0.7), at(0.6, 0.7));
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);
  expect((await drawingSnapshot(page)).drawings[1]?.text ?? "").toBe("");
  await templates.click();
  await page.getByRole("button", { name: "Labelled line", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[1]?.text).toBe("34324242");
});

test("fixed drawing targets create independent price-alert snapshots", async ({ page }) => {
  await page.evaluate(() =>
    window.__drawingInteractionTest!.changeSymbol("EURUSD")
  );
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const anchor = { x: pane.x + pane.width * 0.42, y: pane.y + pane.height * 0.46 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Horizontal line\b/ }).last().click();
  await page.mouse.click(anchor.x, anchor.y);
  const created = await drawingSnapshot(page);
  const id = created.drawings[0].id;
  // Click the line where it is now: the price scale can still settle after
  // the symbol switch, so a projection taken once goes stale.
  const lineY = async () => (await page.evaluate(
    (drawingId) => window.__drawingInteractionTest!.projectDrawing(drawingId),
    id,
  ))![0].y;

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(pane.x + pane.width * 0.64, await lineY());
  // tradingview.com names the floating-toolbar button "Add Alert".
  await page.locator("[data-drawing-toolbar][data-chart-popup]").getByRole("button", { name: "Add Alert", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Create drawing alert" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "Drawing alert target" })).toContainText("Price level");
  await dialog.getByRole("button", { name: "Create alert", exact: true }).click();

  const center = page.getByRole("dialog", { name: "Alert Center" });
  await expect(center.getByText("Drawing · Price level", { exact: true })).toBeVisible();
  // Close through the backdrop. Alert evaluation may legitimately add a
  // top-right toast over the drawer's Close button in this same frame.
  await page.mouse.click(20, page.viewportSize()!.height / 2);
  await expect(center).toHaveCount(0);

  await page.mouse.click(pane.x + pane.width * 0.64, await lineY());
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
  // A just-triggered alert toast can overlap this top-right toolbar button.
  // Dispatch through the element so the snapshot contract is not coupled to
  // the toast's dismissal timer.
  await page.getByRole("button", { name: /^Alerts\b/ }).evaluate(
    (button: HTMLButtonElement) => button.click(),
  );
  await expect(page.getByRole("dialog", { name: "Alert Center" }).getByText("Drawing · Price level", { exact: true })).toBeVisible();
});

test("object tree groups, renames, locks, hides, and undo-redoes as one group action", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const points = [
    { x: pane.x + pane.width * 0.22, y: pane.y + pane.height * 0.68 },
    { x: pane.x + pane.width * 0.43, y: pane.y + pane.height * 0.42 },
    { x: pane.x + pane.width * 0.51, y: pane.y + pane.height * 0.65 },
    { x: pane.x + pane.width * 0.72, y: pane.y + pane.height * 0.37 },
  ];
  await page.getByRole("button", { name: "Keep drawing", exact: true }).click();
  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  for (const point of points) await page.mouse.click(point.x, point.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);

  await page.getByRole("button", { name: "Object tree", exact: true }).click();
  const tree = page.locator("[data-object-tree]");
  await expect(tree).toBeVisible();
  const rows = tree.locator("[data-object-id]");
  await expect(rows).toHaveCount(2);
  await rows.nth(0).click({ position: { x: 12, y: 16 } });
  await rows.nth(1).click({ modifiers: ["Control"], position: { x: 12, y: 16 } });
  // Runtime connection toasts occupy the same top-right pixels in CI; this
  // control is already asserted visible/enabled, so dispatch directly.
  await tree.getByRole("button", { name: "Group selected", exact: true })
    .evaluate((button: HTMLButtonElement) => button.click());
  await expect(tree.locator("[data-object-group]")).toHaveCount(1);
  await page.keyboard.press("Control+z");
  await expect(tree.locator("[data-object-group]")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  const group = tree.locator("[data-object-group]");
  await expect(group).toHaveCount(1);

  await group.getByRole("button", { name: "Rename", exact: true }).first().click();
  const rename = group.getByRole("textbox", { name: "Rename group", exact: true });
  await rename.fill("Breakout setup");
  await rename.press("Enter");
  await expect(group).toContainText("Breakout setup");
  await group.getByRole("button", { name: "Hide", exact: true }).first().click();
  await group.getByRole("button", { name: "Lock", exact: true }).first().click();
  await expect.poll(async () => {
    const drawings = (await drawingSnapshot(page)).drawings;
    return drawings.every((drawing) =>
      drawing.group?.name === "Breakout setup" &&
      drawing.visible === false &&
      drawing.locked === true
    );
  }).toBe(true);
});

test("drawing sync defaults persist and a group changes scope in one undoable action", async ({ page }) => {
  await page.getByRole("button", { name: "Object tree", exact: true }).click();
  await expect(page.getByRole("button", { name: "New drawings: No sync", exact: true })).toBeVisible();

  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const points = [
    { x: pane.x + pane.width * 0.24, y: pane.y + pane.height * 0.67 },
    { x: pane.x + pane.width * 0.43, y: pane.y + pane.height * 0.43 },
    { x: pane.x + pane.width * 0.53, y: pane.y + pane.height * 0.64 },
    { x: pane.x + pane.width * 0.72, y: pane.y + pane.height * 0.38 },
  ];
  await page.getByRole("button", { name: "Keep drawing", exact: true }).click();
  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  for (const point of points) await page.mouse.click(point.x, point.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((drawing) => drawing.sync?.mode)).toEqual(["chart-only", "chart-only"]);

  const tree = page.locator("[data-object-tree]");
  const rows = tree.locator("[data-object-id]");
  await rows.nth(0).click({ position: { x: 12, y: 16 } });
  await rows.nth(1).click({ modifiers: ["Control"], position: { x: 12, y: 16 } });
  await tree.getByRole("button", { name: "Group selected", exact: true })
    .evaluate((button: HTMLButtonElement) => button.click());
  const group = tree.locator("[data-object-group]");
  const groupHeader = group.locator(":scope > div").first();
  await groupHeader.getByRole("button", { name: "Sync: chart-only", exact: true }).click();
  await groupHeader.getByRole("button", { name: /^Sync globally / }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.every((drawing) => drawing.sync?.mode === "global")).toBe(true);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.every((drawing) => drawing.sync?.mode === "chart-only")).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  if (!(await page.locator("[data-object-tree]").isVisible())) {
    await page.getByRole("button", { name: "Object tree", exact: true }).click();
  }
  await expect(page.getByRole("button", { name: "New drawings: No sync", exact: true })).toBeVisible();
});

test("selected and all drawing bulk actions are single undoable transactions", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const points = [
    { x: pane.x + pane.width * 0.23, y: pane.y + pane.height * 0.68 },
    { x: pane.x + pane.width * 0.43, y: pane.y + pane.height * 0.42 },
    { x: pane.x + pane.width * 0.53, y: pane.y + pane.height * 0.64 },
    { x: pane.x + pane.width * 0.73, y: pane.y + pane.height * 0.37 },
  ];
  await page.getByRole("button", { name: "Keep drawing", exact: true }).click();
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  for (const point of points) await page.mouse.click(point.x, point.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.tool))
    .toEqual(["rectangle", "rectangle"]);

  await page.getByRole("button", { name: "Object tree", exact: true }).click();
  const tree = page.locator("[data-object-tree]");
  const selectBoth = async () => {
    const rows = tree.locator("[data-object-id]");
    await rows.nth(0).click({ position: { x: 12, y: 16 } });
    await rows.nth(1).click({ modifiers: ["Control"], position: { x: 12, y: 16 } });
    await expect(tree.getByRole("button", { name: "Lock selected", exact: true })).toBeEnabled();
  };
  await selectBoth();
  const floatingToolbar = page.locator("[data-drawing-toolbar][data-chart-popup]");
  await expect(floatingToolbar.locator("[data-drawing-selection-count]")).toHaveText("2 selected");
  await floatingToolbar.getByRole("button", { name: "Selected drawing color", exact: true }).click();
  const colorPopover = page.locator("[data-color-popover][data-drawing-toolbar-popover]");
  await expect(colorPopover).toBeVisible();
  await colorPopover.getByRole("button", { name: "Red", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.color))
    .toEqual(["#f23645", "#f23645"]);
  await expect.poll(async () => (await drawingSnapshot(page)).history.lastUndoLabel)
    .toBe("Change Drawing Colors");
  await page.keyboard.press("Control+z");
  // Rectangle's TradingView factory colour (manifest default), restored by undo.
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.color))
    .toEqual(["#9c27b0", "#9c27b0"]);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.color))
    .toEqual(["#f23645", "#f23645"]);

  await floatingToolbar.getByRole("button", { name: "Line tool backgrounds", exact: true }).click();
  const fillPopover = page.locator("[data-color-popover][data-drawing-toolbar-popover]");
  await expect(fillPopover).toBeVisible();
  await fillPopover.getByRole("button", { name: "Orange", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.fillColor))
    .toEqual(["#ff9800", "#ff9800"]);
  await expect.poll(async () => (await drawingSnapshot(page)).history.lastUndoLabel)
    .toBe("Change Fill Colors");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.fillColor))
    .toEqual(["#9c27b0", "#9c27b0"]);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => item.fillColor))
    .toEqual(["#ff9800", "#ff9800"]);

  await tree.getByRole("button", { name: "Lock selected", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.every((drawing) => drawing.locked)).toBe(true);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.every((drawing) => !drawing.locked)).toBe(true);

  await tree.getByRole("button", { name: "Hide selected", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.every((drawing) => drawing.visible === false)).toBe(true);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.every((drawing) => drawing.visible !== false)).toBe(true);

  await selectBoth();
  await tree.getByRole("button", { name: "Delete selected", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);

  // TradingView: Lock and Hide on the left rail are chart-wide modes; they do not
  // rewrite each drawing's own Lock/Hide flags and are toggled, not undone.
  const lockAll = page.getByRole("button", { name: "Lock all drawings", exact: true });
  await lockAll.evaluate((button: HTMLButtonElement) => button.click());
  await expect(lockAll).toHaveAttribute("aria-pressed", "true");
  await expect(lockAll).toHaveAttribute("title", "Unlock all drawings");
  expect((await drawingSnapshot(page)).drawings.every((drawing) => !drawing.locked)).toBe(true);
  await lockAll.evaluate((button: HTMLButtonElement) => button.click());
  await expect(lockAll).toHaveAttribute("aria-pressed", "false");
  const hideAll = page.getByRole("button", { name: "Hide all drawings", exact: true });
  await hideAll.evaluate((button: HTMLButtonElement) => button.click());
  await expect(hideAll).toHaveAttribute("aria-pressed", "true");
  await expect(hideAll).toHaveAttribute("title", "Show all drawings");
  expect((await drawingSnapshot(page)).drawings.every((drawing) => drawing.visible !== false)).toBe(true);
  await hideAll.evaluate((button: HTMLButtonElement) => button.click());
  await expect(hideAll).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Remove all drawings", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);
});

test("shared color picker shields canvas input and repaints a selected shape", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.28, y: pane.y + pane.height * 0.68 };
  const end = { x: pane.x + pane.width * 0.56, y: pane.y + pane.height * 0.48 };

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  const before = await page.locator("[data-drawing-canvas]").evaluate(
    (canvas: HTMLCanvasElement) => canvas.toDataURL(),
  );
  const toolbar = page.locator("[data-drawing-toolbar][data-chart-popup]");
  await toolbar.getByRole("button", { name: "Line tool colors", exact: true }).click();
  const colorPopover = page.locator("[data-color-popover][data-drawing-toolbar-popover]");
  await expect(colorPopover).toHaveAttribute("data-chart-ui", "true");
  await colorPopover.getByRole("button", { name: "Add custom color", exact: true }).click();
  await expect(colorPopover).toHaveAttribute("data-color-picker-view", "custom");
  await colorPopover.getByRole("textbox", { name: "Custom color hex", exact: true }).fill("#123abc");
  await colorPopover.getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.color).toBe("#123abc");

  const selectedAfterCustomColor = await drawingSnapshot(page);
  expect(selectedAfterCustomColor.selectedDrawingId).toBe(selectedAfterCustomColor.drawings[0].id);
  expect(selectedAfterCustomColor.drawings).toHaveLength(1);

  await toolbar.getByRole("button", { name: "Line tool backgrounds", exact: true }).click();
  const fillPopover = page.locator("[data-color-popover][data-drawing-toolbar-popover]");
  await fillPopover.getByRole("button", { name: "Orange", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.fillColor).toBe("#ff9800");

  await toolbar.getByRole("button", { name: "Line tool backgrounds", exact: true }).click();
  await page.locator("[data-color-popover] input[aria-label='Opacity percent']").fill("45");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.opacity).toBe(0.45);
  await expect.poll(async () => page.locator("[data-drawing-canvas]").evaluate(
    (canvas: HTMLCanvasElement) => canvas.toDataURL(),
  )).not.toBe(before);

  // TradingView: the next rectangle is drawn with the style picked on the toolbar.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(pane.x + pane.width * 0.62, pane.y + pane.height * 0.85);
  await page.mouse.click(pane.x + pane.width * 0.8, pane.y + pane.height * 0.72);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.map((item) => ({
    color: item.color,
    fillColor: item.fillColor,
    opacity: item.opacity,
  }))).toEqual([
    { color: "#123abc", fillColor: "#ff9800", opacity: 0.45 },
    { color: "#123abc", fillColor: "#ff9800", opacity: 0.45 },
  ]);

  // TradingView has no "No fill" swatch: the dialog's Background checkbox turns the body off,
  // keeps its colour, hides the toolbar fill button and carries over to the next rectangle.
  await toolbar.getByRole("button", { name: "Line tool backgrounds", exact: true }).click();
  await expect(fillPopover.getByRole("button", { name: /No fill/ })).toHaveCount(0);
  await toolbar.getByRole("button", { name: "Line tool backgrounds", exact: true }).click();
  await expect(fillPopover).toHaveCount(0);
  await toolbar.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Rectangle settings" });
  const background = dialog.locator(".dialog-field-row", { hasText: "Background" }).getByRole("checkbox");
  await expect(background).toHaveAttribute("aria-checked", "true");
  await background.click();
  await expect(background).toHaveAttribute("aria-checked", "false");
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect(toolbar.getByRole("button", { name: "Line tool backgrounds", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[1])
    .toMatchObject({ channelBackground: false, fillColor: "#ff9800", opacity: 0.45 });

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(pane.x + pane.width * 0.3, pane.y + pane.height * 0.9);
  await page.mouse.click(pane.x + pane.width * 0.45, pane.y + pane.height * 0.8);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[2])
    .toMatchObject({ channelBackground: false, fillColor: "#ff9800" });

  await toolbar.getByRole("button", { name: "Settings", exact: true }).click();
  await background.click();
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect(toolbar.getByRole("button", { name: "Line tool backgrounds", exact: true })).toBeVisible();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[2])
    .toMatchObject({ channelBackground: true, fillColor: "#ff9800" });
});

test("colour picker closes like TradingView: toolbar on pick, dialog stays open", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(pane.x + pane.width * 0.28, pane.y + pane.height * 0.68);
  await page.mouse.click(pane.x + pane.width * 0.56, pane.y + pane.height * 0.48);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const toolbar = page.locator("[data-drawing-toolbar][data-chart-popup]");

  // Toolbar width / style menus: current row checked, a pick closes the menu.
  await toolbar.getByRole("button", { name: "Line tool width", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "2px", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "3px", exact: true }).click();
  await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.lineWidth).toBe(3);
  await toolbar.getByRole("button", { name: "Style", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Dotted line", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.lineStyle).toBe("dotted");
  // Escape closes only the menu; the drawing stays selected.
  await toolbar.getByRole("button", { name: "Line tool width", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitemradio")).toHaveCount(0);
  await expect(toolbar).toBeVisible();

  // Settings dialog: a swatch pick applies and keeps the picker open; Add
  // returns to the palette; right-click removes a custom colour; Escape
  // closes only the picker.
  await toolbar.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Rectangle settings" });
  await dialog.getByRole("button", { name: "Color", exact: true }).first().click();
  const picker = page.locator("[data-color-popover]");
  await picker.getByRole("button", { name: "Red", exact: true }).click();
  await expect(picker).toBeVisible();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.color).toBe("#f23645");
  await picker.getByRole("button", { name: "Add custom color", exact: true }).click();
  await picker.getByRole("textbox", { name: "Custom color hex", exact: true }).fill("123abc");
  await picker.getByRole("button", { name: "Add", exact: true }).click();
  await expect(picker).toHaveAttribute("data-color-picker-view", "palette");
  const custom = picker.getByRole("button", { name: "Custom color 1, #123abc", exact: true });
  await expect(custom).toHaveAttribute("aria-pressed", "true");
  await custom.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove color", exact: true }).click();
  await expect(custom).toHaveCount(0);
  await expect(picker).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.color).toBe("#123abc");

  // Toolbar picker: a pick closes it.
  await toolbar.getByRole("button", { name: "Line tool colors", exact: true }).click();
  const toolbarPicker = page.locator("[data-color-popover][data-drawing-toolbar-popover]");
  await toolbarPicker.getByRole("button", { name: "Orange", exact: true }).click();
  await expect(toolbarPicker).toHaveCount(0);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.color).toBe("#ff9800");
});

test("shared coordinate editor updates anchors in one undoable transaction", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.62, y: pane.y + pane.height * 0.35 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const created = await drawingSnapshot(page);
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(
    projected![0].x + (projected![1].x - projected![0].x) * 0.75,
    projected![0].y + (projected![1].y - projected![0].y) * 0.75,
  );
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Trendline settings" });
  await dialog.getByRole("tab", { name: "coordinates", exact: true }).click();
  // Capture the state the settings transaction actually opened with. Drawing
  // persistence may canonicalize click-projected floats between creation and
  // opening the editor by a few ULPs.
  const original = (await drawingSnapshot(page)).drawings[0].points;
  const nextPrice = original[0].price + 1.25;
  // TradingView coordinates are (price, bar): move the anchor one bar right.
  const barInput = dialog.getByRole("spinbutton", { name: "Point 1 bar index", exact: true });
  const nextBar = Number(await barInput.inputValue()) + 1;
  const nextTime = await page.evaluate(
    (bar) => window.__chartInteractionTest!.candleTimeAt(bar),
    nextBar,
  );
  await dialog.getByRole("spinbutton", { name: "Point 1 price", exact: true }).fill(String(nextPrice));
  await dialog.getByRole("spinbutton", { name: "Point 1 price", exact: true }).press("Enter");
  // tradingview.com: hovering the box shows its chevrons; Increase steps the bar by 1.
  await barInput.hover();
  await dialog.getByRole("button", { name: "Increase", exact: true }).click();
  await expect(barInput).toHaveValue(String(nextBar));
  await expect(barInput).toBeFocused();
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points[0])
    .toEqual({ time: nextTime, price: nextPrice });
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points).toEqual(original);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points[0])
    .toEqual({ time: nextTime, price: nextPrice });
});

test("keep drawing creates consecutive objects and survives reload", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const points = [
    { x: pane.x + pane.width * 0.2, y: pane.y + pane.height * 0.7 },
    { x: pane.x + pane.width * 0.4, y: pane.y + pane.height * 0.45 },
    { x: pane.x + pane.width * 0.5, y: pane.y + pane.height * 0.65 },
    { x: pane.x + pane.width * 0.7, y: pane.y + pane.height * 0.35 },
  ];

  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  await keepDrawing.click();
  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  for (const point of points) await page.mouse.click(point.x, point.y);

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(2);
  expect((await drawingSnapshot(page)).activeTool).toBe("trendline");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  await expect(page.getByRole("button", { name: "Keep drawing", exact: true }))
    .toHaveAttribute("aria-pressed", "true"); // inset toggles style the on state in CSS
});

test("confirmed settings become the persisted default for the same tool", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.25, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.55, y: pane.y + pane.height * 0.4 };

  const selectTrendline = async () => {
    await page.getByRole("button", { name: "Trend tools", exact: true }).click();
    await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  };
  await selectTrendline();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const created = await drawingSnapshot(page);
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(
    projected![0].x + (projected![1].x - projected![0].x) * 0.75,
    projected![0].y + (projected![1].y - projected![0].y) * 0.75,
  );
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Trendline settings" });
  // TradingView: colour and line share one button; its picker carries Thickness.
  await dialog.getByRole("button", { name: "Color", exact: true }).first().click();
  await page.locator("[data-color-popover]").getByRole("radio", { name: "4px", exact: true }).click();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();

  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  await selectTrendline();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.lineWidth).toBe(4);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  await selectTrendline();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.lineWidth).toBe(4);
});

test("strong OHLC magnet snaps creation and Ctrl temporarily disables it", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = { x: pane.x + pane.width * 0.37, y: pane.y + pane.height * 0.43 };
  const second = { x: pane.x + pane.width * 0.61, y: pane.y + pane.height * 0.57 };

  await page.getByRole("button", { name: "Magnets", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Strong magnet", exact: true }).click();
  await expect(page.getByRole("button", { name: "Magnet: Strong", exact: true }))
    .toHaveAttribute("aria-pressed", "true"); // inset toggles style the on state in CSS

  const chooseHorizontal = async () => {
    await page.getByRole("button", { name: "Trend tools", exact: true }).click();
    await page.getByRole("button", { name: /^Horizontal line\b/ }).last().click();
  };
  const expectedStrong = await page.evaluate(
    ({ x, y }) => window.__drawingInteractionTest!.magnetPointsAtClient(x, y).strong,
    first,
  );
  await chooseHorizontal();
  await page.mouse.click(first.x, first.y);
  await expect.poll(async () => {
    const point = (await drawingSnapshot(page)).drawings[0]?.points[0];
    return point && expectedStrong
      ? point.time === expectedStrong.time && Math.abs(point.price - expectedStrong.price) < 0.00001
      : false;
  }).toBe(true);

  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  const expectedRaw = await page.evaluate(
    ({ x, y }) => window.__drawingInteractionTest!.magnetPointsAtClient(x, y).raw,
    second,
  );
  await chooseHorizontal();
  await page.keyboard.down("Control");
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up("Control");
  await expect.poll(async () => {
    const point = (await drawingSnapshot(page)).drawings[0]?.points[0];
    return point && expectedRaw
      ? point.time === expectedRaw.time && Math.abs(point.price - expectedRaw.price) < 0.00001
      : false;
  }).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => Boolean(window.__drawingInteractionTest));
  await expect(page.getByRole("button", { name: "Magnet: Strong", exact: true }))
    .toHaveAttribute("aria-pressed", "true"); // inset toggles style the on state in CSS
});

test("the magnet menu extends the magnet and a brush stroke is caught only where it begins", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.4, y: pane.y + pane.height * 0.35 };
  const openMenu = () => page.getByRole("button", { name: "Magnets", exact: true }).click();
  const snapRow = page.getByRole("menuitemcheckbox", { name: "Snap to indicators", exact: true });

  await openMenu();
  await expect(snapRow).toBeDisabled();
  await page.getByRole("menuitemradio", { name: "Strong magnet", exact: true }).click();
  await openMenu();
  await expect(page.getByRole("menuitemradio", { name: "Strong magnet", exact: true }))
    .toHaveAttribute("aria-checked", "true");
  await snapRow.click();
  // Toggling keeps the menu open; Escape closes it.
  await expect(snapRow).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(snapRow).toHaveCount(0);

  const expected = await page.evaluate(
    ({ x, y }) => window.__drawingInteractionTest!.magnetPointsAtClient(x, y),
    start,
  );
  expect(Math.abs(expected.strong!.price - expected.raw!.price)).toBeGreaterThan(0.00001);
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.locator('[data-drawing-tool-id="brush"]').click();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 90, start.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const { points } = (await drawingSnapshot(page)).drawings[0];
  expect(points[0].price).toBeCloseTo(expected.strong!.price, 5);
  expect(points.at(-1)!.price).toBeCloseTo(expected.raw!.price, 5);
});

/** TradingView Visibility tab: keep only the 15-minute interval. */
async function showOnFifteenMinutesOnly(dialog: Locator) {
  await dialog.getByRole("tab", { name: "visibility", exact: true }).click();
  for (const unit of ["hours", "days", "weeks", "months"]) {
    const checkbox = dialog.getByRole("checkbox", { name: `Show on ${unit}`, exact: true });
    if ((await checkbox.getAttribute("aria-checked")) === "true") await checkbox.click();
  }
  const minutes = dialog.getByRole("checkbox", { name: "Show on minutes", exact: true });
  if ((await minutes.getAttribute("aria-checked")) !== "true") await minutes.click();
  await dialog.getByRole("spinbutton", { name: "Minutes from", exact: true }).fill("15");
  await dialog.getByRole("spinbutton", { name: "Minutes to", exact: true }).fill("15");
  await dialog.getByRole("button", { name: "Ok", exact: true }).click();
}

test("interval visibility settings filter drawings and quick presets update the model", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.28, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.58, y: pane.y + pane.height * 0.38 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const created = await drawingSnapshot(page);
  const id = created.drawings[0].id;
  const projected = await page.evaluate(
    (drawingId) => window.__drawingInteractionTest!.projectDrawing(drawingId),
    id,
  );
  const body = {
    x: projected![0].x + (projected![1].x - projected![0].x) * 0.75,
    y: projected![0].y + (projected![1].y - projected![0].y) * 0.75,
  };

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(body.x, body.y);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await showOnFifteenMinutesOnly(page.getByRole("dialog", { name: "Trendline settings" }));
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.intervalVisibility?.timeframes)
    .toEqual(["15m"]);
  // The typed row is kept so the dialog shows it as entered (tradingview.com).
  expect((await drawingSnapshot(page)).drawings[0]?.intervalVisibility?.ranges?.minutes)
    .toEqual({ enabled: true, from: 15, to: 15 });

  await page.locator("[data-drawing-toolbar][data-chart-popup]").getByRole("button", { name: "More", exact: true }).click();
  // TradingView's More menu: "Visibility on intervals ›" sub-menu.
  await page.getByRole("menuitem", { name: "Visibility on intervals", exact: true }).click();
  await page.getByRole("menuitem", { name: "Current interval and above", exact: true }).click();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.intervalVisibility)
    .toEqual({ timeframes: ["15m", "30m", "1H", "2H", "4H", "1D", "1W", "1M"] });

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await showOnFifteenMinutesOnly(page.getByRole("dialog", { name: "Trendline settings" }));
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.intervalVisibility?.timeframes)
    .toEqual(["15m"]);
  // The typed row is kept so the dialog shows it as entered (tradingview.com).
  expect((await drawingSnapshot(page)).drawings[0]?.intervalVisibility?.ranges?.minutes)
    .toEqual({ enabled: true, from: 15, to: 15 });

  await page.evaluate(() => window.__drawingInteractionTest!.changeTimeframe("1H"));
  await expect.poll(async () => (await drawingSnapshot(page)).visibleDrawingIds).toEqual([]);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBeNull();

  await page.evaluate(() => window.__drawingInteractionTest!.changeTimeframe("15m"));
  await expect.poll(async () => (await drawingSnapshot(page)).visibleDrawingIds).toEqual([id]);
});

test("compact one-click Long position moves from the overlapping entry handles without changing its geometry", async ({ page }) => {
  await page.evaluate(() => window.__chartInteractionTest!.setBarSpacing(1.5));
  await expect.poll(async () =>
    (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).barSpacing,
  ).toBe(1.5);
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const creationPoint = {
    x: pane.x + pane.width * 0.2,
    y: pane.y + pane.height * 0.52,
  };

  await page.getByRole("button", { name: "Forecasting and measurement tools", exact: true }).click();
  await page.getByRole("button", { name: /^Long position\b/ }).last().click();
  await page.mouse.click(creationPoint.x, creationPoint.y);

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const created = await drawingSnapshot(page);
  const drawing = created.drawings[0];
  expect(drawing.tool).toBe("long");
  expect(drawing.points).toHaveLength(3);

  const projectPosition = () => page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    drawing.id,
  );
  let projected = await projectPosition();
  expect(projected).not.toBeNull();
  const initialWidth = Math.abs(projected![1].x - projected![0].x);
  // TradingView creates the box ~128px wide (rounded to whole bars).
  expect(initialWidth).toBeGreaterThanOrEqual(110);
  expect(projected![1].y).toBeGreaterThan(pane.y);
  expect(projected![1].y).toBeLessThan(pane.y + pane.height);
  expect(projected![2].y).toBeGreaterThan(pane.y);
  expect(projected![2].y).toBeLessThan(pane.y + pane.height);

  if (created.activeTool !== "crosshair") {
    await page.getByRole("button", { name: "Cursors", exact: true }).click();
    await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  }

  // First use the exact right-entry handle to create a deterministic 40px
  // compact object, then exercise the ambiguous
  // midpoint that used to be classified as another resize.
  projected = await projectPosition();
  expect(projected).not.toBeNull();
  const [initialEntryLeft, initialTargetRight] = projected!;
  const rightEntryHandle = {
    x: initialTargetRight.x,
    y: initialEntryLeft.y,
  };
  const handleInspection = await page.evaluate(
    ({ x, y }) => window.__drawingInteractionTest!.inspectClientPoint(x, y),
    rightEntryHandle,
  );
  const interactionSnapshot = await drawingSnapshot(page);
  expect(
    handleInspection.insideCanvas,
    JSON.stringify({
      rightEntryHandle,
      projected,
      canvas: interactionSnapshot.canvas,
      creationPoint,
      drawingPoints: drawing.points,
    }),
  ).toBe(true);
  expect(handleInspection.overDrawingUi).toBe(false);
  expect(handleInspection.hits.some((hit) =>
    hit.id === drawing.id && hit.anchorIndex === 3
  )).toBe(true);
  await page.mouse.move(rightEntryHandle.x, rightEntryHandle.y);
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState)
    .toBe("ResizingHandle");
  await page.mouse.move(initialEntryLeft.x + 40, initialEntryLeft.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");

  await expect.poll(async () => {
    const points = await projectPosition();
    return points ? Math.abs(points[1].x - points[0].x) : Number.POSITIVE_INFINITY;
  }).toBeLessThan(52);
  projected = await projectPosition();
  expect(projected).not.toBeNull();
  const [entryLeft, targetRight] = projected!;
  const compactWidth = Math.abs(targetRight.x - entryLeft.x);
  expect(compactWidth).toBeGreaterThan(12);
  const entryCenter = {
    x: (entryLeft.x + targetRight.x) / 2,
    y: entryLeft.y,
  };

  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId)
    .toBe(drawing.id);

  const before = (await drawingSnapshot(page)).drawings[0].points;
  const beforeGeometry = {
    timeWidth: before[1].time - before[0].time,
    stopTimeWidth: before[2].time - before[0].time,
    targetOffset: before[1].price - before[0].price,
    stopOffset: before[2].price - before[0].price,
  };

  await page.mouse.move(entryCenter.x, entryCenter.y);
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState)
    .toBe("MovingDrawing");
  expect((await drawingSnapshot(page)).machineState).not.toBe("ResizingHandle");
  await page.mouse.move(entryCenter.x + 52, entryCenter.y + 28, { steps: 4 });
  await page.mouse.up();

  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  const after = (await drawingSnapshot(page)).drawings[0].points;
  expect(after).not.toEqual(before);
  expect(after[1].time - after[0].time).toBe(beforeGeometry.timeWidth);
  expect(after[2].time - after[0].time).toBe(beforeGeometry.stopTimeWidth);
  expect(after[1].price - after[0].price).toBeCloseTo(beforeGeometry.targetOffset, 10);
  expect(after[2].price - after[0].price).toBeCloseTo(beforeGeometry.stopOffset, 10);
});

test("placing Long and Short positions keeps Chart open without a toast", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const plans = [
    { name: "Long position", tool: "long", x: 0.32 },
    { name: "Short position", tool: "short", x: 0.62 },
  ] as const;

  for (const [index, plan] of plans.entries()) {
    // TradingView: the slim arrow opens the group; the main button reuses the last tool.
    await page.getByRole("button", { name: "Forecasting and measurement tools", exact: true }).click();
    await page.getByRole("button", { name: new RegExp(`^${plan.name}\\b`) }).last().click();
    await page.mouse.click(
      pane.x + pane.width * plan.x,
      pane.y + pane.height * 0.5,
    );

    await expect.poll(async () => (await drawingSnapshot(page)).drawings[index]?.tool)
      .toBe(plan.tool);
    await expect(page.getByRole("button", { name: "Trade", exact: true })).toBeVisible();
    // Placing a position must not raise a trade/ticket toast. Unrelated
    // backend-availability toasts (e.g. symbol catalog offline) are ignored.
    await expect(
      page.locator("[data-toast]", { hasText: /position|ticket|trade|order/i }),
    ).toHaveCount(0);
  }
});

test("the price badges of neighbouring lines stand side by side", async ({ page }) => {
  const marker = (await page.getByTestId("current-price-marker").boundingBox())!;
  const pane = (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).paneBoxes[0];
  const x = pane.x + pane.width * 0.3;
  // Two lines closer to each other, and to the last price, than a badge is high.
  const base = marker.y - 6;
  const badges: number[] = [];
  for (const [index, y] of [base, base - 8].entries()) {
    await page.getByRole("button", { name: "Trend tools", exact: true }).click();
    await page.getByRole("button", { name: /^Horizontal line\b/ }).last().click();
    await page.mouse.click(x, y);
    await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(index + 1);
    const top = () => page.evaluate((at) => {
      const harness = window.__drawingInteractionTest!;
      return harness.priceBadgeTop(harness.snapshot().drawings[at].id);
    }, index);
    await expect.poll(top).not.toBeNull();
    badges.push(Math.round((await top())!));
  }
  const [lower, upper] = badges;
  const height = lower - upper;
  expect(height).toBeGreaterThanOrEqual(14);
  expect(Math.abs(lower + height - marker.y)).toBeLessThanOrEqual(1);
});

// TradingView, measured 2026-12-23.
test("Brush stays in hand: strokes, a dot, Delete, Escape twice, right click", async ({ page }) => {
  const pane = (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).paneBoxes[0];
  const at = (x: number, y: number) => [pane.x + pane.width * x, pane.y + pane.height * y] as const;
  const state = async () => {
    const { activeTool, drawings, selectedDrawingId } = await drawingSnapshot(page);
    return [activeTool, drawings.length, drawings.findIndex(({ id }) => id === selectedDrawingId)];
  };
  const pickBrush = async () => {
    await page.locator("[data-drawing-toolbar]").getByRole("button", { name: "Geometric shapes", exact: true }).click();
    await page.locator('[data-drawing-tool-id="brush"]').last().click();
  };
  const stroke = async (x: number) => {
    await page.mouse.move(...at(x, 0.6));
    await page.mouse.down();
    await page.mouse.move(...at(x + 0.1, 0.4), { steps: 6 });
    await page.mouse.up();
  };

  await pickBrush();
  await stroke(0.2);
  await expect.poll(state).toEqual(["brush", 1, 0]);
  await stroke(0.35);
  await expect.poll(state).toEqual(["brush", 2, 1]);
  await page.mouse.click(...at(0.6, 0.3));
  await expect.poll(state).toEqual(["brush", 3, 2]);
  expect((await drawingSnapshot(page)).drawings[2].points).toHaveLength(1);
  await page.keyboard.press("Delete");
  await expect.poll(state).toEqual(["brush", 2, -1]);

  await stroke(0.5);
  await page.keyboard.press("Escape");
  await expect.poll(state).toEqual(["brush", 3, -1]);
  await page.keyboard.press("Escape");
  await expect.poll(state).toEqual(["crosshair", 3, -1]);

  await pickBrush();
  await stroke(0.65);
  await page.mouse.click(...at(0.9, 0.9), { button: "right" });
  await expect.poll(state).toEqual(["crosshair", 4, 3]);
});

// TradingView, measured 2026-12-22.
for (const { end, selected } of [
  { end: "right click", selected: true },
  { end: "Escape", selected: false },
]) {
  test(`${end} keeps the points of a Path and drops an unfinished line, without a menu`, async ({ page }) => {
    const pane = (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).paneBoxes[0];
    const at = (x: number, y: number) => [pane.x + pane.width * x, pane.y + pane.height * y] as const;
    const menu = page.getByRole("menu");
    const finish = async () => {
      if (end === "Escape") await page.keyboard.press("Escape");
      else await page.mouse.click(...at(0.6, 0.6), { button: "right" });
      await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe("crosshair");
      await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
      await expect(menu).toHaveCount(0);
    };
    const pick = async (group: string, id: string) => {
      await page.locator("[data-drawing-toolbar]").getByRole("button", { name: group, exact: true }).click();
      await page.locator(`[data-drawing-tool-id="${id}"]`).last().click();
    };

    await pick("Trend tools", "trendline");
    await page.mouse.click(...at(0.3, 0.6));
    await finish();
    await pick("Trend tools", "trendline");
    await finish();
    expect((await drawingSnapshot(page)).drawings).toHaveLength(0);

    await pick("Geometric shapes", "path");
    await page.mouse.click(...at(0.3, 0.6));
    await page.mouse.click(...at(0.45, 0.3));
    await page.mouse.move(...at(0.55, 0.5), { steps: 3 });
    await finish();
    const { drawings, selectedDrawingId } = await drawingSnapshot(page);
    expect(drawings.map((drawing) => [drawing.tool, drawing.points.length])).toEqual([["path", 2]]);
    expect(selectedDrawingId !== null).toBe(selected);
    // An empty chart and an idle pointer have their menu as before.
    await page.mouse.click(...at(0.8, 0.85), { button: "right" });
    await expect(menu.first()).toBeVisible();
  });
}

test("the OHLC line follows the crosshair while a drawing is dragged", async ({ page }) => {
  const pane = (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).paneBoxes[0];
  const y = pane.y + pane.height * 0.6;
  const start = { x: pane.x + pane.width * 0.4, y };
  const end = { x: start.x + 120, y: y - 40 };
  const ohlc = () => page.locator(".chart-hud").first().innerText();

  await page.mouse.move(end.x, end.y);
  await expect.poll(async () => (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).lastCrosshairTime).not.toBeNull();
  await page.waitForTimeout(100);
  const valuesAtEnd = await ohlc();

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Horizontal line\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await page.mouse.move(start.x, start.y);
  await expect.poll(ohlc).not.toBe(valuesAtEnd);

  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await expect.poll(ohlc).toBe(valuesAtEnd);
  await page.mouse.up();
});

test("the crosshair stays on the pointer when a drawing is dragged past the last bar", async ({ page }) => {
  const pane = (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).paneBoxes[0];
  const y = pane.y + pane.height * 0.6;
  const x = pane.x + pane.width * 0.5;
  // Pan left: empty space between the last bar and the price axis.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 250, y, { steps: 5 });
  await page.mouse.up();
  /** Leftmost column of the pane's crosshair canvas with a mark over most of its height. */
  const crosshairX = () => page.evaluate(() => {
    const row = document.querySelector("[data-price-pane-frame]")!.closest("[data-chart-pane-host]")!
      .querySelector(".tv-lightweight-charts tr")!;
    const canvas = [...row.children[1].querySelectorAll("canvas")].at(-1)!;
    const { width, height } = canvas;
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    for (let column = 0; column < width; column += 1) {
      let marks = 0;
      for (let line = 0; line < height; line += 1) if (pixels[(line * width + column) * 4 + 3] > 0) marks += 1;
      if (marks > height * 0.3) return canvas.getBoundingClientRect().left + column * canvas.clientWidth / width;
    }
    return null;
  });
  const emptyX = pane.x + pane.width - 40 - 74;

  // Where a plain hover puts it.
  await page.mouse.move(emptyX, y);
  await expect.poll(async () => Math.abs((await crosshairX() ?? 0) - emptyX)).toBeLessThan(10);
  const hovered = await crosshairX();

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Horizontal line\b/ }).last().click();
  await page.mouse.click(x, y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(emptyX, y - 40, { steps: 6 });
  await expect.poll(crosshairX).toBe(hovered);
  // Back over the bars it follows as before.
  await page.mouse.move(x, y - 40, { steps: 6 });
  await expect.poll(async () => Math.abs((await crosshairX() ?? 0) - x)).toBeLessThan(10);
  await page.mouse.up();
});

test("one-click Long position stays visible near the pane right and top edges", async ({ page }) => {
  await page.evaluate(() => window.__chartInteractionTest!.setBarSpacing(1.5));
  await expect.poll(async () =>
    (await page.evaluate(() => window.__chartInteractionTest!.snapshot())).barSpacing,
  ).toBe(1.5);
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const creationPoint = {
    x: pane.x + pane.width * 0.9,
    y: pane.y + pane.height * 0.08,
  };

  await page.getByRole("button", { name: "Forecasting and measurement tools", exact: true }).click();
  await page.getByRole("button", { name: /^Long position\b/ }).last().click();
  await page.mouse.click(creationPoint.x, creationPoint.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  const created = await drawingSnapshot(page);
  const drawing = created.drawings[0];
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    drawing.id,
  );
  expect(projected).not.toBeNull();
  const [entry, target, stop] = projected!;
  const canvasRight = created.canvas.x + created.canvas.width;
  expect(target.x - entry.x).toBeGreaterThan(12);
  expect(target.x).toBeLessThanOrEqual(canvasRight - 8);
  expect(target.y).toBeGreaterThanOrEqual(pane.y);
  expect(target.y).toBeLessThanOrEqual(pane.y + pane.height);
  expect(stop.y).toBeGreaterThanOrEqual(pane.y);
  expect(stop.y).toBeLessThanOrEqual(pane.y + pane.height);
});

async function exerciseTrendlineTransaction(page: Page) {
  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.62, y: pane.y + pane.height * 0.35 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const created = await drawingSnapshot(page);
  expect(created.drawings[0].tool).toBe("trendline");
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  expect(projected).not.toBeNull();
  const [projectedStart, projectedEnd] = projected!;
  const selectionPoint = {
    x: projectedStart.x + (projectedEnd.x - projectedStart.x) * 0.75,
    y: projectedStart.y + (projectedEnd.y - projectedStart.y) * 0.75,
  };

  if (created.activeTool !== "crosshair") {
    await page.getByRole("button", { name: "Cursors", exact: true }).click();
    await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  }
  // The midpoint owns inline text editing, so selection and drag deliberately
  // use body points away from that overlay.
  await page.mouse.click(selectionPoint.x, selectionPoint.y);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId)
    .not.toBeNull();

  const selectedProjection = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  const [selectedStart, selectedEnd] = selectedProjection!;
  const dragPoint = {
    x: selectedStart.x + (selectedEnd.x - selectedStart.x) * 0.18,
    y: selectedStart.y + (selectedEnd.y - selectedStart.y) * 0.18,
  };
  const pointInspection = await page.evaluate(
    ({ x, y }) => window.__drawingInteractionTest!.inspectClientPoint(x, y),
    dragPoint,
  );
  expect(pointInspection.insideCanvas).toBe(true);
  expect(pointInspection.overDrawingUi).toBe(false);
  expect(pointInspection.hits.some((hit) => hit.id === created.drawings[0].id)).toBe(true);

  const beforeMove = (await drawingSnapshot(page)).drawings[0].points;
  await page.mouse.move(dragPoint.x, dragPoint.y);
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState)
    .toBe("MovingDrawing");
  await page.mouse.move(dragPoint.x + 48, dragPoint.y + 24, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points)
    .not.toEqual(beforeMove);
  const afterMove = (await drawingSnapshot(page)).drawings[0].points;

  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points)
    .toEqual(beforeMove);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points)
    .toEqual(afterMove);

  await page.keyboard.press("Delete");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
}

test("trendline transaction is stable and preserves chart interaction", async ({ page }) => {
  test.setTimeout(120_000);
  for (let iteration = 0; iteration < 3; iteration++) {
    await exerciseTrendlineTransaction(page);
  }

  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const beforeZoom = chart.viewport.revision;
  await page.mouse.move(pane.x + pane.width * 0.5, pane.y + pane.height * 0.5);
  await page.mouse.wheel(0, -400);
  await expect.poll(async () =>
    page.evaluate(() => window.__chartInteractionTest!.snapshot().viewport.revision),
  ).toBeGreaterThan(beforeZoom);
});

test("creation cancellation and explicit freeform completion are transactional", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = { x: pane.x + pane.width * 0.25, y: pane.y + pane.height * 0.6 };
  const second = { x: pane.x + pane.width * 0.55, y: pane.y + pane.height * 0.35 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Drawing");
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  expect((await drawingSnapshot(page)).drawings).toHaveLength(0);
  expect((await drawingSnapshot(page)).activeTool).toBe("crosshair");

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Path\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await page.mouse.click(second.x, second.y);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Drawing");
  await page.mouse.click(second.x + 20, second.y + 20, { button: "right" });
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  expect((await drawingSnapshot(page)).drawings[0].tool).toBe("path");

  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Triangle\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Drawing");
  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  expect((await drawingSnapshot(page)).drawings).toHaveLength(0);
});

test("rectangle completion releases one-shot creation before hover movement", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = { x: pane.x + pane.width * 0.24, y: pane.y + pane.height * 0.68 };
  const second = { x: pane.x + pane.width * 0.56, y: pane.y + pane.height * 0.38 };
  const hover = { x: pane.x + pane.width * 0.76, y: pane.y + pane.height * 0.2 };
  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  if ((await keepDrawing.getAttribute("aria-pressed")) === "true") {
    await keepDrawing.click();
  }

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await page.mouse.click(second.x, second.y);

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe("crosshair");
  const committed = (await drawingSnapshot(page)).drawings[0].points;

  await page.mouse.move(hover.x, hover.y, { steps: 8 });
  await page.evaluate(() => new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  ));
  const afterHover = await drawingSnapshot(page);
  expect(afterHover.machineState).toBe("Idle");
  expect(afterHover.activeTool).toBe("crosshair");
  expect(afterHover.drawings).toHaveLength(1);
  expect(afterHover.drawings[0].points).toEqual(committed);
});

test("keep-drawing rectangle waits for a new pointerdown after commit", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = { x: pane.x + pane.width * 0.22, y: pane.y + pane.height * 0.7 };
  const second = { x: pane.x + pane.width * 0.5, y: pane.y + pane.height * 0.42 };
  const hover = { x: pane.x + pane.width * 0.74, y: pane.y + pane.height * 0.22 };
  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  if ((await keepDrawing.getAttribute("aria-pressed")) !== "true") {
    await keepDrawing.click();
  }

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await page.mouse.click(second.x, second.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe("rectangle");

  await page.mouse.move(hover.x, hover.y, { steps: 8 });
  await page.evaluate(() => new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  ));
  const afterHover = await drawingSnapshot(page);
  expect(afterHover.machineState).toBe("Idle");
  expect(afterHover.drawings).toHaveLength(1);

  await keepDrawing.click();
});

test("keep-drawing does not reuse the finishing pointer for another rectangle", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = { x: pane.x + pane.width * 0.2, y: pane.y + pane.height * 0.72 };
  const second = { x: pane.x + pane.width * 0.48, y: pane.y + pane.height * 0.44 };
  const whileHeld = { x: pane.x + pane.width * 0.74, y: pane.y + pane.height * 0.22 };
  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  if ((await keepDrawing.getAttribute("aria-pressed")) !== "true") {
    await keepDrawing.click();
  }

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await page.mouse.move(whileHeld.x, whileHeld.y, { steps: 8 });
  await page.mouse.up();
  await page.evaluate(() => new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  ));

  const afterRelease = await drawingSnapshot(page);
  expect(afterRelease.drawings).toHaveLength(1);
  expect(afterRelease.machineState).toBe("Idle");
  expect(afterRelease.activeTool).toBe("rectangle");
  await keepDrawing.click();
});

test("rectangle commit does not reopen creation while the finishing pointer is held", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const first = { x: pane.x + pane.width * 0.2, y: pane.y + pane.height * 0.72 };
  const second = { x: pane.x + pane.width * 0.48, y: pane.y + pane.height * 0.44 };
  const whileHeld = { x: pane.x + pane.width * 0.72, y: pane.y + pane.height * 0.24 };
  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  if ((await keepDrawing.getAttribute("aria-pressed")) === "true") {
    await keepDrawing.click();
  }

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(first.x, first.y);
  await page.mouse.move(second.x, second.y, { steps: 4 });
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  await page.mouse.move(whileHeld.x, whileHeld.y, { steps: 8 });
  await page.evaluate(() => new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  ));
  expect((await drawingSnapshot(page)).drawings).toHaveLength(1);
  expect((await drawingSnapshot(page)).machineState).toBe("Idle");
  await page.mouse.up();
});

test("rectangle drag-release commits and exits creation mode", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.22, y: pane.y + pane.height * 0.7 };
  const end = { x: pane.x + pane.width * 0.58, y: pane.y + pane.height * 0.34 };
  const hover = { x: pane.x + pane.width * 0.78, y: pane.y + pane.height * 0.2 };
  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  if ((await keepDrawing.getAttribute("aria-pressed")) === "true") {
    await keepDrawing.click();
  }

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe("crosshair");
  const committed = (await drawingSnapshot(page)).drawings[0].points;

  await page.mouse.move(hover.x, hover.y, { steps: 8 });
  await page.evaluate(() => new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  ));
  const afterHover = await drawingSnapshot(page);
  expect(afterHover.drawings).toHaveLength(1);
  expect(afterHover.machineState).toBe("Idle");
  expect(afterHover.drawings[0].points).toEqual(committed);
});

test("two-point drag follows owned pointer when buttons telemetry is zero", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.26, y: pane.y + pane.height * 0.66 };
  const end = { x: pane.x + pane.width * 0.62, y: pane.y + pane.height * 0.3 };
  const keepDrawing = page.getByRole("button", { name: "Keep drawing", exact: true });
  if ((await keepDrawing.getAttribute("aria-pressed")) === "true") {
    await keepDrawing.click();
  }

  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.evaluate(({ x, y }) => {
    const target = document.elementFromPoint(x, y);
    target?.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      buttons: 0,
      pressure: 0,
      clientX: x,
      clientY: y,
    }));
    target?.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      buttons: 0,
      pressure: 0,
      clientX: x,
      clientY: y,
    }));
  }, end);
  await page.mouse.up();

  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  await expect.poll(async () => (await drawingSnapshot(page)).activeTool).toBe("crosshair");
});

test("eraser is undoable and pass-through modes never start creation", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.28, y: pane.y + pane.height * 0.62 };
  const end = { x: pane.x + pane.width * 0.58, y: pane.y + pane.height * 0.32 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Eraser\b/ }).last().click();
  await page.mouse.click(
    start.x + (end.x - start.x) * 0.75,
    start.y + (end.y - start.y) * 0.75,
  );
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  const snapshot = await drawingSnapshot(page);
  expect(snapshot.machineState).toBe("Idle");
  expect(snapshot.drawings).toHaveLength(1);
});

test("on wide bars a steep line is hit where it is painted, and the eraser reaches no further than the pointer", async ({ page }) => {
  const pane = await page.evaluate(() => window.__chartInteractionTest!.snapshot().paneBoxes[0]);
  const barSpacing = () => page.evaluate(() => window.__chartInteractionTest!.snapshot().barSpacing);
  await page.mouse.move(pane.x + pane.width * 0.5, pane.y + pane.height * 0.5);
  for (let turn = 0; turn < 60 && await barSpacing() <= 30; turn++) {
    await page.mouse.wheel(0, -240);
    await page.waitForTimeout(40);
  }
  expect(await barSpacing()).toBeGreaterThan(30);

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(pane.x + pane.width * 0.45, pane.y + pane.height * 0.75);
  await page.mouse.click(pane.x + pane.width * 0.52, pane.y + pane.height * 0.2);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);
  const { id } = (await drawingSnapshot(page)).drawings[0];
  const [a, b] = (await page.evaluate((drawingId) => window.__drawingInteractionTest!.projectDrawing(drawingId), id))!;
  const at = (along: number) => ({ x: a.x + (b.x - a.x) * along, y: a.y + (b.y - a.y) * along });
  const cursor = () => page.evaluate(() =>
    document.querySelector<HTMLElement>("[data-drawing-cursor]")?.dataset.drawingCursor ?? null);
  // Between two bars, away from the middle where "+ Add text" stands.
  for (const along of [0.2, 0.3, 0.7, 0.8]) {
    const { x, y } = at(along);
    for (const [offset, expected] of [[0, "pointer"], [-3, "pointer"], [3, "pointer"], [-9, null], [9, null]] as const) {
      await page.mouse.move(x + offset, y);
      await expect.poll(cursor, { message: `${along} ${offset}` }).toBe(expected);
    }
  }

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Eraser\b/ }).last().click();
  const { x, y } = at(0.3);
  await page.mouse.click(x + 9, y);
  // Two presses within 350 ms would be one double click.
  await page.waitForTimeout(500);
  expect((await drawingSnapshot(page)).drawings).toHaveLength(1);
  await page.mouse.click(x + 2, y);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
});

test("resize, pointer cancellation, and symbol cancellation preserve transaction boundaries", async ({ page }) => {
  test.setTimeout(120_000);
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.65 };
  const end = { x: pane.x + pane.width * 0.62, y: pane.y + pane.height * 0.35 };

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  const created = await drawingSnapshot(page);
  const original = created.drawings[0].points;
  const projected = await page.evaluate(
    (id) => window.__drawingInteractionTest!.projectDrawing(id),
    created.drawings[0].id,
  );
  expect(projected).not.toBeNull();

  await page.getByRole("button", { name: "Cursors", exact: true }).click();
  await page.getByRole("button", { name: /^Cross\b/ }).last().click();
  await page.mouse.move(projected![1].x, projected![1].y);
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("ResizingHandle");
  await page.mouse.move(projected![1].x + 40, projected![1].y - 20, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points).not.toEqual(original);
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points).toEqual(original);

  const body = {
    x: projected![0].x + (projected![1].x - projected![0].x) * 0.75,
    y: projected![0].y + (projected![1].y - projected![0].y) * 0.75,
  };
  await page.mouse.move(body.x, body.y);
  await page.mouse.down();
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("MovingDrawing");
  await page.mouse.move(body.x + 30, body.y + 20);
  await page.evaluate(() =>
    document.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })),
  );
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  expect((await drawingSnapshot(page)).drawings[0].points).toEqual(original);
  await page.mouse.up();

  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Brush\b/ }).last().click();
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y + 20);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Drawing");
  await page.evaluate(() =>
    document.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })),
  );
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  expect((await drawingSnapshot(page)).drawings).toHaveLength(0);
  await page.mouse.up();

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Drawing");
  await page.evaluate(() => window.__drawingInteractionTest!.changeSymbol("PHASE2_CANCEL_TEST"));
  await expect.poll(async () => (await drawingSnapshot(page)).machineState).toBe("Idle");
  expect((await drawingSnapshot(page)).activeTool).toBe("crosshair");
  expect((await drawingSnapshot(page)).drawings).toHaveLength(0);
});

test("standalone and attached text edits each produce one undoable command", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.25, y: pane.y + pane.height * 0.6 };
  const end = { x: pane.x + pane.width * 0.52, y: pane.y + pane.height * 0.35 };

  await page.getByRole("button", { name: "Annotation tools", exact: true }).click();
  await page.getByRole("button", { name: /^Text\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  const editor = page.locator("[data-inline-text-editor]");
  await editor.fill("Standalone note");
  await editor.press("Escape");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.text).toBe("Standalone note");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(0);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings.length).toBe(1);

  await page.evaluate(() => window.__drawingInteractionTest!.clear());
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await clickAddText(page);
  const attachedEditor = page.locator("[data-inline-text-editor]");
  await expect(attachedEditor).toHaveAttribute("placeholder", "Add text");
  await expect(attachedEditor).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(attachedEditor).toHaveCSS("border-top-width", "0px");
  await expect(attachedEditor).toHaveCSS("box-shadow", "none");
  await expect(attachedEditor).toHaveCSS("text-align", "center");
  const attachedEditorBox = await attachedEditor.boundingBox();
  expect(attachedEditorBox).not.toBeNull();
  // Endpoints snap to bar times, so the midpoint may drift by up to half a bar.
  const { barSpacing: attachedBarSpacing } = await page.evaluate(() =>
    window.__chartInteractionTest!.snapshot()
  );
  expect(
    Math.abs(
      attachedEditorBox!.x +
        attachedEditorBox!.width / 2 -
        (start.x + end.x) / 2,
    ),
  ).toBeLessThan(Math.max(2, attachedBarSpacing / 2 + 1));
  expect(
    Math.abs(
      attachedEditorBox!.y +
        attachedEditorBox!.height / 2 -
        (start.y + end.y) / 2,
    ),
  ).toBeLessThan(2);
  await attachedEditor.fill("Attached label");
  await attachedEditor.press("Escape");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.text).toBe("Attached label");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.text ?? "").toBe("");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0]?.text).toBe("Attached label");
});

test("\"+ Add text\" and its editor follow the chart when the viewport changes", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.6 };
  const end = { x: pane.x + pane.width * 0.5, y: pane.y + pane.height * 0.35 };
  await page.getByRole("button", { name: "Geometric shapes", exact: true }).click();
  await page.getByRole("button", { name: /^Rectangle\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.click(end.x, end.y);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).not.toBeNull();

  /** Centre of the shape and of what stands in it, a few frames after `zoom`. */
  const centresAfter = (zoom: number) => page.evaluate(async (factor) => {
    const chartHarness = window.__chartInteractionTest!;
    chartHarness.setBarSpacing(chartHarness.snapshot().barSpacing * factor);
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let i = 0; i < 3; i += 1) await frame();
    const harness = window.__drawingInteractionTest!;
    const id = harness.snapshot().selectedDrawingId!;
    const xs = harness.projectDrawing(id)!.map((point) => point.x);
    const text = harness.placedText(id)!;
    const editor = document.querySelector("[data-inline-text-editor]")?.getBoundingClientRect();
    return {
      shape: (Math.min(...xs) + Math.max(...xs)) / 2,
      text: text.x + text.width / 2,
      editor: editor ? editor.x + editor.width / 2 : null,
    };
  }, zoom);

  await page.mouse.move(end.x - 10, end.y, { steps: 3 });
  const before = await centresAfter(1);
  expect(Math.abs(before.text - before.shape)).toBeLessThan(2);
  const zoomed = await centresAfter(1.5);
  expect(Math.abs(zoomed.shape - before.shape)).toBeGreaterThan(10);
  expect(Math.abs(zoomed.text - zoomed.shape)).toBeLessThan(2);

  await clickAddText(page);
  const editing = await centresAfter(1 / 1.5);
  expect(Math.abs(editing.shape - zoomed.shape)).toBeGreaterThan(10);
  expect(Math.abs(editing.editor! - editing.shape)).toBeLessThan(2);
});

test("text of a line: offered on hover, typed in place, kept by a click elsewhere, dragged with the line", async ({ page }) => {
  const chart = await page.evaluate(() => window.__chartInteractionTest!.snapshot());
  const pane = chart.paneBoxes[0];
  const start = { x: pane.x + pane.width * 0.3, y: pane.y + pane.height * 0.6 };
  const end = { x: pane.x + pane.width * 0.6, y: pane.y + pane.height * 0.35 };
  const placed = () => page.evaluate(() => {
    const harness = window.__drawingInteractionTest!;
    return harness.placedText(harness.snapshot().drawings[0].id);
  });
  const cursor = () => page.evaluate(() =>
    document.querySelector<HTMLElement>("[data-drawing-cursor]")?.dataset.drawingCursor ?? null);
  const editor = page.locator("[data-inline-text-editor]");
  const text = async () => (await drawingSnapshot(page)).drawings[0].text ?? "";

  await page.getByRole("button", { name: "Trend tools", exact: true }).click();
  await page.getByRole("button", { name: /^Trendline\b/ }).last().click();
  await page.mouse.click(start.x, start.y);
  await page.mouse.move(end.x, end.y, { steps: 3 });
  await page.mouse.click(end.x, end.y);
  await page.mouse.move(pane.x + 20, pane.y + pane.height - 20);
  await expect.poll(placed).toBeNull();
  const onLine = { x: start.x + (end.x - start.x) * 0.25, y: start.y + (end.y - start.y) * 0.25 };
  await page.mouse.move(onLine.x, onLine.y, { steps: 3 });
  await expect.poll(placed).not.toBeNull();

  // Along the line, then up: like TradingView's, the prompt goes when the pointer leaves both the line and the text.
  const middle = await page.evaluate(() => {
    const harness = window.__drawingInteractionTest!;
    const [a, b] = harness.projectDrawing(harness.snapshot().drawings[0].id)!;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  });
  await page.mouse.move(middle.x, middle.y, { steps: 8 });
  const { x, y } = await textCentre(page);
  await page.mouse.move(x, y, { steps: 3 });
  await expect.poll(cursor).toBe("text");
  await page.mouse.click(x, y);
  await expect(editor).toBeFocused();
  await expect(page.getByRole("button", { name: "Settings", exact: true }).last()).toBeVisible();
  await page.keyboard.type("first");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second");
  expect(await text()).toBe("");
  await page.mouse.click(pane.x + 20, pane.y + pane.height - 20);
  await expect(editor).toHaveCount(0);
  await expect.poll(text).toBe("first\nsecond");
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).toBeNull();

  // The first click on the text selects, the second edits, a drag moves the line.
  const kept = await textCentre(page);
  await page.mouse.click(kept.x, kept.y);
  await expect.poll(async () => (await drawingSnapshot(page)).selectedDrawingId).not.toBeNull();
  await expect(editor).toHaveCount(0);
  const before = (await drawingSnapshot(page)).drawings[0].points[0].price;
  // Two presses within 350 ms are a double click, which opens the settings.
  await page.waitForTimeout(500);
  await page.mouse.down();
  await page.mouse.move(kept.x, kept.y - 40, { steps: 5 });
  await page.mouse.up();
  await expect(editor).toHaveCount(0);
  await expect.poll(async () => (await drawingSnapshot(page)).drawings[0].points[0].price).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  const moved = await textCentre(page);
  await page.mouse.click(moved.x, moved.y);
  await expect(editor).toHaveValue("first\nsecond");
  await editor.fill("");
  await editor.press("Escape");
  await expect.poll(text).toBe("");
});
