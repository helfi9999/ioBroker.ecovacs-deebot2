/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H. */

import assert from "node:assert/strict";
import test from "node:test";
import { VerificationRequiredError } from "../src/auth/SessionManager";
import { EcovacsCloudSession } from "../src/ecovacs/EcovacsCloudSession";

void test("pending risk challenge waits without requesting another email code", async () => {
  const session = new EcovacsCloudSession(
    {
      deviceId: "A1B2C3D4",
      country: "de",
      continent: "eu",
    },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
  );

  const riskTicket = "sensitive-pending-ticket";
  const verifyId = "sensitive-pending-verify-id";

  await assert.rejects(
    session.login("user@example.org", "test-password", undefined, undefined, {
      riskTicket,
      verifyId,
    }),
    (error: unknown) => {
      assert.ok(error instanceof VerificationRequiredError);
      assert.match(error.message, /wartet auf den bereits angeforderten/);
      assert.ok(!error.message.includes(riskTicket));
      assert.ok(!error.message.includes(verifyId));
      assert.ok(!(error.stack ?? "").includes(riskTicket));
      assert.ok(!(error.stack ?? "").includes(verifyId));
      return true;
    },
  );

  assert.equal(session.authCredentials(), null);
});

void test("incomplete risk challenges are rejected before authentication", async () => {
  const cases = [
    { riskTicket: "", verifyId: "test-verify-id" },
    { riskTicket: "test-risk-ticket", verifyId: "" },
  ];

  for (const riskChallenge of cases) {
    const session = new EcovacsCloudSession(
      {
        deviceId: "A1B2C3D4",
        country: "de",
        continent: "eu",
      },
      () => {
        throw new Error("Unexpected warning");
      },
      {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    );

    await assert.rejects(
      session.login(
        "user@example.org",
        "test-password",
        "123456",
        undefined,
        riskChallenge,
      ),
      (error: unknown) => {
        assert.ok(error instanceof VerificationRequiredError);
        assert.match(error.message, /Sicherheitsprüfung ist unvollständig/);
        assert.ok(!error.message.includes("test-risk-ticket"));
        assert.ok(!error.message.includes("test-verify-id"));
        return true;
      },
    );

    assert.equal(session.authCredentials(), null);
  }
});

void test("legacy verification code is rejected before API-v2 login", async () => {
  const session = new EcovacsCloudSession(
    {
      deviceId: "A1B2C3D4",
      country: "de",
      continent: "eu",
    },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
  );

  await assert.rejects(
    session.login(
      "user@example.org",
      "test-password",
      "123456",
      undefined,
      undefined,
    ),
    (error: unknown) => {
      assert.ok(error instanceof VerificationRequiredError);
      assert.match(error.message, /alter Ecovacs-Verifizierungscode/);
      assert.ok(!error.message.includes("test-password"));
      assert.ok(!(error.stack ?? "").includes("test-password"));
      return true;
    },
  );

  assert.equal(session.authCredentials(), null);
});
