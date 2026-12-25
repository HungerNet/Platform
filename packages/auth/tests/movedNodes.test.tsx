import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tolerateMovedNodes } from "../src/movedNodes";

let undo: () => void;
beforeEach(() => {
  undo = tolerateMovedNodes();
});
afterEach(() => undo());

/** What a browser's translation does with a text. */
function translate(text: Node, translation: string) {
  const font = document.createElement("font");
  font.textContent = translation;
  text.parentNode!.replaceChild(font, text);
}

it("lets React change a page that the browser has translated", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const box = document.createElement("div");
  const root = createRoot(box);
  const draw = (loading: boolean) => act(async () => root.render(<p>{loading ? <b>…</b> : null}{loading ? "Loading" : <i>Ready</i>}</p>));
  await draw(true);
  translate(box.querySelector("p")!.lastChild!, "Lädt");
  await draw(false);
  expect(box.querySelector("b")).toBeNull();
  expect(box.querySelector("i")?.textContent).toBe("Ready");
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("finds nodes that were moved into another element, and leaves other nodes alone", () => {
  const box = document.createElement("div");
  box.innerHTML = "<font><a></a></font><b></b>";
  const [link, bold, added, stranger] = [box.querySelector("a")!, box.querySelector("b")!, document.createElement("i"), document.createElement("u")];
  const elsewhere = document.createElement("div");
  elsewhere.append(stranger);
  box.insertBefore(added, link);
  expect(box.innerHTML).toBe("<i></i><font><a></a></font><b></b>");
  expect(box.removeChild(link)).toBe(link);
  expect(box.removeChild(bold)).toBe(bold);
  expect(box.innerHTML).toBe("<i></i><font></font>");
  box.removeChild(stranger);
  expect(elsewhere.contains(stranger)).toBe(true);
  box.insertBefore(bold, stranger);
  expect(box.lastChild).toBe(bold);
});
