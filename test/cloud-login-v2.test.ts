/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H. */

import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import {
  RiskChallengeRequiredError,
  VerificationRequiredError,
} from "../src/auth/SessionManager";
import {
  EcovacsAuthApiError,
  EcovacsCloudSession,
} from "../src/ecovacs/EcovacsCloudSession";
import { resetVerificationState } from "../src/auth/StoredSession";

void test("cloud session starts API-v2 login and propagates HIGH_RISK", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const calls: URL[] = [];

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);

    const version = url.pathname.split("/")[7];

    if (url.pathname.endsWith("/common/getConfig")) {
      assert.equal(version, "3.17.2");
      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "0000",
            data: [
              {
                key: "PUBLIC.KEY.CONFIG",
                value: JSON.stringify({ publicKey: encodedKey }),
              },
            ],
          }),
          { status: 200 },
        ),
      );
    }

    if (url.pathname.endsWith("/user/login2")) {
      assert.equal(version, "3.17.2");
      assert.ok(url.pathname.startsWith("/v2/private/de/"));
      assert.ok(url.searchParams.get("encryptAccount"));
      assert.ok(url.searchParams.get("encryptPwd"));

      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "0000",
            data: {
              loginResult: "HIGH_RISK",
              riskTicket: "secret-risk-ticket",
            },
          }),
          { status: 200 },
        ),
      );
    }

    if (url.pathname.endsWith("/user/sendEmailVerifyCode")) {
      assert.equal(version, "3.17.2");
      assert.equal(
        url.searchParams.get("verifyType"),
        "EMAIL_LOGIN_RISK_CHECK",
      );

      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "0000",
            data: { verifyId: "secret-verify-id" },
          }),
          { status: 200 },
        ),
      );
    }

    throw new Error("Unexpected authentication request");
  };

  const session = new EcovacsCloudSession(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    fetcher,
  );

  await assert.rejects(
    session.login("user@example.org", "test-password"),
    (error: unknown) => {
      assert.ok(error instanceof RiskChallengeRequiredError);
      assert.equal(error.riskTicket, "secret-risk-ticket");
      assert.equal(error.verifyId, "secret-verify-id");

      for (const text of [error.message, error.stack ?? ""]) {
        assert.ok(!text.includes(error.riskTicket));
        assert.ok(!text.includes(error.verifyId));
      }
      return true;
    },
  );

  assert.deepEqual(
    calls.map((url) => url.pathname.split("/").pop()),
    ["getConfig", "login2", "sendEmailVerifyCode"],
  );
  assert.equal(session.authCredentials(), null);
});

void test("cloud session handles invalid API-v2 verification codes", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const calls: URL[] = [];

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);

    if (url.pathname.endsWith("/common/getConfig")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "0000",
            data: [
              {
                key: "PUBLIC.KEY.CONFIG",
                value: JSON.stringify({ publicKey: encodedKey }),
              },
            ],
          }),
          { status: 200 },
        ),
      );
    }

    if (url.pathname.endsWith("/user/loginByRiskVerify")) {
      assert.ok(url.pathname.startsWith("/v2/private/de/"));
      assert.equal(url.searchParams.get("riskTicket"), "test-risk-ticket");
      assert.equal(url.searchParams.get("verifyId"), "test-verify-id");
      assert.equal(url.searchParams.get("verifyCode"), "123456");

      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "1012",
            msg: "Verification code invalid",
          }),
          { status: 200 },
        ),
      );
    }

    throw new Error("Unexpected authentication request");
  };

  const session = new EcovacsCloudSession(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    fetcher,
  );

  await assert.rejects(
    session.login("user@example.org", "test-password", " 123456 ", undefined, {
      riskTicket: "test-risk-ticket",
      verifyId: "test-verify-id",
    }),
    (error: unknown) => {
      assert.ok(error instanceof VerificationRequiredError);
      assert.equal(error.code, "1012");
      assert.match(error.message, /ungültig oder abgelaufen/);
      assert.ok(!error.message.includes("test-risk-ticket"));
      assert.ok(!error.message.includes("test-verify-id"));
      return true;
    },
  );

  assert.deepEqual(
    calls.map((url) => url.pathname.split("/").pop()),
    ["getConfig", "loginByRiskVerify"],
  );
  assert.equal(session.authCredentials(), null);
});

void test("cloud session completes saved API-v2 risk challenge", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const calls: URL[] = [];

  const respond = (body: unknown): Promise<Response> =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);

    if (url.pathname.endsWith("/common/getConfig")) {
      assert.equal(url.pathname.split("/")[7], "3.17.2");
      return respond({
        code: "0000",
        data: [
          {
            key: "PUBLIC.KEY.CONFIG",
            value: JSON.stringify({ publicKey: encodedKey }),
          },
        ],
      });
    }

    if (url.pathname.endsWith("/user/loginByRiskVerify")) {
      assert.ok(url.pathname.startsWith("/v2/private/de/"));
      assert.equal(url.searchParams.get("riskTicket"), "saved-risk-ticket");
      assert.equal(url.searchParams.get("verifyId"), "saved-verify-id");
      assert.equal(url.searchParams.get("verifyCode"), "123456");
      assert.ok(url.searchParams.get("encryptEmail"));
      return respond({
        code: "0000",
        data: {
          uid: "ecovacs-user",
          accessToken: "ecovacs-access-token",
        },
      });
    }

    if (url.pathname === "/v1/global/auth/getAuthCode") {
      return respond({
        code: "0000",
        data: { authCode: "test-auth-code" },
      });
    }

    if (url.pathname === "/api/users/user.do") {
      return respond({
        result: "ok",
        userId: "portal-user",
        token: "portal-session-token",
      });
    }

    throw new Error("Unexpected authentication request");
  };

  const session = new EcovacsCloudSession(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    fetcher,
  );

  try {
    await session.login(
      "user@example.org",
      "test-password",
      " 123456 ",
      undefined,
      {
        riskTicket: "saved-risk-ticket",
        verifyId: "saved-verify-id",
      },
    );

    assert.deepEqual(session.authCredentials(), {
      userId: "portal-user",
      token: "portal-session-token",
    });

    assert.deepEqual(
      calls.map((url) => url.pathname.split("/").pop()),
      ["getConfig", "loginByRiskVerify", "getAuthCode", "user.do"],
    );

    assert.equal(
      calls.filter((url) => url.pathname.endsWith("/user/sendEmailVerifyCode"))
        .length,
      0,
    );
    assert.equal(
      calls.filter((url) => url.pathname.endsWith("/user/login2")).length,
      0,
    );
  } finally {
    await session.close();
  }
});

void test("cloud session preserves unexpected risk-verification API errors", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const calls: string[] = [];
  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url.pathname.split("/").pop() ?? "");

    if (url.pathname.endsWith("/common/getConfig")) {
      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "0000",
            data: [
              {
                key: "PUBLIC.KEY.CONFIG",
                value: JSON.stringify({ publicKey: encodedKey }),
              },
            ],
          }),
          { status: 200 },
        ),
      );
    }

    if (url.pathname.endsWith("/user/loginByRiskVerify")) {
      assert.equal(url.searchParams.get("riskTicket"), "test-risk-ticket");
      assert.equal(url.searchParams.get("verifyId"), "test-verify-id");
      return Promise.resolve(
        new Response(
          JSON.stringify({
            code: "1099",
            msg: "Simulated unexpected risk verification failure",
          }),
          { status: 200 },
        ),
      );
    }

    throw new Error("Unexpected authentication request");
  };

  const session = new EcovacsCloudSession(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    fetcher,
  );

  await assert.rejects(
    session.login("user@example.org", "test-password", "123456", undefined, {
      riskTicket: "test-risk-ticket",
      verifyId: "test-verify-id",
    }),
    (error: unknown) => {
      assert.ok(error instanceof EcovacsAuthApiError);
      assert.equal(error.code, "1099");
      assert.ok(!(error instanceof VerificationRequiredError));
      assert.ok(!error.message.includes("test-risk-ticket"));
      assert.ok(!error.message.includes("test-verify-id"));
      return true;
    },
  );

  assert.deepEqual(calls, ["getConfig", "loginByRiskVerify"]);
  assert.equal(session.authCredentials(), null);
});

void test("cloud authentication renewal propagates API-v2 HIGH_RISK", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });

  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const calls: URL[] = [];

  const respond = (body: unknown): Promise<Response> =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);

    if (url.pathname.endsWith("/common/getConfig")) {
      assert.equal(url.pathname.split("/")[7], "3.17.2");
      return respond({
        code: "0000",
        data: [
          {
            key: "PUBLIC.KEY.CONFIG",
            value: JSON.stringify({ publicKey: encodedKey }),
          },
        ],
      });
    }

    if (url.pathname.endsWith("/user/login2")) {
      assert.ok(url.pathname.startsWith("/v2/private/de/"));
      return respond({
        code: "0000",
        data: {
          loginResult: "HIGH_RISK",
          riskTicket: "renewal-risk-ticket",
        },
      });
    }

    if (url.pathname.endsWith("/user/sendEmailVerifyCode")) {
      assert.equal(
        url.searchParams.get("verifyType"),
        "EMAIL_LOGIN_RISK_CHECK",
      );
      return respond({
        code: "0000",
        data: { verifyId: "renewal-verify-id" },
      });
    }

    throw new Error("Unexpected authentication request");
  };

  const session = new EcovacsCloudSession(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    fetcher,
  );

  await assert.rejects(
    session.refreshAuthentication("user@example.org", "test-password"),
    (error: unknown) => {
      assert.ok(error instanceof RiskChallengeRequiredError);
      assert.equal(error.riskTicket, "renewal-risk-ticket");
      assert.equal(error.verifyId, "renewal-verify-id");

      for (const publicText of [error.message, error.stack ?? ""]) {
        assert.ok(!publicText.includes(error.riskTicket));
        assert.ok(!publicText.includes(error.verifyId));
      }
      return true;
    },
  );

  assert.deepEqual(
    calls.map((url) => url.pathname.split("/").pop()),
    ["getConfig", "login2", "sendEmailVerifyCode"],
  );

  assert.equal(session.authCredentials(), null);
});

void test("verification reset starts a fresh API-v2 risk challenge", async () => {
  const cleaned = resetVerificationState({
    username: "user@example.org",
    password: "test-password",
    authUserId: "expired-user",
    authToken: "expired-token",
    verificationCode: "old-code",
    riskTicket: "expired-risk-ticket",
    verifyId: "expired-verify-id",
    restartVerification: true,
  });

  for (const key of [
    "authUserId",
    "authToken",
    "verificationCode",
    "riskTicket",
    "verifyId",
  ]) {
    assert.equal(cleaned[key], "");
  }
  assert.equal(cleaned.restartVerification, false);

  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const calls: string[] = [];

  const respond = (body: unknown): Promise<Response> =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );

    const endpoint = url.pathname.split("/").pop() ?? "";
    calls.push(endpoint);

    if (endpoint === "getConfig") {
      return respond({
        code: "0000",
        data: [
          {
            key: "PUBLIC.KEY.CONFIG",
            value: JSON.stringify({ publicKey: encodedKey }),
          },
        ],
      });
    }

    if (endpoint === "login2") {
      assert.ok(url.pathname.startsWith("/v2/private/de/"));
      return respond({
        code: "0000",
        data: {
          loginResult: "HIGH_RISK",
          riskTicket: "fresh-risk-ticket",
        },
      });
    }

    if (endpoint === "sendEmailVerifyCode") {
      assert.equal(
        url.searchParams.get("verifyType"),
        "EMAIL_LOGIN_RISK_CHECK",
      );
      return respond({
        code: "0000",
        data: { verifyId: "fresh-verify-id" },
      });
    }

    throw new Error("Unexpected authentication request");
  };

  const session = new EcovacsCloudSession(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    () => {
      throw new Error("Unexpected warning");
    },
    {} as ConstructorParameters<typeof EcovacsCloudSession>[2],
    fetcher,
  );

  try {
    await assert.rejects(
      session.login(
        String(cleaned.username),
        String(cleaned.password),
        String(cleaned.verificationCode),
      ),
      (error: unknown) => {
        assert.ok(error instanceof RiskChallengeRequiredError);
        assert.equal(error.riskTicket, "fresh-risk-ticket");
        assert.equal(error.verifyId, "fresh-verify-id");
        assert.ok(!error.message.includes(error.riskTicket));
        assert.ok(!error.message.includes(error.verifyId));
        return true;
      },
    );

    assert.deepEqual(calls, ["getConfig", "login2", "sendEmailVerifyCode"]);
    assert.equal(session.authCredentials(), null);
  } finally {
    await session.close();
  }
});
