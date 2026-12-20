import { test } from "node:test";
import assert from "node:assert/strict";
import { installOffer } from "../app/js/ui/install.js";

test("the app offers its own install button where the browser allows it, and a one-time hint on iOS", () => {
  assert.equal(installOffer({ installed: false, promptReady: true, ios: false, hintDismissed: false }), "button");
  assert.equal(installOffer({ installed: false, promptReady: false, ios: true, hintDismissed: false }), "hint");
  assert.equal(installOffer({ installed: false, promptReady: false, ios: true, hintDismissed: true }), "none");
  assert.equal(installOffer({ installed: false, promptReady: false, ios: false, hintDismissed: false }), "none");
  assert.equal(installOffer({ installed: true, promptReady: true, ios: true, hintDismissed: false }), "none");
});
