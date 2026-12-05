/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import assert from "node:assert/strict";
import { constants, generateKeyPairSync, privateDecrypt } from "node:crypto";
import test from "node:test";
import {
  EcovacsAuthApiError,
  ModernEcovacsAuthenticator,
  createStableDeviceId,
} from "../src/ecovacs/EcovacsCloudSession";

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

void test("stable device ID is deterministic and eight characters long", () => {
  assert.equal(
    createStableDeviceId("adapter:user"),
    createStableDeviceId("adapter:user"),
  );
  assert.match(createStableDeviceId("adapter:user"), /^[A-F0-9]{8}$/);
});

void test("modern authenticator requests and completes e-mail device verification", async () => {
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");
  const calls: URL[] = [];
  // The fetch mock must return a Promise<Response> like the real fetch API.
  // eslint-disable-next-line @typescript-eslint/require-await
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);
    if (url.pathname.endsWith("/user/login")) {
      return jsonResponse({ code: "1013", msg: "verification required" });
    }
    if (url.pathname.endsWith("/common/getConfig")) {
      return jsonResponse({
        code: "0000",
        data: [
          {
            key: "PUBLIC.KEY.CONFIG",
            value: JSON.stringify({ publicKey: encodedKey }),
          },
        ],
      });
    }
    if (url.pathname.endsWith("/user/sendEmailVerifyCode")) {
      assert.notEqual(url.searchParams.get("encryptEmail"), "user@example.org");
      return jsonResponse({ code: "0000", data: {} });
    }
    if (url.pathname.endsWith("/user/verifyDevice")) {
      assert.equal(url.searchParams.get("verifyCode"), "123456");
      return jsonResponse({
        code: "0000",
        data: { uid: "user-id", accessToken: "access-token" },
      });
    }
    if (url.pathname === "/v1/global/auth/getAuthCode") {
      return jsonResponse({ code: "0000", data: { authCode: "auth-code" } });
    }
    if (url.pathname === "/api/users/user.do") {
      return jsonResponse({
        result: "ok",
        userId: "short-user-id",
        token: "session-token",
      });
    }
    throw new Error(`Unexpected request ${url.toString()}`);
  };
  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  await assert.rejects(
    auth.login("user@example.org", "secret"),
    EcovacsAuthApiError,
  );
  await auth.requestVerificationCode("user@example.org");
  const credentials = await auth.verifyDevice("user@example.org", "123456");

  assert.deepEqual(credentials, {
    userId: "short-user-id",
    token: "session-token",
  });
  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/common/getConfig")).length,
    1,
  );
  assert.ok(
    calls.every(
      (url) =>
        url.searchParams.get("authSign") ||
        url.pathname === "/api/users/user.do",
    ),
  );
});

void test("private API supports v1 and v2 endpoints", async () => {
  const calls: URL[] = [];

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);
    return Promise.resolve(jsonResponse({ code: "0000", data: {} }));
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const internal = auth as unknown as {
    callPrivate(
      endpoint: string,
      params: Record<string, string | number>,
      apiVersion?: "v1" | "v2",
    ): Promise<unknown>;
  };

  await internal.callPrivate("user/login", {});
  await internal.callPrivate("user/login2", {}, "v2");

  assert.equal(calls.length, 2);
  assert.match(calls[0].pathname, /^\/v1\/private\/de\//);
  assert.match(calls[1].pathname, /^\/v2\/private\/de\//);
  assert.ok(calls[0].pathname.endsWith("/user/login"));
  assert.ok(calls[1].pathname.endsWith("/user/login2"));

  const v1Parts = calls[0].pathname.split("/");
  const v2Parts = calls[1].pathname.split("/");

  assert.equal(v1Parts[7], "3.14.0");
  assert.equal(v2Parts[7], "3.17.2");

  for (const url of calls) {
    assert.ok(url.searchParams.get("authSign"));
    assert.ok(url.searchParams.get("authAppkey"));
  }
});

void test("API v2 encrypts account and password with RSA", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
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
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/login2")) {
      return Promise.resolve(
        jsonResponse({ code: "0000", data: { test: true } }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const result = await auth.loginV2("user@example.org", "test-password");

  assert.deepEqual(result, { test: true });

  const login = calls.find((url) => url.pathname.endsWith("/user/login2"));
  assert.ok(login, "API-v2 login request must exist");
  assert.match(login.pathname, /^\/v2\/private\/de\//);

  const decrypt = (value: string): string =>
    privateDecrypt(
      {
        key: privateKey,
        padding: constants.RSA_PKCS1_PADDING,
      },
      Buffer.from(value, "base64"),
    ).toString("utf8");

  const encryptedAccount = login.searchParams.get("encryptAccount");
  const encryptedPassword = login.searchParams.get("encryptPwd");

  assert.ok(encryptedAccount, "Encrypted account must exist");
  assert.ok(encryptedPassword, "Encrypted password must exist");

  assert.notEqual(encryptedAccount, "user@example.org");
  assert.notEqual(encryptedPassword, "test-password");

  assert.equal(decrypt(encryptedAccount), "user@example.org");
  assert.equal(decrypt(encryptedPassword), "test-password");

  assert.ok(login.searchParams.get("authSign"));
  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/common/getConfig")).length,
    1,
  );
});

void test("API v2 preserves HIGH_RISK challenge data", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );

    if (url.pathname.endsWith("/common/getConfig")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/login2")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: {
            loginResult: "HIGH_RISK",
            loginRiskScene: "NEW_DEVICE",
            riskTicket: "test-risk-ticket",
          },
        }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const result = await auth.loginV2("user@example.org", "test-password");

  assert.deepEqual(result, {
    loginResult: "HIGH_RISK",
    loginRiskScene: "NEW_DEVICE",
    riskTicket: "test-risk-ticket",
  });
});

void test("API v2 requests a risk-verification email code", async () => {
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
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/sendEmailVerifyCode")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: { verifyId: "test-verify-id" },
        }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const verifyId = await auth.requestRiskVerificationCode("user@example.org");

  assert.equal(verifyId, "test-verify-id");

  const request = calls.find((url) =>
    url.pathname.endsWith("/user/sendEmailVerifyCode"),
  );
  assert.ok(request);
  assert.equal(request.pathname.split("/")[7], "3.17.2");
  assert.match(request.pathname, /^\/v1\/private\/de\//);
  assert.equal(
    request.searchParams.get("verifyType"),
    "EMAIL_LOGIN_RISK_CHECK",
  );
  assert.notEqual(request.searchParams.get("encryptEmail"), "user@example.org");
  assert.ok(request.searchParams.get("authSign"));
});

void test("API v2 rejects risk-verification responses without verifyId", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );

    if (url.pathname.endsWith("/common/getConfig")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/sendEmailVerifyCode")) {
      return Promise.resolve(jsonResponse({ code: "0000", data: {} }));
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  await assert.rejects(
    auth.requestRiskVerificationCode("user@example.org"),
    /no verifyId/,
  );
});

void test("API v2 completes high-risk login verification", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", {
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
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/loginByRiskVerify")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: {
            uid: "user-id",
            accessToken: "access-token",
          },
        }),
      );
    }

    if (url.pathname === "/v1/global/auth/getAuthCode") {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: { authCode: "auth-code" },
        }),
      );
    }

    if (url.pathname === "/api/users/user.do") {
      return Promise.resolve(
        jsonResponse({
          result: "ok",
          userId: "short-user-id",
          token: "session-token",
        }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const credentials = await auth.verifyRiskLogin(
    "user@example.org",
    " 123456 ",
    "test-risk-ticket",
    "test-verify-id",
  );

  assert.deepEqual(credentials, {
    userId: "short-user-id",
    token: "session-token",
  });

  const request = calls.find((url) =>
    url.pathname.endsWith("/user/loginByRiskVerify"),
  );
  assert.ok(request);
  assert.ok(request.pathname.startsWith("/v2/private/de/"));
  assert.equal(request.searchParams.get("riskTicket"), "test-risk-ticket");
  assert.equal(request.searchParams.get("verifyId"), "test-verify-id");
  assert.equal(request.searchParams.get("verifyCode"), "123456");

  const encryptedEmail = request.searchParams.get("encryptEmail");
  assert.ok(encryptedEmail);
  assert.equal(
    privateDecrypt(
      {
        key: privateKey,
        padding: constants.RSA_PKCS1_PADDING,
      },
      Buffer.from(encryptedEmail, "base64"),
    ).toString("utf8"),
    "user@example.org",
  );
  assert.ok(request.searchParams.get("authSign"));
});

void test("API v2 rejects incomplete risk-verification data", async () => {
  const fetcher: typeof fetch = () => {
    throw new Error("No network request expected");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  await assert.rejects(
    auth.verifyRiskLogin("user@example.org", "", "ticket", "verify-id"),
    /Incomplete Ecovacs risk-verification credentials/,
  );
  await assert.rejects(
    auth.verifyRiskLogin("user@example.org", "123456", "", "verify-id"),
    /Incomplete Ecovacs risk-verification credentials/,
  );
  await assert.rejects(
    auth.verifyRiskLogin("user@example.org", "123456", "ticket", ""),
    /Incomplete Ecovacs risk-verification credentials/,
  );
});

void test("API v2 HIGH_RISK requests exactly one email verification code", async () => {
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
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/login2")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: {
            loginResult: "HIGH_RISK",
            riskTicket: "secret-test-risk-ticket",
          },
        }),
      );
    }

    if (url.pathname.endsWith("/user/sendEmailVerifyCode")) {
      assert.equal(
        url.searchParams.get("verifyType"),
        "EMAIL_LOGIN_RISK_CHECK",
      );
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: { verifyId: "secret-test-verify-id" },
        }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  let caught: unknown;
  try {
    await auth.loginV2WithRiskVerification("user@example.org", "test-password");
  } catch (error) {
    caught = error;
  }

  assert.ok(caught instanceof Error);
  assert.equal(caught.name, "RiskChallengeRequiredError");

  const challenge = caught as Error & {
    riskTicket: string;
    verifyId: string;
  };

  assert.equal(challenge.riskTicket, "secret-test-risk-ticket");
  assert.equal(challenge.verifyId, "secret-test-verify-id");
  assert.ok(!challenge.message.includes(challenge.riskTicket));
  assert.ok(!challenge.message.includes(challenge.verifyId));
  assert.ok(!(challenge.stack ?? "").includes(challenge.riskTicket));
  assert.ok(!(challenge.stack ?? "").includes(challenge.verifyId));

  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/user/login2")).length,
    1,
  );
  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/user/sendEmailVerifyCode"))
      .length,
    1,
  );
  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/user/loginByRiskVerify"))
      .length,
    0,
  );
});

void test("API v2 SUCCESS completes portal authentication", async () => {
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
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/login2")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: {
            loginResult: "SUCCESS",
            uid: "test-user-id",
            accessToken: "test-access-token",
          },
        }),
      );
    }

    if (url.pathname === "/v1/global/auth/getAuthCode") {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: { authCode: "test-auth-code" },
        }),
      );
    }

    if (url.pathname === "/api/users/user.do") {
      return Promise.resolve(
        jsonResponse({
          result: "ok",
          userId: "test-portal-user",
          token: "test-session-token",
        }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const credentials = await auth.loginV2WithRiskVerification(
    "user@example.org",
    "test-password",
  );

  assert.deepEqual(credentials, {
    userId: "test-portal-user",
    token: "test-session-token",
  });

  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/user/login2")).length,
    1,
  );
  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/user/sendEmailVerifyCode"))
      .length,
    0,
  );
  assert.equal(
    calls.filter((url) => url.pathname.endsWith("/user/loginByRiskVerify"))
      .length,
    0,
  );
});

void test("API v2 rejects unexpected login results", async () => {
  const { publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });
  const encodedKey = publicKey
    .export({ type: "spki", format: "der" })
    .toString("base64");

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );

    if (url.pathname.endsWith("/common/getConfig")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: [
            {
              key: "PUBLIC.KEY.CONFIG",
              value: JSON.stringify({ publicKey: encodedKey }),
            },
          ],
        }),
      );
    }

    if (url.pathname.endsWith("/user/login2")) {
      return Promise.resolve(
        jsonResponse({
          code: "0000",
          data: { loginResult: "UNKNOWN" },
        }),
      );
    }

    throw new Error("Unexpected authentication endpoint");
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  await assert.rejects(
    auth.loginV2WithRiskVerification("user@example.org", "test-password"),
    /Unexpected Ecovacs API-v2 login result/,
  );
});

void test("RSA public keys are cached separately by app version", async () => {
  const versions = ["3.14.0", "3.17.2"] as const;
  const keys = versions.map(() =>
    generateKeyPairSync("rsa", { modulusLength: 2048 }),
  );
  const calls: URL[] = [];

  const fetcher: typeof fetch = (input) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url,
    );
    calls.push(url);

    if (!url.pathname.endsWith("/common/getConfig")) {
      throw new Error("Unexpected authentication endpoint");
    }

    const version = url.pathname.split("/")[7];
    const index = versions.findIndex((value) => value === version);
    if (index < 0) {
      throw new Error("Unexpected Ecovacs app version");
    }

    const encodedKey = keys[index].publicKey
      .export({ type: "spki", format: "der" })
      .toString("base64");

    return Promise.resolve(
      jsonResponse({
        code: "0000",
        data: [
          {
            key: "PUBLIC.KEY.CONFIG",
            value: JSON.stringify({ publicKey: encodedKey }),
          },
        ],
      }),
    );
  };

  const auth = new ModernEcovacsAuthenticator(
    { deviceId: "A1B2C3D4", country: "de", continent: "eu" },
    fetcher,
  );

  const internal = auth as unknown as {
    encryptValue(value: string, appVersion: string): Promise<string>;
  };

  for (const [index, version] of versions.entries()) {
    for (const value of ["first-value", "second-value"]) {
      const encrypted = await internal.encryptValue(value, version);
      const decrypted = privateDecrypt(
        {
          key: keys[index].privateKey,
          padding: constants.RSA_PKCS1_PADDING,
        },
        Buffer.from(encrypted, "base64"),
      ).toString("utf8");

      assert.equal(decrypted, value);
      assert.notEqual(encrypted, value);
    }
  }

  assert.equal(calls.length, 2);

  for (const version of versions) {
    const requests = calls.filter(
      (url) => url.pathname.split("/")[7] === version,
    );

    assert.equal(requests.length, 1);
    assert.ok(requests[0].pathname.startsWith("/v1/private/de/"));
    assert.ok(requests[0].pathname.endsWith("/common/getConfig"));
    assert.ok(requests[0].searchParams.get("authSign"));
  }
});
