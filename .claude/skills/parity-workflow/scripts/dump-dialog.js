// Paste into the page (javascript_tool), then: await window.__dumpDialog()
// Walks every tab of the open dialog and returns its rows as text so the
// reference product and MarketLens can be compared as plain text diffs.
window.__dumpDialog = async (skip = ["Visibility", "visibility"]) => {
  const dialog = document.querySelector("[role=dialog]");
  if (!dialog) return "no dialog";
  const tabs = [...dialog.querySelectorAll("[role=tab]")];
  const out = { tabs: tabs.map((tab) => tab.textContent.trim()).join(",") };
  for (const tab of tabs) {
    const name = tab.textContent.trim();
    if (skip.includes(name)) continue;
    tab.click();
    await new Promise((resolve) => setTimeout(resolve, 350));
    const body =
      dialog.querySelector("[data-dialog-body]") ??
      dialog.querySelector("[class*=scrollable]") ??
      dialog;
    const rows = [];
    const walk = (element) => {
      for (const child of element.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const text = child.textContent.trim();
          if (text) rows.push(text);
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE || child.tagName === "svg") continue;
        const label = child.getAttribute("aria-label");
        const dataName = child.getAttribute("data-name");
        if (child.tagName === "INPUT") {
          rows.push(child.type === "checkbox" ? `[${child.checked ? "x" : " "}]` : `<${child.value}>`);
        } else if (child.tagName === "SELECT") {
          rows.push(`{${child.options[child.selectedIndex]?.text ?? ""}}`);
        } else if (child.tagName === "TEXTAREA") {
          rows.push("<textarea>");
        } else if (child.getAttribute("role") === "checkbox") {
          rows.push(`[${child.getAttribute("aria-checked") === "true" ? "x" : " "}]`);
        } else {
          if (dataName) rows.push(`{${dataName}}`);
          else if (label && child.tagName === "BUTTON") rows.push(`(${label})`);
          walk(child);
        }
      }
    };
    walk(body);
    out[name] = rows.join(" | ");
  }
  tabs[0]?.click();
  return JSON.stringify(out);
};
