import assert from "node:assert/strict";
import { test } from "node:test";
import { lockBodyScroll } from "../src/lib/body-scroll-lock";

test("overlapping overlays keep the page locked regardless of close order", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const body = { style: { overflow: "auto" } };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { body } });
  try {
    const closeAssistant = lockBodyScroll();
    const closePicker = lockBodyScroll();
    assert.equal(body.style.overflow, "hidden");
    closeAssistant();
    assert.equal(body.style.overflow, "hidden");
    closeAssistant(); // repeated cleanup must not release the picker's lock
    assert.equal(body.style.overflow, "hidden");
    closePicker();
    assert.equal(body.style.overflow, "auto");

    const closeAgain = lockBodyScroll();
    closeAgain();
    assert.equal(body.style.overflow, "auto");
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
