/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { resetVerificationState } from "../src/auth/StoredSession";

void test("explicit verification reset clears only authentication state", () => {
  const original = {
    username: "user@example.org",
    password: "encrypted-password",
    country: "de",
    continent: "eu",
    deviceId: "stable-device-id",
    pollIntervalSeconds: 60,
    roomNames: [{ roomId: "living-room", name: "Wohnzimmer" }],
    authUserId: "expired-user",
    authToken: "encrypted-expired-token",
    verificationCode: "encrypted-old-code",
    riskTicket: "encrypted-risk-ticket",
    verifyId: "encrypted-verify-id",
    restartVerification: true,
  };

  const result = resetVerificationState(original);

  for (const key of [
    "authUserId",
    "authToken",
    "verificationCode",
    "riskTicket",
    "verifyId",
  ]) {
    assert.equal(result[key], "");
  }

  assert.equal(result.restartVerification, false);
  assert.equal(result.username, original.username);
  assert.equal(result.password, original.password);
  assert.equal(result.country, original.country);
  assert.equal(result.continent, original.continent);
  assert.equal(result.deviceId, original.deviceId);
  assert.equal(result.pollIntervalSeconds, original.pollIntervalSeconds);
  assert.deepEqual(result.roomNames, original.roomNames);

  // The input must remain unchanged.
  assert.equal(original.authToken, "encrypted-expired-token");
  assert.equal(original.restartVerification, true);
});
