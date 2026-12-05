/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H. */

import type { CloudCredentials } from "../domain/types";

/**
 * Prepares session credentials for storage in the adapter's native configuration.
 * Foreign-object writes require encrypted values, unlike this.config at runtime.
 *
 * @param storedNative - Existing native configuration values to preserve.
 * @param credentials - Authenticated user ID and session token.
 * @param encrypt - Encrypts the session token before it is stored.
 * @returns Updated native configuration with encrypted credentials.
 */
export function storeSessionCredentials(
  storedNative: Record<string, unknown>,
  credentials: CloudCredentials,
  encrypt: (value: string) => string,
): Record<string, unknown> {
  return {
    ...storedNative,
    authUserId: credentials.userId,
    authToken: encrypt(credentials.token),
    verificationCode: "",
    riskTicket: "",
    verifyId: "",
  };
}

/**
 * Encrypts and stores a pending Ecovacs login-risk challenge.
 * Existing native configuration values are preserved.
 *
 * @param storedNative - Current native configuration.
 * @param riskTicket - Ticket returned by the Ecovacs login API.
 * @param verifyId - ID returned by the email-verification request.
 * @param encrypt - ioBroker-compatible encryption function.
 * @returns Native configuration with encrypted challenge values.
 */
export function storeRiskChallenge(
  storedNative: Record<string, unknown>,
  riskTicket: string,
  verifyId: string,
  encrypt: (value: string) => string,
): Record<string, unknown> {
  if (!riskTicket.trim() || !verifyId.trim()) {
    throw new Error("Incomplete Ecovacs risk challenge");
  }

  return {
    ...storedNative,
    riskTicket: encrypt(riskTicket.trim()),
    verifyId: encrypt(verifyId.trim()),
    verificationCode: "",
  };
}

/**
 * Clears obsolete authentication data after an explicit user reset.
 * Preserves account credentials and unrelated adapter settings.
 *
 * @param storedNative - Existing adapter configuration.
 * @returns Configuration ready for a fresh authentication attempt.
 */
export function resetVerificationState(
  storedNative: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...storedNative,
    authUserId: "",
    authToken: "",
    verificationCode: "",
    riskTicket: "",
    verifyId: "",
    restartVerification: false,
  };
}
