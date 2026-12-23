/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import {
  constants as cryptoConstants,
  createHash,
  createPublicKey,
  publicEncrypt,
} from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
  RiskChallengeRequiredError,
  VerificationRequiredError,
} from "../auth/SessionManager";
import type { TimerService } from "./TimerService";
import type {
  CloudCredentials,
  CloudSession,
  CloudSessionFactory,
  Point,
  RobotCapabilities,
  RobotCommand,
  RobotDescriptor,
  RobotMapSourceUpdate,
  RobotSettingName,
  RobotTelemetryValue,
  RobotTransport,
} from "../domain/types";

const loadVendorModule = createRequire(__filename);

type RawDevice = Record<string, unknown>;
type JsonObject = Record<string, unknown>;

function apiValueToString(value: unknown, fallback = ""): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : fallback;
}

interface VacBotLike {
  deviceClass?: string;
  timerService?: TimerService;
  createMapDataObject?: boolean;
  mapDataObject?: unknown;
  mapDataObjectQueue?: Array<{ type?: string }>;
  ecovacs?: {
    handleMessage?: (topic: string, payload: unknown, type?: string) => void;
    disconnect?: () => unknown;
    on?: (event: string, listener: () => void) => void;
    removeListener?: (event: string, listener: () => void) => void;
    client?: { end(force?: boolean): unknown; disconnecting?: boolean };
  };
  deviceImageURL?: string;
  currentSpotAreas?: unknown;
  currentCustomAreaValues?: unknown;
  connect?: () => void | Promise<void>;
  disconnect?: () => void | Promise<void>;
  disconnectAsync?: () => Promise<void>;
  on(name: string, listener: (value?: unknown) => void): void;
  removeListener?: (name: string, listener: (value?: unknown) => void) => void;
  run(command: string, ...args: unknown[]): void;
  hasMappingCapabilities?: () => boolean;
  hasSpotAreaCleaningMode?: () => boolean;
  hasCustomAreaCleaningMode?: () => boolean;
  hasMoppingSystem?: () => boolean;
  hasVacuumPowerAdjustment?: () => boolean;
  hasMainBrush?: () => boolean;
  hasSideBrush?: () => boolean;
  hasFilter?: () => boolean;
  hasUnitCareInfo?: () => boolean;
  hasRoundMopInfo?: () => boolean;
  hasAutoEmptyStation?: () => boolean;
  is950type?: () => boolean;
  getProtocol?: () => string;
}

interface EcoVacsApiLike {
  uid: string;
  user_access_token: string;
  devices(): Promise<RawDevice[] | Record<string, RawDevice>>;
  getVacBotObj(device: RawDevice): VacBotLike;
}

interface EcoVacsModule {
  EcoVacsAPI: new (
    deviceId: string,
    country: string,
    continent?: string,
  ) => EcoVacsApiLike;
}

interface Credentials {
  userId: string;
  token: string;
}

/**
 * Represents an error returned by the Ecovacs authentication API.
 */
export class EcovacsAuthApiError extends Error {
  /**
   * Creates an authentication error with its API error code.
   *
   * @param code - Error code reported by the API.
   * @param message - Description of the error.
   */
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "EcovacsAuthApiError";
  }
}

/**
 * Handles modern Ecovacs account and device authentication.
 */
export class ModernEcovacsAuthenticator {
  private static readonly clientKey = "1520391301804";
  private static readonly clientSecret = "6c319b2a5cd3e66e39159c2e28f2fce9";
  private static readonly authClientKey = "1520391491841";
  private static readonly authClientSecret = "77ef58ce3afbe337da74aa8c5ab963a9";
  private static readonly meta = {
    lang: "EN",
    appCode: "global_e",
    appVersion: "3.14.0",
    channel: "google_play",
    deviceType: "1",
  } as const;

  private readonly publicKeys = new Map<
    string,
    ReturnType<typeof createPublicKey>
  >();

  /**
   * Creates an authenticator using the supplied API configuration.
   *
   * @param options - Configuration options.
   * @param options.deviceId - Stable client device identifier.
   * @param options.country - Two-letter country code.
   * @param options.continent - Ecovacs server region.
   * @param fetcher - Value of fetcher.
   */
  constructor(
    private readonly options: {
      deviceId: string;
      country: string;
      continent: string;
    },
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  /**
   * Authenticates an Ecovacs account.
   *
   * @param account - Ecovacs account identifier.
   * @param password - Ecovacs account password.
   */
  async login(account: string, password: string): Promise<Credentials> {
    const data = await this.callPrivate("user/login", {
      account,
      password: this.md5(password),
    });
    return this.completeLogin(data);
  }

  /**
   * Starts the API-v2 login using RSA-encrypted account credentials.
   * The returned response may contain a HIGH_RISK challenge.
   *
   * @param account - Ecovacs account identifier.
   * @param password - Plaintext password to encrypt before transmission.
   * @returns API-v2 login response for subsequent processing.
   */
  async loginV2(account: string, password: string): Promise<unknown> {
    return this.callPrivate(
      "user/login2",
      {
        encryptAccount: await this.encryptValue(account, "3.17.2"),
        encryptPwd: await this.encryptValue(password, "3.17.2"),
      },
      "v2",
    );
  }

  /**
   * Handles API-v2 login success or a new email-risk challenge.
   *
   * @param account - Ecovacs account identifier.
   * @param password - Plaintext password encrypted before transmission.
   * @returns Authenticated Ecovacs portal credentials.
   */
  async loginV2WithRiskVerification(
    account: string,
    password: string,
  ): Promise<Credentials> {
    const response = this.expectObject(
      await this.loginV2(account, password),
      "Invalid Ecovacs API-v2 login response",
    );

    if (response.loginResult === "HIGH_RISK") {
      const riskTicket = response.riskTicket;
      if (typeof riskTicket !== "string" || !riskTicket.trim()) {
        throw new Error("Ecovacs API-v2 risk ticket is missing");
      }

      const verifyId = await this.requestRiskVerificationCode(account);
      throw new RiskChallengeRequiredError(riskTicket.trim(), verifyId);
    }

    if (
      response.loginResult !== undefined &&
      response.loginResult !== "SUCCESS"
    ) {
      throw new Error("Unexpected Ecovacs API-v2 login result");
    }

    return this.completeLogin(response);
  }

  /**
   * Requests an email verification code for the account.
   *
   * @param account - Ecovacs account identifier.
   */
  async requestVerificationCode(account: string): Promise<void> {
    await this.callPrivate("user/sendEmailVerifyCode", {
      encryptEmail: await this.encryptValue(account),
      verifyType: "EMAIL_VERIFY_DEVICE",
      supportChar: "N",
      isForce: "N",
    });
  }

  /**
   * Requests an email code for the API-v2 high-risk login flow.
   *
   * @param account - Ecovacs account identifier.
   * @returns Verification ID required to complete the risk challenge.
   */
  async requestRiskVerificationCode(account: string): Promise<string> {
    const response = await this.callPrivate(
      "user/sendEmailVerifyCode",
      {
        encryptEmail: await this.encryptValue(account, "3.17.2"),
        verifyType: "EMAIL_LOGIN_RISK_CHECK",
        supportChar: "N",
        isForce: "N",
      },
      "v1",
      "3.17.2",
    );
    const data = this.expectObject(
      response,
      "Invalid Ecovacs risk-verification response",
    );
    const verifyId = data.verifyId;
    if (typeof verifyId !== "string" || !verifyId.trim()) {
      throw new Error("Ecovacs risk-verification response has no verifyId");
    }
    return verifyId;
  }

  /**
   * Completes an API-v2 high-risk login with an email verification code.
   *
   * @param account - Ecovacs account identifier.
   * @param verificationCode - Code received by email.
   * @param riskTicket - Ticket returned by login2.
   * @param verifyId - ID returned by the verification email request.
   * @returns Authenticated Ecovacs portal credentials.
   */
  async verifyRiskLogin(
    account: string,
    verificationCode: string,
    riskTicket: string,
    verifyId: string,
  ): Promise<Credentials> {
    if (!verificationCode.trim() || !riskTicket.trim() || !verifyId.trim()) {
      throw new Error("Incomplete Ecovacs risk-verification credentials");
    }

    const response = await this.callPrivate(
      "user/loginByRiskVerify",
      {
        riskTicket: riskTicket.trim(),
        encryptEmail: await this.encryptValue(account, "3.17.2"),
        verifyId: verifyId.trim(),
        verifyCode: verificationCode.trim(),
      },
      "v2",
    );

    return this.completeLogin(response);
  }

  /**
   * Verifies a device using the received verification code.
   *
   * @param account - Ecovacs account identifier.
   * @param verificationCode - Code received during device verification.
   */
  async verifyDevice(
    account: string,
    verificationCode: string,
  ): Promise<Credentials> {
    const data = await this.callPrivate("user/verifyDevice", {
      encryptAccount: await this.encryptValue(account),
      backUpEmail: "",
      verifyCode: verificationCode.trim(),
      model: "Pixel 7",
      system: "Android 14",
    });
    return this.completeLogin(data);
  }

  private async completeLogin(value: unknown): Promise<Credentials> {
    const data = this.expectObject(value, "Invalid Ecovacs login response");
    const uid =
      typeof data.uid === "string" || typeof data.uid === "number"
        ? String(data.uid)
        : "";
    const accessToken =
      typeof data.accessToken === "string" ||
      typeof data.accessToken === "number"
        ? String(data.accessToken)
        : "";
    if (!uid || !accessToken) {
      throw new Error("Ecovacs login response contains no credentials");
    }
    return this.loginByItToken(uid, await this.getAuthCode(uid, accessToken));
  }

  private async callPrivate(
    endpoint: string,
    params: Record<string, string | number>,
    apiVersion: "v1" | "v2" = "v1",
    appVersion?: string,
  ): Promise<unknown> {
    const country = this.options.country.toLowerCase();
    const meta = {
      ...ModernEcovacsAuthenticator.meta,
      appVersion:
        appVersion ??
        (apiVersion === "v2"
          ? "3.17.2"
          : ModernEcovacsAuthenticator.meta.appVersion),
      country,
      deviceId: this.options.deviceId,
    };
    const path = `/${apiVersion}/private/${country}/${meta.lang}/${meta.deviceId}/${meta.appCode}/${meta.appVersion}/${meta.channel}/${meta.deviceType}/${endpoint}`;
    const now = Date.now();
    const query = this.sign(
      {
        ...params,
        requestId: this.md5(String(now / 1000)),
        authTimespan: now,
        authTimeZone: "GMT-8",
      },
      meta,
      ModernEcovacsAuthenticator.clientKey,
      ModernEcovacsAuthenticator.clientSecret,
    );
    const url = new URL(path, `https://gl-${country}-api.ecovacs.com`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, String(value));
    }
    return this.getAuthResponse(url);
  }

  private async getAuthCode(uid: string, accessToken: string): Promise<string> {
    const params = this.sign(
      {
        uid,
        accessToken,
        bizType: "ECOVACS_IOT",
        deviceId: this.options.deviceId,
        authTimespan: Date.now(),
      },
      { openId: "global" },
      ModernEcovacsAuthenticator.authClientKey,
      ModernEcovacsAuthenticator.authClientSecret,
    );
    const country = this.options.country.toLowerCase();
    const url = new URL(
      "/v1/global/auth/getAuthCode",
      `https://gl-${country}-openapi.ecovacs.com`,
    );
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }
    const data = this.expectObject(
      await this.getAuthResponse(url),
      "Invalid Ecovacs auth-code response",
    );
    const code =
      typeof data.authCode === "string" || typeof data.authCode === "number"
        ? String(data.authCode)
        : "";
    if (!code) {
      throw new Error("Ecovacs auth-code response is empty");
    }
    return code;
  }

  private async loginByItToken(
    userId: string,
    authCode: string,
  ): Promise<Credentials> {
    const url = new URL(
      "/api/users/user.do",
      `https://portal-${this.options.continent.toLowerCase()}.ecouser.net`,
    );
    const body = {
      edition: "ECOGLOBLE",
      userId,
      token: authCode,
      realm: "ecouser.net",
      resource: this.options.deviceId,
      org: "ECOWW",
      last: "",
      country: this.options.country.toUpperCase(),
      todo: "loginByItToken",
    };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await this.fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        throw new Error(`Ecovacs portal returned HTTP ${response.status}`);
      }
      const data = this.expectObject(
        await response.json(),
        "Invalid Ecovacs portal response",
      );
      if (data.result === "ok") {
        const token =
          typeof data.token === "string" || typeof data.token === "number"
            ? String(data.token)
            : "";
        const returnedUserId =
          typeof data.userId === "string" || typeof data.userId === "number"
            ? String(data.userId)
            : userId;
        if (!token) {
          throw new Error("Ecovacs portal response contains no token");
        }
        return { userId: returnedUserId, token };
      }
      if (!(data.result === "fail" && data.error === "set token error.")) {
        throw new Error(
          `Ecovacs portal login failed: ${apiValueToString(data.error, "unknown error")}`,
        );
      }
    }
    throw new Error("Ecovacs portal token login failed after three attempts");
  }

  private async getAuthResponse(url: URL): Promise<unknown> {
    const response = await this.fetcher(url, { method: "GET" });
    if (!response.ok) {
      throw new Error(
        `Ecovacs authentication returned HTTP ${response.status}`,
      );
    }
    const result = this.expectObject(
      await response.json(),
      "Invalid Ecovacs authentication response",
    );
    const code = apiValueToString(result.code);
    if (code === "0000") {
      return result.data;
    }
    throw new EcovacsAuthApiError(
      code,
      apiValueToString(result.msg, `Ecovacs authentication failed (${code})`),
    );
  }

  private async encryptValue(
    value: string,
    appVersion: string = ModernEcovacsAuthenticator.meta.appVersion,
  ): Promise<string> {
    return publicEncrypt(
      {
        key: await this.getPublicKey(appVersion),
        padding: cryptoConstants.RSA_PKCS1_PADDING,
      },
      Buffer.from(value, "utf8"),
    ).toString("base64");
  }

  private async getPublicKey(
    appVersion: string = ModernEcovacsAuthenticator.meta.appVersion,
  ): Promise<ReturnType<typeof createPublicKey>> {
    const cached = this.publicKeys.get(appVersion);
    if (cached) {
      return cached;
    }
    const value = await this.callPrivate(
      "common/getConfig",
      { keys: "PUBLIC.KEY.CONFIG" },
      "v1",
      appVersion,
    );
    if (!Array.isArray(value)) {
      throw new Error("Invalid Ecovacs public-key response");
    }
    const entry = value.find(
      (item) => this.isObject(item) && item.key === "PUBLIC.KEY.CONFIG",
    );
    if (!entry || !this.isObject(entry) || typeof entry.value !== "string") {
      throw new Error("Ecovacs public key is missing");
    }
    const config = this.expectObject(
      JSON.parse(entry.value),
      "Invalid Ecovacs public-key configuration",
    );
    if (typeof config.publicKey !== "string") {
      throw new Error("Invalid Ecovacs public key");
    }
    const key = createPublicKey({
      key: Buffer.from(config.publicKey, "base64"),
      format: "der",
      type: "spki",
    });
    this.publicKeys.set(appVersion, key);
    return key;
  }

  private sign(
    params: Record<string, string | number>,
    additional: Record<string, string | number>,
    key: string,
    secret: string,
  ): Record<string, string | number> {
    const signData = { ...additional, ...params };
    const text =
      key +
      Object.keys(signData)
        .sort()
        .map((name) => `${name}=${signData[name]}`)
        .join("") +
      secret;
    return { ...params, authSign: this.md5(text), authAppkey: key };
  }

  private md5(value: string): string {
    return createHash("md5").update(value).digest("hex");
  }

  private expectObject(value: unknown, message: string): JsonObject {
    if (!this.isObject(value)) {
      throw new Error(message);
    }
    return value;
  }

  private isObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
}

/**
 * Connects to a robot and translates protocol events and commands.
 */
export class VacBotTransport implements RobotTransport {
  private readonly warn: (message: string) => void;
  private readonly mapDiagnosticsEnabled: boolean;
  private lastWorkState?: {
    status: string;
    stationStatus?: string;
    receivedAt: number;
  };
  private readonly listeners = new Set<
    (update: RobotMapSourceUpdate) => void
  >();
  private maps: unknown = [];
  private readonly v2RoomGeometry =
    new Map<string, Map<string, Point[]>>();
  private readonly v2OutlineGeometry = new Map<string, {
    outlines: Array<Array<Point & { connected?: boolean }>>;
    blockLines: Point[][];
  }>();
  private currentMapId: string | null = null;
  private currentMapName: string | null = null;
  private currentMapIndex: number | null = null;
  private multiMapEnabled: boolean | null = null;
  private robotPosition: Point | null = null;
  private dockPosition: Point | null = null;
  private currentRoomId: string | null = null;
  private currentRoomName: string | null = null;
  private readonly handlers: Array<{
    event: string;
    listener: (value?: unknown) => void;
  }> = [];
  private mapDataComplete = false;
  private readonly mapRetryTimers = new Set<ioBroker.Timeout>();
  private positionPollingTimer: ioBroker.Interval | undefined;
  private runtimePollingTimer: ioBroker.Interval | undefined;
  private positionPollingStopTimer: ioBroker.Timeout | undefined;
  private settingsRefreshTimer: ioBroker.Timeout | undefined;
  private readonly settingListeners = new Set<
    (setting: RobotSettingName, value: number) => void
  >();
  private waterLevel = 1;
  private readonly detectedCapabilities = new Set<RobotSettingName>();
  private readonly statusListeners = new Set<
    (status: string, source: "clean" | "charge" | "station" | "workStation") => void
  >();
  private readonly telemetryListeners = new Set<
    (path: string, value: RobotTelemetryValue) => void
  >();
  private errorTelemetryInitialized = false;
  private lastErrorDescription = "";
  private descriptionCode: number | undefined;
  private lastRuntimeErrorRequest?: number;
  private statsMode?: { value: string; at: number };

  /**
   * Creates a robot transport with logging and timer services.
   *
   * @param vacbot - Underlying Ecovacs robot implementation.
   * @param warn - Callback used to report warnings.
   * @param timers - Timer service supplied by the adapter.
   * @param mapDiagnosticsEnabled - Enables extended map diagnostics.
   */
  constructor(
    private readonly vacbot: VacBotLike,
    warn: ((message: string) => void) | undefined,
    private readonly timers: TimerService,
    mapDiagnosticsEnabled = false,
  ) {
    // The adapter runs in daemon mode with compact mode disabled.
    // Prefer instance configuration; retain the read-only environment
    // fallback for backward compatibility with version 0.10.124.
    this.mapDiagnosticsEnabled =
      mapDiagnosticsEnabled === true ||
      process.env.ECOVACS_MAP_DIAGNOSTICS === "1";
    this.warn = warn ?? (() => {});
    this.vacbot.timerService = this.timers;
    this.guardProtocolDisconnect();
    this.ignoreMalformedXmlMessages();
    if (this.mapDiagnosticsEnabled) {
      for (const event of [
        "Maps",
        "MapSpotAreas",
        "MapSpotAreaInfo",
        "MapVirtualBoundaries",
        "MapVirtualBoundaryInfo",
        "MapDataReady",
        "MapInfo_V2",
        "MapSet_V2",
      ]) {
        this.listen(event, (value) => this.logMapDiagnostic(event, value));
      }
    }
    if (["z4lvk7","822x8d"].includes(this.vacbot.deviceClass ?? "")) {
      this.listen("T30Zones", value => {
        const data=this.geometryRecord(value);
        const id=this.geometryId(data?.mapID);
        const rows=data?.zones;
        if(!id || !Array.isArray(rows) || rows.length>64) return;
        const zones:Point[][]=[];
        for(const row of rows) {
          if(!Array.isArray(row)||row.length!==4) return;
          const polygon:Point[]=[];
          for(const item of row) {
            const pt=this.point(item);
            if(!pt) return;
            polygon.push(pt);
          }
          zones.push(polygon);
        }
        if(JSON.stringify(this.t30Zones.get(id))===JSON.stringify(zones)) return;
        this.t30Zones.set(id,zones);
        if(Array.isArray(this.maps) && this.maps.some(m=>this.geometryId(this.geometryRecord(m)?.mapID)===id)) this.emitMap();
      });
    }
    this.listen("MapSetV2Diagnostic", (value) => {
      if (
        typeof value === "string" &&
        /^[a-zA-Z0-9_= -]+$/.test(value)
      ) {
        this.logMapDiagnostic("MapSetV2Diagnostic " + value, undefined);
      }
    });
    this.listen("MapGeometryV2", (value) => {
      if (this.storeV2RoomGeometry(value)) {
        this.emitMap();
      }
    });
    this.listen("MapGeometryV2Diagnostic", (value) => {
      if (
        typeof value === "string" &&
        /^[a-zA-Z0-9_= -]+$/.test(value)
      ) {
        this.logMapDiagnostic(
          "MapGeometryV2Diagnostic " + value,
          undefined,
        );
      }
    });
    this.listen("MapDataPartial", (value) => {
      this.logMapDiagnostic("MapDataPartial", value);

      if (Array.isArray(value) && value.length > 0) {
        this.maps = value;
        this.mapDataComplete = false;
        this.emitMap();
      }
    });
    this.listen("MapDataObject", (value) => {
      this.logMapDiagnostic("MapDataObject", value);
      this.maps = value ?? [];
      this.pruneV2Geometry();
      this.mapDataComplete =
        Array.isArray(this.maps) && this.maps.length > 0;
      if (this.mapDataComplete) {
        this.clearMapRetries();
      }
      this.emitMap();
    });
    this.listen("CurrentMapMID", (value) => {
      const nextMapId =
        value == null ? null : apiValueToString(value) || null;

      if (
        this.currentMapId !== null &&
        this.currentMapId !== nextMapId
      ) {
        this.robotPosition = null;
        this.dockPosition = null;
        this.currentRoomId = null;
        this.currentRoomName = null;
      }

      this.currentMapId = nextMapId;
      this.emitMap();
    });
    this.listen("CurrentMapName", (value) => {
      this.currentMapName =
        value == null ? null : apiValueToString(value) || null;
      this.emitMap();
    });
    this.listen("CurrentMapIndex", (value) => {
      const index = Number(value);
      this.currentMapIndex = Number.isFinite(index) ? index : null;
      this.emitMap();
    });
    this.listen("MultiMapState", (value) => {
      this.multiMapEnabled = value === true || value === 1 || value === "1";
      this.emitMap();
    });
    this.listen("Position", (value) => {
      this.robotPosition = this.point(value);
      this.emitMap();
    });
    this.listen("ChargingPosition", (value) => {
      this.dockPosition = this.point(value);
      this.emitMap();
    });
    this.listen("DeebotPositionCurrentSpotAreaID", (value) => {
      this.currentRoomId = this.cleanRoomValue(value);
      this.emitMap();
    });
    this.listen("DeebotPositionCurrentSpotAreaName", (value) => {
      this.currentRoomName = this.cleanRoomValue(value);
      this.emitMap();
    });
    this.listen("ready", () => this.requestMap());
    this.listen("CleanSpeed", (value) => this.emitSetting("cleanSpeed", value));
    this.listen("WaterLevel", (value) => {
      if (
        (typeof value !== "number" && typeof value !== "string") ||
        String(value).trim() === ""
      ) {
        return;
      }

      const level = Number(value);

      if (!Number.isSafeInteger(level) || level < 1 || level > 4) {
        return;
      }

      this.waterLevel = level;
      this.emitSetting("waterLevel", level);
    });
    this.listen("CustomWaterAmount", (value) => {
      if (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= 0 &&
        value <= 50
      ) {
        this.emitSetting("customWaterAmount", value);
      }
    });
    this.listen("CleanCount", (value) => this.emitSetting("cleanCount", value));
    this.listen("SweepMode", (value) => this.emitSetting("moppingMode", value));
    this.listen("WorkMode", (value) => this.emitSetting("cleaningMode", value));
    this.listen("MoppingSystemInfo", (value) => this.handleMoppingInfo(value));
    this.listen("CurrentSpotAreas", (value) =>
      this.emitTelemetry(
        "cleaning.currentSpotAreas",
        this.telemetryValue(value),
      ),
    );
    this.listen("CurrentCustomAreaValues", (value) =>
      this.emitTelemetry(
        "cleaning.currentCustomAreaValues",
        this.telemetryValue(value),
      ),
    );
    this.listen("LastUsedAreaValues", (value) =>
      this.emitTelemetry(
        "cleaning.currentCustomAreaValues",
        this.telemetryValue(value),
      ),
    );
    this.listen("WorkState", (value) => {
      this.handleWorkState(value);
    });
    this.listen("CleanReport", (value) => {
      // A detailed cleaning mode can still be useful when WorkState wins.
      if (this.supportsWorkState() && typeof value === "string") {
        const mode = value.trim();
        if (["spot_area", "custom_area", "auto", "spot", "freeClean", "qcClean", "entrust"].includes(mode) &&
            (!this.hasFreshWorkState() || this.lastWorkState?.status === "cleaning")) {
          this.statsMode = { value: mode, at: Date.now() };
        }
      }
      if (this.hasFreshWorkState()) {
        this.logMapDiagnostic(
          "WorkState legacyCleanSuppressed",
          undefined,
        );
        return;
      }
      const status = this.statusText(value);
      const areas = apiValueToString(this.vacbot.currentSpotAreas).trim();
      const customAreaValues = apiValueToString(
        this.vacbot.currentCustomAreaValues,
      ).trim();
      this.emitTelemetry("cleanStatus", status);
      if (customAreaValues && /custom[_-]?area/i.test(status)) {
        this.emitTelemetry(
          "cleaning.currentCustomAreaValues",
          customAreaValues,
        );
        this.emitStatus(`${status}|${customAreaValues}`, "clean");
      } else {
        this.emitStatus(
          areas && /spot[_-]?area/i.test(status)
            ? `${status}|${areas}`
            : status,
          "clean",
        );
      }
    });
    this.listen("ChargeState", (value) => {
      if (
        this.hasFreshWorkState() &&
        this.lastWorkState?.status !== "idle"
      ) {
        this.logMapDiagnostic(
          "WorkState legacyChargeSuppressed",
          undefined,
        );
        return;
      }
      this.emitTelemetry("chargeStatus", this.statusText(value));
      this.emitStatus(value, "charge");
    });
    this.listen("BatteryInfo", (value) =>
      this.emitTelemetry("battery", Math.round(Number(value))),
    );
    this.listen("BatteryIsLow", (value) =>
      this.emitTelemetry("extended.batteryLow", Boolean(value)),
    );
    for (const [event, name] of [
      ["main_brush", "mainBrush"],
      ["side_brush", "sideBrush"],
      ["filter", "filter"],
      ["unit_care", "unitCare"],
      ["round_mop", "roundMop"],
      ["air_freshener", "airFreshener"],
    ] as const) {
      this.listen(`LifeSpan_${event}`, (value) =>
        this.emitLifeSpanComponent(name, value),
      );
    }
    this.listen("LifeSpan", (value) => {
      if (value && typeof value === "object") {
        const lifespan = value as Record<string, unknown>;
        const names: Record<string, string> = {
          main_brush: "mainBrush",
          side_brush: "sideBrush",
          filter: "filter",
          unit_care: "unitCare",
          round_mop: "roundMop",
          air_freshener: "airFreshener",
        };
        for (const [key, name] of Object.entries(names)) {
          if (lifespan[key] != null) {
            this.emitLifeSpanComponent(name, lifespan[key]);
          }
        }
      }
    });
    this.listen("CurrentStats", (value) => {
      const stats = this.geometryRecord(value);
      const mode = this.statsMode;
      if (stats && this.supportsWorkState()) {
        const missing = stats.cleanType == null ||
          (typeof stats.cleanType === "string" && !stats.cleanType.trim());
        const age = mode ? Date.now() - mode.at : Infinity;
        const fallback = missing && mode && age >= 0 && age < 75_000 &&
          this.hasFreshWorkState() && this.lastWorkState?.status === "cleaning";
        this.logMapDiagnostic(
          "StatsDiagnostic seconds=" +
          (typeof stats.cleanedSeconds === "number" ? stats.cleanedSeconds : "unknown") +
          " mode=" + (fallback ? "report" : missing ? "missing" : "native"),
          undefined,
        );
        if (fallback && mode) {
          this.emitTelemetryFields("statistics.current", { ...stats, cleanType: mode.value });
          return;
        }
      }
      this.emitTelemetryFields("statistics.current", value);
    });
    this.listen("LastCleanLogs", (value) =>
      this.emitTelemetryFields("statistics.lastCleaning", value),
    );
    this.listen("CleanLog", (value) =>
      this.emitTelemetry("statistics.cleaningLog", this.telemetryValue(value)),
    );
    this.listen("WaterBoxInfo", (value) =>
      this.emitTelemetry("supplies.waterTankInstalled", Boolean(value)),
    );
    this.listen("WaterBoxMoppingType", (value) =>
      this.emitTelemetry("supplies.moppingType", this.telemetryValue(value)),
    );
    this.listen("WaterBoxScrubbingType", (value) =>
      this.emitTelemetry("supplies.scrubbingType", this.telemetryValue(value)),
    );
    this.listen("DustCaseInfo", (value) =>
      this.emitTelemetry("supplies.dustBinInstalled", Boolean(value)),
    );
    this.listen("AutoEmpty", (value) =>
      this.emitTelemetry("station.autoEmptyEnabled", Number(value) === 1),
    );
    this.listen("AutoEmptyStatus", (value) => {
      if (!value || typeof value !== "object") {
        return;
      }
      const status = value as Record<string, unknown>;
      const stationStatus = Number(status.stationStatus);
      if (stationStatus === 2 || stationStatus === 5) {
        this.emitTelemetry("consumables.dustBagFull", stationStatus === 5);
      }
      const { dustBagFull: _dustBagFull, ...station } = status;
      const workStation = this.lastWorkState?.stationStatus;

      if (
        this.hasFreshWorkState() &&
        workStation &&
        workStation !== "unknown"
      ) {
        delete station.stationActive;
      }

      this.emitTelemetryFields("station.autoEmpty", station);
    });
    this.listen("ChildLock", (value) =>
      this.emitTelemetry("settings.childLock", Boolean(value)),
    );
    this.listen("DoNotDisturbEnabled", (value) =>
      this.emitTelemetry("settings.doNotDisturbEnabled", Boolean(value)),
    );
    this.listen("DoNotDisturbBlockTime", (value) =>
      this.emitTelemetry(
        "settings.doNotDisturbTime",
        this.telemetryValue(value),
      ),
    );
    this.listen("CarpetPressure", (value) =>
      this.emitTelemetry("sensors.carpetBoost", Boolean(value)),
    );
    this.listen("CarpetInfo", (value) =>
      this.emitTelemetry("sensors.carpetStrategy", this.telemetryValue(value)),
    );
    this.listen("TrueDetect", (value) =>
      this.emitTelemetry("sensors.obstacleDetection", Boolean(value)),
    );
    this.listen("Ota", (value) => this.handleFirmwareTelemetry(value));
    this.listen("NetworkInfo", (value) =>
      this.emitTelemetryFields("device.network", value),
    );
    this.listen("Sysinfo", (value) =>
      this.emitTelemetryFields("device.system", value),
    );
    this.listen("Schedule", (value) =>
      this.emitTelemetry(
        "extended.currentSchedule",
        this.telemetryValue(value),
      ),
    );
    this.listen("WashInterval", (value) =>
      this.emitTelemetry("extended.washInterval", Number(value)),
    );
    this.listen("DryingDuration", (value) =>
      this.emitTelemetry("extended.airDryingDuration", Number(value)),
    );
    this.listen("AirDryingState", (value) => {
      if (!this.hasFreshStationWorkState()) {
        this.emitTelemetry("extended.airDryingState", apiValueToString(value));
      }
    });
    this.listen("AICleanItemState", (value) => this.handleAiTelemetry(value));
    this.listen("Error", (value) => {
      this.lastErrorDescription = apiValueToString(value).trim();
      this.descriptionCode = undefined;
      this.emitTelemetry("extended.errorMessage", this.lastErrorDescription);
    });
    this.listen("ErrorCode", (value) => this.handleErrorTelemetry(value));
    this.listen("StationInfo", (value) =>
      this.handleStationInfoTelemetry(value),
    );
    this.listen("StationState", (value) => {
      this.handleStationTelemetry(value);
      if (!this.hasFreshStationWorkState()) {
        this.emitStatus(value, "station");
      }
    });
  }

  /**
   * Establishes the robot connection and waits for protocol readiness.
   */
  async connect(): Promise<void> {
    const protocol = this.vacbot.ecovacs;
    if (!protocol?.on || !protocol.removeListener || !this.vacbot.connect) {
      throw new Error("Ecovacs connection events are unavailable");
    }

    const on = protocol.on.bind(protocol);
    const removeListener = protocol.removeListener.bind(protocol);
    const startConnection = this.vacbot.connect.bind(this.vacbot);

    try {
      await new Promise<void>((resolve, reject) => {
        let finished = false;
        const timers = this.timers;

        const finish = (error?: Error): void => {
          if (finished) {
            return;
          }
          finished = true;
          cleanup();
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        };

        const onReady = (): void => finish();
        const onClosed = (): void =>
          finish(new Error("Ecovacs connection closed before ready"));

        const timeout = this.timers.setTimeout(
          () =>
            finish(new Error("Ecovacs connection timeout after 30 seconds")),
          30000,
        );

        function cleanup(): void {
          timers.clearTimeout(timeout);
          removeListener("ready", onReady);
          removeListener("closed", onClosed);
        }

        if (timeout === undefined) {
          reject(new Error("Ecovacs connection aborted: adapter is stopping"));
          return;
        }

        on("ready", onReady);
        on("closed", onClosed);

        try {
          Promise.resolve(startConnection()).catch((error) =>
            finish(error instanceof Error ? error : new Error(String(error))),
          );
        } catch (error) {
          finish(error instanceof Error ? error : new Error(String(error)));
        }
      });
    } catch (error) {
      let cleanupTimer: ioBroker.Timeout | undefined;
      let cleanupTimedOut = false;

      try {
        await Promise.race([
          this.disconnect(),
          new Promise<void>((resolve) => {
            cleanupTimer = this.timers.setTimeout(() => {
              cleanupTimedOut = true;
              resolve();
            }, 5000);
            if (cleanupTimer === undefined) {
              cleanupTimedOut = true;
              resolve();
            }
          }),
        ]);

        if (cleanupTimedOut) {
          this.warn("Ecovacs connection cleanup timed out after 5 seconds");

          const protocol = this.vacbot.getProtocol?.();
          if (protocol === "MQTT" || this.vacbot.is950type?.()) {
            try {
              this.vacbot.ecovacs?.client?.end(true);
            } catch (closeError) {
              this.warn(
                `Ecovacs MQTT forced close failed: ${String(closeError)}`,
              );
            }
          }
        }
      } catch (disconnectError) {
        this.warn(
          `Ecovacs connection cleanup failed: ${String(disconnectError)}`,
        );
      } finally {
        if (cleanupTimer) {
          this.timers.clearTimeout(cleanupTimer);
        }
      }

      throw error;
    }
  }

  private guardProtocolDisconnect(): void {
    const protocol = this.vacbot.ecovacs;
    const original = protocol?.disconnect;
    if (!protocol || !original) {
      return;
    }
    // Upstream emitLastError calls protocol.disconnect() without awaiting it.
    // MQTT unsubscribe failure rejects with false and otherwise escapes even
    // though our normal adapter shutdown awaits vacbot.disconnectAsync().
    protocol.disconnect = async () => {
      try {
        return await original.call(protocol);
      } catch (error) {
        const detail =
          error === false
            ? "MQTT unsubscribe failed (upstream rejection: false)"
            : error instanceof Error
              ? error.message
              : String(error);
        this.warn(`Ecovacs disconnect failed: ${detail}`);
        try {
          // The vendor may already have initiated socket shutdown.
          // Keep the fallback for errors that leave the socket open.
          if (protocol.client && !protocol.client.disconnecting) {
            protocol.client.end(true);
          }
        } catch (closeError) {
          this.warn(
            `Ecovacs MQTT close failed: ${closeError instanceof Error ? closeError.message : String(closeError)}`,
          );
        }
      }
    };
  }

  private ignoreMalformedXmlMessages(): void {
    if (this.vacbot.is950type?.()) {
      return;
    }
    const protocol = this.vacbot.ecovacs;
    const original = protocol?.handleMessage;
    if (!protocol || !original) {
      return;
    }
    protocol.handleMessage = (topic, payload, type) => {
      if (typeof payload === "string" && !payload.trim()) {
        return;
      }
      try {
        original.call(protocol, topic, payload, type);
      } catch (error) {
        // The upstream XML handler parses outside its own try/catch. An empty
        // MQTT message must not terminate the entire ioBroker process.
        if (
          error instanceof Error &&
          /missing root element/i.test(error.message)
        ) {
          return;
        }
        throw error;
      }
    };
  }

  /**
   * Disconnects the transport and releases its resources.
   */
  async disconnect(): Promise<void> {
    for (const { event, listener } of this.handlers) {
      this.vacbot.removeListener?.(event, listener);
    }
    this.handlers.length = 0;
    this.lastWorkState = undefined;
    this.statsMode = undefined;
    this.lastRuntimeErrorRequest = undefined;
    this.v2RoomGeometry?.clear();
    this.v2OutlineGeometry?.clear();
    this.clearMapRetries();
    this.stopPositionPolling();
    if (this.settingsRefreshTimer) {
      this.timers.clearTimeout(this.settingsRefreshTimer);
    }
    this.settingsRefreshTimer = undefined;
    const disconnect = this.vacbot.disconnectAsync
      ? () => this.vacbot.disconnectAsync!()
      : () => this.vacbot.disconnect?.();

    if (this.vacbot.getProtocol?.() !== "MQTT") {
      await disconnect();
      return;
    }

    let timeout: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;

    try {
      await Promise.race([
        Promise.resolve().then(disconnect),
        new Promise<void>((resolve) => {
          // Native timer: ioBroker does not allow new adapter timers during unload.
          timeout = setTimeout(() => {
            timedOut = true;
            resolve();
          }, 1000);
        }),
      ]);

      if (timedOut) {
        this.warn("MQTT disconnect timed out; forcing socket close");
        try {
          this.vacbot.ecovacs?.client?.end(true);
        } catch (error) {
          this.warn(
            `MQTT forced close failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    } finally {
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
    }
  }

  /**
   * Subscribes to robot map updates.
   *
   * @param listener - Callback receiving updates.
   */
  onMapUpdate(listener: (update: RobotMapSourceUpdate) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Subscribes to robot setting updates.
   *
   * @param listener - Callback receiving updates.
   */
  onSettingUpdate(
    listener: (setting: RobotSettingName, value: number) => void,
  ): () => void {
    this.settingListeners.add(listener);
    return () => this.settingListeners.delete(listener);
  }

  /**
   * Subscribes to robot status updates.
   *
   * @param listener - Callback receiving updates.
   */
  onStatusUpdate(
    listener: (status: string, source: "clean" | "charge" | "station" | "workStation") => void,
  ): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /**
   * Subscribes to robot telemetry updates.
   *
   * @param listener - Callback receiving updates.
   */
  onTelemetryUpdate(
    listener: (path: string, value: RobotTelemetryValue) => void,
  ): () => void {
    this.telemetryListeners.add(listener);
    return () => this.telemetryListeners.delete(listener);
  }

  /**
   * Requests current robot telemetry.
   */
  requestTelemetry(): void {
    if (!this.errorTelemetryInitialized && !this.supportsWorkState()) {
      this.errorTelemetryInitialized = true;
      this.handleErrorTelemetry(0);
    }
    for (const command of [
      "GetBatteryState",
      "GetChargeState",
      this.vacbot.is950type?.() ? "GetCleanState_V2" : "GetCleanState",
      this.vacbot.is950type?.() ? "GetSchedule_V2" : "GetSchedule",
    ]) {
      this.vacbot.run(command);
    }
    this.requestWorkState();
    this.vacbot.run("GetCleanLogs");
    if (
      this.vacbot.hasMainBrush?.() ||
      this.vacbot.hasSideBrush?.() ||
      this.vacbot.hasFilter?.() ||
      this.vacbot.hasUnitCareInfo?.() ||
      this.vacbot.hasRoundMopInfo?.()
    ) {
      this.vacbot.run("GetLifeSpan");
    }
    // The upstream combined LifeSpan event omits round_mop even when the
    // device returns it. An individual request emits LifeSpan_round_mop.
    if (
      this.vacbot.is950type?.() &&
      (this.vacbot.hasRoundMopInfo?.() || this.vacbot.hasMoppingSystem?.())
    ) {
      this.safeRun("GetLifeSpan", "round_mop");
    }
    if (this.vacbot.hasMoppingSystem?.()) {
      this.vacbot.run("GetWaterBoxInfo");
    }
    if (this.vacbot.hasAutoEmptyStation?.()) {
      this.vacbot.run("GetAutoEmpty");
    }
    if (this.vacbot.is950type?.()) {
      for (const command of [
        "GetTotalStats",
        "GetStationInfo",
        "GetStationState",
        "GetAirDrying",
        "GetDryingDuration",
        "GetWashInterval",
        "GetAICleanItemState",
        "GetError",
        "GetChildLock",
        "GetCarpetPressure",
        "GetCarpetInfo",
        "GetTrueDetect",
        "GetOta",
      ]) {
        if (command === "GetError" && this.supportsWorkState()) {
          this.lastRuntimeErrorRequest = Date.now();
        }
        this.vacbot.run(command);
      }
    }
  }

  private emitTelemetry(path: string, value: RobotTelemetryValue): void {
    if (typeof value === "number" && !Number.isFinite(value)) {
      return;
    }
    for (const listener of this.telemetryListeners) {
      listener(path, value);
    }
  }

  private emitLifeSpanComponent(name: string, value: unknown): void {
    const amount = Number(value);
    if (!Number.isFinite(amount)) {
      return;
    }
    this.emitTelemetry(`consumables.${name}`, amount);
  }

  private telemetryValue(value: unknown): RobotTelemetryValue {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return value;
    }
    if (Array.isArray(value)) {
      return value;
    }
    if (value && typeof value === "object") {
      return value as Record<string, unknown>;
    }
    return "";
  }

  private emitTelemetryFields(prefix: string, value: unknown): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      this.emitTelemetry(`${prefix}.value`, this.telemetryValue(value));
      return;
    }
    this.emitTelemetry(`${prefix}.raw`, value as Record<string, unknown>);
    for (const [key, field] of Object.entries(
      value as Record<string, unknown>,
    )) {
      const safeKey = key.replace(/[^A-Za-z0-9_]/g, "_");
      if (!safeKey || !["string", "number", "boolean"].includes(typeof field)) {
        continue;
      }
      this.emitTelemetry(
        `${prefix}.${safeKey}`,
        field as string | number | boolean,
      );
    }
  }

  private handleFirmwareTelemetry(value: unknown): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      this.emitTelemetry("device.firmware.raw", this.telemetryValue(value));
      return;
    }
    const firmware = value as Record<string, unknown>;
    this.emitTelemetry("device.firmware.raw", firmware);
    for (const key of ["autoSwitch", "isForce", "supportAuto"] as const) {
      if (firmware[key] !== undefined) {
        this.emitTelemetry(
          `device.firmware.${key}`,
          firmware[key] === true ||
            firmware[key] === 1 ||
            firmware[key] === "1",
        );
      }
    }
    for (const key of ["progress", "result"] as const) {
      const number = Number(firmware[key]);
      if (Number.isFinite(number)) {
        this.emitTelemetry(`device.firmware.${key}`, number);
      }
    }
    for (const key of ["status", "ver"] as const) {
      if (firmware[key] !== undefined) {
        this.emitTelemetry(
          `device.firmware.${key}`,
          apiValueToString(firmware[key]),
        );
      }
    }
    const result = Number(firmware.result);
    if (Number.isFinite(result)) {
      this.emitTelemetry(
        "device.firmware.resultText",
        result === 0 ? "Kein Fehler" : `Firmware-Ergebniscode ${result}`,
      );
    }
  }

  private handleStationInfoTelemetry(value: unknown): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return;
    }
    const station = value as Record<string, unknown>;
    const fields: Record<string, unknown> = {
      infoState: station.state,
      name: station.name,
      model: station.model,
      serialNumber: station.sn,
      firmwareVersion: station.wkVer,
    };
    for (const [name, field] of Object.entries(fields)) {
      if (["string", "number", "boolean"].includes(typeof field)) {
        this.emitTelemetry(
          `extended.cleaningStation.${name}`,
          field as string | number | boolean,
        );
      }
    }
  }

  private handleStationTelemetry(value: unknown): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return;
    }
    const station = value as Record<string, unknown>;
    if (!this.hasFreshStationWorkState()) {
      this.emitTelemetry(
        "extended.cleaningStationActive",
        station.isActive === true,
      );
      this.emitTelemetry(
        "extended.selfCleaningActive",
        station.isSelfCleaning === true,
      );
      this.emitTelemetry(
        "extended.airDryingActive",
        station.isAirDrying === true,
      );
    }
    const active = Boolean(station.state);
    const type = Number(station.type);
    if (typeof station.state === "number") {
      this.emitTelemetry("extended.cleaningStation.state", station.state);
    }
    if (Number.isFinite(type)) {
      this.emitTelemetry("extended.cleaningStation.type", type);
    }
    if (this.hasFreshStationWorkState()) {
      return;
    }
    const operationCode = !active ? 0 : type === 2 ? 2 : type === 3 ? 3 : 1;
    this.emitTelemetry("extended.cleaningStation.operationCode", operationCode);
    this.emitTelemetry(
      "extended.cleaningStation.operation",
      operationCode === 0
        ? "Inaktiv"
        : operationCode === 2
          ? "Trocknung"
          : operationCode === 3
            ? "Selbstreinigung"
            : "Station arbeitet",
    );
  }

  private handleAiTelemetry(value: unknown): void {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return;
    }
    const ai = value as Record<string, unknown>;
    if (typeof ai.particleRemoval === "boolean") {
      this.emitTelemetry("extended.particleRemoval", ai.particleRemoval);
    }
    if (typeof ai.petPoopPrevention === "boolean") {
      this.emitTelemetry("extended.petPoopAvoidance", ai.petPoopPrevention);
    }
  }

  private handleErrorTelemetry(value: unknown): void {
    if (typeof value !== "number" &&
        !(typeof value === "string" && /^-?\d+$/.test(value.trim()))) {
      return;
    }
    const code = Number(value);
    if (!Number.isSafeInteger(code)) {
      return;
    }
    const waterMessages: Record<number, string> = {
      301: "Frischwassertank leer",
      302: "Abwassertank voll",
      303: "Frischwassertank fehlt",
      304: "Abwassertank fehlt",
      305: "Schmutzwassertank voll",
      317: "Störung beim Nachfüllen des Frischwassertanks",
      318: "Schmutzwassertank voll",
      319: "Reinigungsmittel wird knapp",
    };
    this.errorTelemetryInitialized = true;
    const normalizedCode = code === 100 ? 0 : code;
    // A description belongs to its paired code, never to the next distinct fault.
    if (!normalizedCode ||
        (this.descriptionCode !== undefined && this.descriptionCode !== normalizedCode)) {
      this.lastErrorDescription = "";
    }
    this.descriptionCode = normalizedCode;

    if (this.supportsWorkState() && this.mapDiagnosticsEnabled) {
      this.logMapDiagnostic(
        "ErrorDiagnostic code=" + code +
          " normalized=" + normalizedCode +
          " water=" + (waterMessages[normalizedCode] !== undefined),
        undefined,
      );
    }

    this.emitTelemetry("extended.errorCode", normalizedCode);
    this.emitTelemetry(
      "extended.errorMessage",
      normalizedCode === 0
        ? ""
        : this.lastErrorDescription ||
            waterMessages[normalizedCode] ||
            `Ecovacs-Fehler ${normalizedCode}`,
    );
    this.emitTelemetry(
      "extended.waterStatus",
      waterMessages[normalizedCode] ?? "ok",
    );
    if (this.vacbot.hasMoppingSystem?.()) {
      this.emitTelemetry("consumables.freshWaterEmpty", normalizedCode === 301);
      this.emitTelemetry(
        "consumables.wasteWaterFull",
        [302, 305, 318].includes(normalizedCode),
      );
    }
  }

  /**
   * Returns the robot image URL when available.
   */
  deviceImageUrl(): string {
    return String(this.vacbot.deviceImageURL ?? "").trim();
  }

  /**
   * Returns the capabilities supported by the robot.
   */
  capabilities(): RobotCapabilities {
    const mopping = this.vacbot.hasMoppingSystem?.() ?? false;
    return {
      cleanSpeed:
        (this.vacbot.hasVacuumPowerAdjustment?.() ?? true) ||
        this.detectedCapabilities.has("cleanSpeed"),
      waterLevel: mopping || this.detectedCapabilities.has("waterLevel"),
      customWaterAmount: this.detectedCapabilities.has("customWaterAmount"),
      cleanCount:
        (this.vacbot.is950type?.() ?? false) ||
        this.detectedCapabilities.has("cleanCount"),
      moppingMode:
        (mopping && (this.vacbot.is950type?.() ?? false)) ||
        this.detectedCapabilities.has("moppingMode"),
      cleaningMode: this.detectedCapabilities.has("cleaningMode"),
      customArea:
        (this.vacbot.hasCustomAreaCleaningMode?.() ?? false) ||
        (this.vacbot.is950type?.() ?? false),
    };
  }

  /**
   * Requests supported robot settings.
   */
  requestSettings(): void {
    // Some newer devices are missing or incorrectly classified in the library's
    // capability table. Probe every harmless getter and learn support from replies.
    this.safeRun("GetCleanSpeed");
    this.safeRun("GetWaterLevel");
    this.safeRun("GetCleanCount");
    this.safeRun("GetSweepMode");
    this.safeRun("GetWorkMode");
  }

  /**
   * Requests the robot map and schedules retries when needed.
   */
  requestMap(): void {
    this.runMapCommands();
    this.logMapDiagnostic("MapRequest", undefined);
    if (
      this.mapRetryTimers.size === 0 &&
      !this.mapDataComplete
    ) {
      for (const delay of [15_000, 45_000]) {
        const timer = this.timers.setTimeout(() => {
          if (timer !== undefined) {
            this.mapRetryTimers.delete(timer);
          }
          if (!this.mapDataComplete) {
            this.logMapDiagnostic("MapRetry", undefined);
            this.runMapCommands();
          }
        }, delay);
        if (timer !== undefined) {
          this.mapRetryTimers.add(timer);
        }
      }
    }
  }

  /**
   * Translates and sends a robot command.
   *
   * @param command - Robot command to execute.
   */
  execute(command: RobotCommand): void {
    switch (command.type) {
      case "cleanAll":
        this.vacbot.run("Clean");
        this.startPositionPolling();
        break;
      case "cleanRooms":
        if (command.roomIds.length === 0) {
          throw new Error("No rooms selected");
        }
        if (
          this.vacbot.hasSpotAreaCleaningMode &&
          !this.vacbot.hasSpotAreaCleaningMode()
        ) {
          throw new Error("Room cleaning is not supported by this robot");
        }
        if (this.vacbot.is950type?.()) {
          this.vacbot.run(
            "SpotArea_V2",
            command.roomIds.join(","),
            command.repetitions,
          );
        } else {
          this.vacbot.run(
            "SpotArea",
            "start",
            command.roomIds.join(","),
            command.repetitions,
          );
        }
        this.startPositionPolling();
        break;
      case "pause":
        this.vacbot.run("Pause");
        break;
      case "resume":
        this.vacbot.run("Resume");
        break;
      case "stop":
        this.vacbot.run("Stop");
        break;
      case "charge":
        this.vacbot.run("Charge");
        break;
      case "cleanCustomArea":
        if (this.vacbot.is950type?.()) {
          this.vacbot.run(
            "CustomArea_V2",
            command.coordinates,
            command.repetitions,
            0,
          );
        } else {
          this.vacbot.run(
            "CustomArea",
            "start",
            command.coordinates,
            command.repetitions,
          );
        }
        this.startPositionPolling();
        break;
      case "setSetting":
        this.setSetting(command.setting, command.value);
        break;
    }
  }

  private setSetting(setting: RobotSettingName, value: number): void {
    if (!this.capabilities()[setting]) {
      throw new Error(`${setting} is not supported by this robot`);
    }
    if (setting === "cleanSpeed") {
      this.vacbot.run("SetCleanSpeed", value);
    } else if (setting === "cleanCount") {
      this.vacbot.run("SetCleanCount", value);
    } else if (setting === "waterLevel") {
      this.waterLevel = value;
      this.vacbot.run("SetWaterLevel", value);
    } else if (setting === "customWaterAmount") {
      if (!Number.isSafeInteger(value) || value < 0 || value > 50) {
        throw new Error("customWaterAmount must be an integer from 0 to 50");
      }
      this.vacbot.run("SetCustomWaterAmount", value);
    } else if (setting === "moppingMode") {
      this.vacbot.run("SetSweepMode", value);
    } else {
      this.vacbot.run("SetWorkMode", value);
    }
    if (this.settingsRefreshTimer) {
      this.timers.clearTimeout(this.settingsRefreshTimer);
    }
    this.settingsRefreshTimer = this.timers.setTimeout(() => {
      this.settingsRefreshTimer = undefined;
      this.requestSettings();
    }, 750);
  }

  private safeRun(command: string, ...args: unknown[]): void {
    try {
      this.vacbot.run(command, ...args);
    } catch {
      /* Unsupported variants stay hidden or retain their last value. */
    }
  }

  private emitSetting(setting: RobotSettingName, value: unknown): void {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) {
      return;
    }
    this.detectedCapabilities.add(setting);
    for (const listener of this.settingListeners) {
      listener(setting, numeric);
    }
  }

  private handleMoppingInfo(value: unknown): void {
    if (!value || typeof value !== "object") {
      return;
    }
    const report = value as {
      cleanInfo?: { level?: unknown };
      waterInfo?: {
        enabled?: unknown;
        level?: unknown;
        scrubbingType?: unknown;
        moppingType?: unknown;
      };
    };
    const waterInfo = report.waterInfo;
    if (waterInfo?.enabled != null) {
      this.emitTelemetry(
        "supplies.moppingActive",
        waterInfo.enabled === true ||
          waterInfo.enabled === 1 ||
          waterInfo.enabled === "1",
      );
    }
    if (report.cleanInfo?.level != null) {
      this.emitSetting("cleanSpeed", report.cleanInfo.level);
    }
    if (report.waterInfo?.level != null) {
      this.waterLevel = Number(report.waterInfo.level) || this.waterLevel;
      this.emitSetting("waterLevel", report.waterInfo.level);
    }
  }

  private supportsWorkState(): boolean {
    return [
      "02qwum", "9eamof", "k8qkc7",
      "ilt3k8", "lwmdoj",
    ].includes(this.vacbot.deviceClass ?? "");
  }

  private requestWorkState(): void {
    if (!this.supportsWorkState()) {
      return;
    }

    this.logMapDiagnostic("WorkState requested", undefined);
    this.safeRun("GetWorkState");
  }

  private hasFreshWorkState(): boolean {
    if (!this.lastWorkState) {
      return false;
    }

    const age = Date.now() - this.lastWorkState.receivedAt;
    return age >= 0 && age < 75_000;
  }

  private hasFreshStationWorkState(): boolean {
    const station = this.lastWorkState?.stationStatus;
    return this.hasFreshWorkState() &&
      station !== undefined && station !== "unknown";
  }

  private handleWorkState(value: unknown): void {
    if (
      !this.supportsWorkState() ||
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return;
    }

    const report = value as {
      status?: unknown;
      stationStatus?: unknown;
    };

    const robotStatus = report.status;

    if (
      typeof robotStatus !== "string" ||
      ![
        "cleaning", "paused", "returning",
        "charging", "idle",
      ].includes(robotStatus)
    ) {
      this.logMapDiagnostic("WorkState rejected", undefined);
      return;
    }

    const stationStatus =
      typeof report.stationStatus === "string" &&
      ["idle", "washing", "drying", "emptying", "gocharging"]
        .includes(report.stationStatus)
        ? report.stationStatus
        : "unknown";

    const status =
      robotStatus === "idle" && stationStatus === "gocharging"
        ? "returning"
        : robotStatus;

    const previousStation = this.lastWorkState?.stationStatus;
    const stationChanged =
      !this.hasFreshStationWorkState() || previousStation !== stationStatus;

    if (status !== "cleaning" && status !== "paused") {
      this.statsMode = undefined;
    }
    this.lastWorkState = {
      status,
      stationStatus,
      receivedAt: Date.now(),
    };

    if (stationStatus !== "unknown") {
      this.emitTelemetry(
        "station.autoEmpty.stationActive",
        stationStatus === "emptying",
      );
    }

    if (stationStatus !== "unknown" && stationChanged) {
      const washing = stationStatus === "washing";
      const drying = stationStatus === "drying";
      const emptying = stationStatus === "emptying";

      this.emitTelemetry("extended.cleaningStationActive",
        washing || drying || emptying);
      this.emitTelemetry("extended.selfCleaningActive", washing);
      this.emitTelemetry("extended.airDryingActive", drying);
      this.emitTelemetry("extended.airDryingState", drying ? "drying" : "idle");
      this.emitTelemetry("extended.cleaningStation.operationCode",
        washing ? 3 : drying ? 2 : emptying ? 1 : 0);
      this.emitTelemetry("extended.cleaningStation.operation",
        washing ? "Selbstreinigung" : drying ? "Trocknung" :
          emptying ? "Staubentleerung" : "Inaktiv");
    }

    this.logMapDiagnostic(
      "WorkState accepted category=" + robotStatus +
        " station=" + stationStatus +
        " effective=" + status,
      undefined,
    );

    if (status === "charging") {
      this.emitTelemetry("cleanStatus", "idle");
      this.emitTelemetry("chargeStatus", "charging");
      this.emitStatus("charging", "charge");
    } else {
      this.emitTelemetry("cleanStatus", status);

      if (["cleaning", "paused", "returning"].includes(status)) {
        this.emitTelemetry("chargeStatus", "idle");
      }

      if (status === "paused") {
        this.startPositionPolling();
      }

      this.emitStatus(status, "clean");
    }

    if (
      stationStatus === "washing" ||
      stationStatus === "drying" ||
      stationStatus === "emptying"
    ) {
      const confirmedStation =
        (status === "idle" || status === "charging") &&
        (stationStatus === "washing" || stationStatus === "drying");

      this.emitStatus(
        stationStatus,
        confirmedStation ? "workStation" : "station",
      );
    } else if (
      stationStatus === "idle" &&
      ["washing", "drying", "emptying"].includes(previousStation ?? "")
    ) {
      this.emitStatus("idle", "station");
    }
  }

  private emitStatus(
    value: unknown,
    source: "clean" | "charge" | "station" | "workStation",
  ): void {
    const status =
      source === "station" ? this.stationStatus(value) : this.statusText(value);
    if (!status) {
      return;
    }
    const normalized = status.toLowerCase();
    if (
      source === "clean" &&
      (/clean|spot|area|auto|mop|wash|return/.test(normalized) ||
        /^(sweep|sweeping|entrust)$/.test(normalized))
    ) {
      this.startPositionPolling();
    }
    if (
      (source === "charge" && /charg/.test(normalized)) ||
      (source === "clean" && /idle|stop|finish|complete/.test(normalized))
    ) {
      this.schedulePositionPollingStop();
    }
    for (const listener of this.statusListeners) {
      listener(status, source);
    }
  }

  private stationStatus(value: unknown): string {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return this.statusText(value);
    }
    const station = value as Record<string, unknown>;
    if (station.isAirDrying === true) {
      return "drying";
    }
    if (station.isSelfCleaning === true) {
      return "washing";
    }
    // Types such as 1 describe another active station function. They must not
    // replace the robot's clean/charge status merely because the JSON keys
    // contain words such as "Cleaning" while their values are false.
    return "";
  }

  private statusText(value: unknown): string {
    return typeof value === "string"
      ? value.trim()
      : (JSON.stringify(value) ?? "").trim();
  }

  private startPositionPolling(): void {
    if (this.positionPollingStopTimer) {
      this.timers.clearTimeout(this.positionPollingStopTimer);
      this.positionPollingStopTimer = undefined;
    }
    if (this.positionPollingTimer) {
      return;
    }
    this.requestPosition();
    this.requestRuntimeStates();
    this.positionPollingTimer = this.timers.setInterval(
      () => this.requestPosition(),
      5_000,
    );
    this.runtimePollingTimer = this.timers.setInterval(
      () => this.requestRuntimeStates(),
      30_000,
    );
  }

  private schedulePositionPollingStop(): void {
    // Repeated idle echoes must not keep both intervals alive forever.
    if (this.positionPollingStopTimer !== undefined ||
        this.positionPollingTimer === undefined) {
      return;
    }
    this.positionPollingStopTimer = this.timers.setTimeout(
      () => this.stopPositionPolling(),
      90_000,
    );
  }

  private stopPositionPolling(): void {
    if (this.positionPollingTimer) {
      this.timers.clearInterval(this.positionPollingTimer);
    }
    if (this.runtimePollingTimer) {
      this.timers.clearInterval(this.runtimePollingTimer);
    }
    if (this.positionPollingStopTimer) {
      this.timers.clearTimeout(this.positionPollingStopTimer);
    }
    this.positionPollingTimer = undefined;
    this.runtimePollingTimer = undefined;
    this.positionPollingStopTimer = undefined;
  }

  private requestPosition(): void {
    try {
      this.vacbot.run("GetPosition");
    } catch {
      /* Not all models support active position polling. */
    }
  }

  private requestRuntimeStates(): void {
    this.requestWorkState();
    const now = Date.now();
    if (this.supportsWorkState() &&
        (this.lastRuntimeErrorRequest === undefined ||
         now - this.lastRuntimeErrorRequest >= 60_000)) {
      this.lastRuntimeErrorRequest = now;
      this.safeRun("GetError");
    }
    // Some models do not push the final transition. Status polling is kept
    // deliberately slow to avoid cloud rate limits and event floods.
    for (const command of [
      this.vacbot.is950type?.() ? "GetCleanState_V2" : "GetCleanState",
      "GetChargeState",
    ]) {
      try {
        this.vacbot.run(command);
      } catch {
        /* Not all models support every getter. */
      }
    }
  }

  private runMapCommands(): void {
    for (const [command, ...args] of [
      ["GetMaps", true, false],
      ["GetMultiMapState"],
      ["GetChargerPos"],
      ["GetPosition"],
    ] as Array<[string, ...unknown[]]>) {
      try {
        this.vacbot.run(command, ...args);
      } catch {
        // Some models do not implement every position command. Map discovery continues.
      }
    }
  }

  private logMapDiagnostic(event: string, value: unknown): void {
    if (!this.mapDiagnosticsEnabled) {
      return;
    }

    const queue = this.vacbot.mapDataObjectQueue ?? [];
    const types =
      [...new Set(queue.map((item) => item.type ?? "unknown"))]
        .sort()
        .join(",") || "none";

    let count = "unknown";
    if (Array.isArray(value)) {
      count = String(value.length);
    } else if (value !== null && typeof value === "object") {
      const maps = (value as Record<string, unknown>).maps;
      if (Array.isArray(maps)) {
        count = String(maps.length);
      }
    }

    let geometry = "";
    if (event === "MapDataObject" && Array.isArray(value)) {
      let rooms = 0;
      let polygons = 0;
      let points = 0;

      for (const mapValue of value) {
        if (
          typeof mapValue !== "object" ||
          mapValue === null ||
          !("mapSpotAreas" in mapValue)
        ) {
          continue;
        }

        const areas = mapValue.mapSpotAreas;
        if (!Array.isArray(areas)) {
          continue;
        }

        for (const area of areas) {
          if (typeof area !== "object" || area === null) {
            continue;
          }

          rooms++;

          const boundaries =
            "mapSpotAreaBoundaries" in area
              ? area.mapSpotAreaBoundaries
              : undefined;

          let validPoints = 0;
          if (typeof boundaries === "string") {
            validPoints = boundaries.split(";").filter((pair) => {
              const parts = pair.split(",");
              return (
                parts.length === 2 &&
                parts.every(
                  (part) => part.trim() !== "" && Number.isFinite(Number(part)),
                )
              );
            }).length;
          } else if (Array.isArray(boundaries)) {
            validPoints = boundaries.filter(
              (point) =>
                typeof point === "object" &&
                point !== null &&
                "x" in point &&
                "y" in point &&
                Number.isFinite(Number(point.x)) &&
                Number.isFinite(Number(point.y)),
            ).length;
          }

          points += validPoints;
          if (validPoints >= 3) {
            polygons++;
          }
        }
      }

      geometry = ` rooms=${rooms} polygons=${polygons} points=${points}`;
    }

    this.warn(
      `[map-diagnostic] event=${event} maps=${count} ` +
        `pending=${queue.length} types=${types}${geometry}`,
    );
  }

  private clearMapRetries(): void {
    for (const timer of this.mapRetryTimers) {
      this.timers.clearTimeout(timer);
    }
    this.mapRetryTimers.clear();
  }

  private listen(event: string, listener: (value?: unknown) => void): void {
    this.handlers.push({ event, listener });
    this.vacbot.on(event, listener);
  }

  private geometryRecord(
    value: unknown,
  ): Record<string, unknown> | null {
    return typeof value === "object" &&
      value !== null &&
      !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
  }

  private geometryId(value: unknown): string | null {
    if (
      typeof value === "string" &&
      value.trim() !== ""
    ) {
      return value;
    }

    return typeof value === "number" &&
      Number.isSafeInteger(value)
      ? String(value)
      : null;
  }

  private storeV2RoomGeometry(value: unknown): boolean {
    const report = this.geometryRecord(value);
    const mapId = this.geometryId(report?.mapID);
    const geometry = this.geometryRecord(report?.geometry);

    if (
      !mapId ||
      !geometry ||
      !Array.isArray(geometry.rooms)
    ) {
      return false;
    }

    const rooms = new Map<string, Point[]>();

    for (const rawRoom of geometry.rooms) {
      const room = this.geometryRecord(rawRoom);
      const id = this.geometryId(room?.id);

      if (
        !id ||
        !room ||
        rooms.has(id) ||
        !Array.isArray(room.points)
      ) {
        return false;
      }

      const points: Point[] = [];

      for (const rawPoint of room.points) {
        const point = this.geometryRecord(rawPoint);

        if (
          !point ||
          typeof point.x !== "number" ||
          typeof point.y !== "number" ||
          !Number.isFinite(point.x) ||
          !Number.isFinite(point.y)
        ) {
          return false;
        }

        points.push({ x: point.x, y: point.y });
      }

      const distinct = new Set(
        points.map(point => `${point.x},${point.y}`),
      );

      if (distinct.size < 3) {
        return false;
      }

      rooms.set(id, points);
    }

    const parseLines = (value: unknown) => {
      const lines: Array<
        Array<Point & { connected?: boolean }>
      > = [];

      if (value === undefined) return lines;
      if (!Array.isArray(value)) return null;

      for (const rawLine of value) {
        const line = this.geometryRecord(rawLine);
        if (!line || !Array.isArray(line.points)) return null;

        const points: Array<
          Point & { connected?: boolean }
        > = [];

        for (const rawPoint of line.points) {
          const point = this.geometryRecord(rawPoint);

          if (
            !point ||
            typeof point.x !== "number" ||
            typeof point.y !== "number" ||
            !Number.isFinite(point.x) ||
            !Number.isFinite(point.y)
          ) return null;

          points.push({
            x: point.x,
            y: point.y,
            connected: point.connected !== false,
          });
        }

        if (points.length < 2) return null;
        lines.push(points);
      }

      return lines;
    };

    const outlines = parseLines(geometry.outlines);
    const blockLines = parseLines(geometry.blockLines);

    if (!outlines || !blockLines) return false;

    if (
      rooms.size === 0 &&
      outlines.length === 0 &&
      blockLines.length === 0
    ) return false;

    // Bound the number of cached floor geometries.
    if (
      !this.v2RoomGeometry.has(mapId) &&
      this.v2RoomGeometry.size >= 32
    ) {
      const oldest = this.v2RoomGeometry.keys().next();

      if (!oldest.done) {
        this.v2RoomGeometry.delete(oldest.value);
        this.v2OutlineGeometry.delete(oldest.value);
      }
    }

    if (rooms.size > 0 || !this.v2RoomGeometry.has(mapId)) {
      this.v2RoomGeometry.set(mapId, rooms);
    }

    const previous = this.v2OutlineGeometry.get(mapId);

    this.v2OutlineGeometry.set(mapId, {
      outlines: geometry.outlines === undefined
        ? (previous?.outlines ?? [])
        : outlines,
      blockLines: geometry.blockLines === undefined
        ? (previous?.blockLines ?? [])
        : blockLines,
    });
    return true;
  }

  private pruneV2Geometry(): void {
    // Only prune against a non-empty completed inventory.
    if (!Array.isArray(this.maps) || this.maps.length === 0) {
      return;
    }

    const ids = new Set<string>();

    for (const rawMap of this.maps) {
      const map = this.geometryRecord(rawMap);
      const id = this.geometryId(map?.mapID);

      if (!id) return;
      ids.add(id);
    }

    for (const id of this.v2RoomGeometry.keys()) {
      if (!ids.has(id)) {
        this.v2RoomGeometry.delete(id);
        this.v2OutlineGeometry.delete(id);
      }
    }
  }

  private mergeV2RoomGeometry(): unknown {
    if (
      !Array.isArray(this.maps) ||
      this.v2RoomGeometry.size === 0
    ) {
      return this.maps;
    }

    return this.maps.map((rawMap) => {
      const map = this.geometryRecord(rawMap);
      const mapId = this.geometryId(map?.mapID);

      if (!map || !mapId) {
        return rawMap;
      }

      const lines = this.v2OutlineGeometry.get(mapId);
      const base = lines
        ? {
            ...map,
            mapOutlines: structuredClone(lines.outlines),
            mapBlockLines: structuredClone(lines.blockLines),
          }
        : map;

      if (!Array.isArray(map.mapSpotAreas)) {
        return base;
      }

      const geometry = this.v2RoomGeometry.get(mapId);

      if (!geometry) {
        return base;
      }

      return {
        ...base,
        mapSpotAreas: map.mapSpotAreas.map((rawRoom) => {
          const room = this.geometryRecord(rawRoom);
          const roomId = this.geometryId(room?.mapSpotAreaID);

          if (!room || !roomId) {
            return rawRoom;
          }

          const polygon = geometry.get(roomId);

          if (!polygon) {
            return rawRoom;
          }

          return {
            ...room,
            mapSpotAreaBoundaries:
              polygon.map(point => ({ ...point })),
          };
        }),
      };
    });
  }

  private readonly t30Zones = new Map<string,Point[][]>();

  private emitMap(): void {
    const merged=this.mergeV2RoomGeometry();
    const renderedMaps=Array.isArray(merged) && this.t30Zones.size ? merged.map(raw=>{
      const floor=this.geometryRecord(raw);
      const id=this.geometryId(floor?.mapID);
      const zones=id?this.t30Zones.get(id):undefined;
      return floor && zones ? {...floor,mapNoGoZones:structuredClone(zones)} : raw;
    }) : merged;
    const update: RobotMapSourceUpdate = {
      maps: renderedMaps,
      currentMapId: this.currentMapId,
      currentMapName: this.currentMapName,
      currentMapIndex: this.currentMapIndex,
      multiMapEnabled: this.multiMapEnabled,
      robotPosition: this.robotPosition,
      dockPosition: this.dockPosition,
      currentRoomId: this.currentRoomId,
      currentRoomName: this.currentRoomName,
    };
    for (const listener of this.listeners) {
      listener(update);
    }
  }

  private point(value: unknown): Point | null {
    if (typeof value !== "object" || value === null) {
      return null;
    }
    const point = value as Record<string, unknown>;
    const coordinate = (raw: unknown): number | null => {
      if (
        (typeof raw !== "number" && typeof raw !== "string") ||
        String(raw).trim() === ""
      ) return null;

      const number = Number(raw);
      return Number.isFinite(number) ? number : null;
    };

    const x = coordinate(point.x);
    const y = coordinate(point.y);

    return x !== null && y !== null ? { x, y } : null;
  }

  private cleanRoomValue(value: unknown): string | null {
    const result = apiValueToString(value).trim();
    return result && result.toLowerCase() !== "unknown" ? result : null;
  }
}

/**
 * Manages an Ecovacs cloud session and its discovered robots.
 */
export class EcovacsCloudSession implements CloudSession {
  private api: EcoVacsApiLike | null = null;
  private rawDevices = new Map<string, RawDevice>();
  private credentials: CloudCredentials | null = null;

  /**
   * Creates a cloud session for the selected region and device.
   *
   * @param options - Configuration options.
   * @param options.deviceId - Stable client device identifier.
   * @param options.country - Two-letter country code.
   * @param options.continent - Ecovacs server region.
   * @param options.mapDiagnosticsEnabled - Enables extended map diagnostics.
   * @param warn - Callback used to report warnings.
   * @param timers - Timer service supplied by the adapter.
   * @param fetcher - Optional HTTP transport for authentication tests.
   */
  constructor(
    private readonly options: {
      deviceId: string;
      country: string;
      continent: string;
      mapDiagnosticsEnabled?: boolean;
    },
    private readonly warn: (message: string) => void,
    private readonly timers: TimerService,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  /**
   * Authenticates the cloud session using account or cached credentials.
   *
   * @param account - Ecovacs account identifier.
   * @param password - Ecovacs account password.
   * @param verificationCode - Code received during device verification.
   * @param cachedCredentials - Previously stored session credentials.
   * @param riskChallenge - Optional pending API-v2 security verification.
   * @param riskChallenge.riskTicket - Ticket returned by the API-v2 login.
   * @param riskChallenge.verifyId - Identifier returned by the email-code request.
   */
  async login(
    account: string,
    password: string,
    verificationCode?: string,
    cachedCredentials?: CloudCredentials,
    riskChallenge?: {
      riskTicket: string;
      verifyId: string;
    },
  ): Promise<void> {
    const auth = new ModernEcovacsAuthenticator(this.options, this.fetcher);
    let credentials: Credentials;
    if (cachedCredentials?.userId && cachedCredentials.token) {
      credentials = cachedCredentials;
    } else if (
      riskChallenge &&
      (!riskChallenge.riskTicket.trim() || !riskChallenge.verifyId.trim())
    ) {
      throw new VerificationRequiredError(
        "Die gespeicherte Ecovacs-Sicherheitsprüfung ist unvollständig. " +
          "Eine neue Anmeldung muss gestartet werden.",
      );
    } else if (
      riskChallenge?.riskTicket.trim() &&
      riskChallenge.verifyId.trim() &&
      !verificationCode?.trim()
    ) {
      throw new VerificationRequiredError(
        "Ecovacs wartet auf den bereits angeforderten E-Mail-Code. " +
          "Code in den Adaptereinstellungen eintragen, speichern und die Instanz neu starten.",
      );
    } else if (
      verificationCode?.trim() &&
      riskChallenge?.riskTicket.trim() &&
      riskChallenge.verifyId.trim()
    ) {
      try {
        credentials = await auth.verifyRiskLogin(
          account,
          verificationCode,
          riskChallenge.riskTicket,
          riskChallenge.verifyId,
        );
      } catch (error) {
        if (error instanceof EcovacsAuthApiError && error.code === "1012") {
          throw new VerificationRequiredError(
            "Der Ecovacs-Verifizierungscode ist ungültig oder abgelaufen.",
            "1012",
          );
        }
        throw error;
      }
    } else {
      if (verificationCode?.trim()) {
        throw new VerificationRequiredError(
          "Ein alter Ecovacs-Verifizierungscode ohne gespeicherte " +
            "Sicherheitsdaten ist vorhanden. Bitte den Code in den " +
            "Adaptereinstellungen löschen und eine neue Anmeldung starten.",
        );
      }
      credentials = await auth.loginV2WithRiskVerification(account, password);
    }

    this.credentials = { userId: credentials.userId, token: credentials.token };
    const module = loadVendorModule(
      join(__dirname, "../../../vendor/ecovacs-deebot"),
    ) as EcoVacsModule;
    this.api = new module.EcoVacsAPI(
      this.options.deviceId,
      this.options.country,
      this.options.continent,
    );
    this.api.uid = credentials.userId;
    this.api.user_access_token = credentials.token;
  }

  /**
   * Returns a copy of the current cloud credentials when available.
   */
  authCredentials(): CloudCredentials | null {
    return this.credentials ? { ...this.credentials } : null;
  }

  /**
   * Renews cloud authentication using account credentials.
   *
   * @param account - Ecovacs account identifier.
   * @param password - Ecovacs account password.
   */
  async refreshAuthentication(
    account: string,
    password: string,
  ): Promise<void> {
    // A cached user token can be accepted locally but rejected by GetDeviceList.
    // Authenticate with the account again instead of reusing that token.
    await this.login(account, password);
  }

  /**
   * Retrieves and normalizes the robots available in the account.
   */
  async listRobots(): Promise<RobotDescriptor[]> {
    if (!this.api) {
      throw new Error("Ecovacs session is not logged in");
    }
    const response = await this.api.devices();
    const devices = Array.isArray(response)
      ? response
      : Object.values(response);
    this.rawDevices.clear();
    return devices.map((device, index) => {
      const descriptor = this.normalize(device, index);
      this.rawDevices.set(descriptor.id, device);
      return descriptor;
    });
  }

  /**
   * Creates a transport for a discovered robot.
   *
   * @param robot - Descriptor of the target robot.
   */
  createTransport(robot: RobotDescriptor): RobotTransport {
    if (!this.api) {
      throw new Error("Ecovacs session is not logged in");
    }
    const raw = this.rawDevices.get(robot.id);
    if (!raw) {
      throw new Error(`No raw Ecovacs device found for ${robot.id}`);
    }
    return new VacBotTransport(
      this.api.getVacBotObj(raw),
      (message) => this.warn(`${robot.name}: ${message}`),
      this.timers,
      this.options.mapDiagnosticsEnabled,
    );
  }

  /**
   * Closes the cloud session and clears its cached devices.
   */
  close(): Promise<void> {
    this.rawDevices.clear();
    this.api = null;
    return Promise.resolve();
  }

  private normalize(device: RawDevice, index: number): RobotDescriptor {
    const value = (...keys: string[]): string => {
      for (const key of keys) {
        const candidate = device[key];
        if (
          candidate !== undefined &&
          candidate !== null &&
          apiValueToString(candidate).trim()
        ) {
          return apiValueToString(candidate);
        }
      }
      return "";
    };
    const id = value("did", "deviceId", "id", "name") || `device-${index}`;
    const deviceClass = value("class", "deviceClass") || "unknown";
    const modelCode = value("model", "product", "deviceName") || "unknown";
    return {
      id,
      name: value("nick", "friendlyName", "name") || id,
      model: resolveEcovacsModelName(deviceClass, modelCode),
      modelCode,
      deviceClass,
      company: value("company") || undefined,
      raw: { ...device },
    };
  }
}

/**
 * Resolves a readable Ecovacs model name from its device class.
 *
 * @param deviceClass - Ecovacs device class identifier.
 * @param fallback - Fallback model name.
 */
export function resolveEcovacsModelName(
  deviceClass: string,
  fallback: string,
): string {
  try {
    const modelsPath = join(
      __dirname,
      "../../../vendor/ecovacs-deebot/library/models.js",
    );
    const models = loadVendorModule(modelsPath) as {
      KnownDevices?: Record<string, { name?: string }>;
      SupportedDevices?: Record<string, { name?: string }>;
    };
    const name =
      models.KnownDevices?.[deviceClass]?.name ??
      models.SupportedDevices?.[deviceClass]?.name;
    if (typeof name === "string" && name.trim()) {
      return name.trim();
    }
  } catch {
    /* Optional Ecovacs library or model entry is unavailable. */
  }
  return fallback || "unknown";
}

/**
 * Creates Ecovacs cloud sessions with shared transport services.
 */
export class EcovacsCloudSessionFactory implements CloudSessionFactory {
  /**
   * Configures logging and timer services for new cloud sessions.
   *
   * @param warn - Callback used to report warnings.
   * @param timers - Timer service supplied by the adapter.
   */
  constructor(
    private readonly warn: (message: string) => void,
    private readonly timers: TimerService,
  ) {}

  /**
   * Creates a cloud session for the supplied device and region.
   *
   * @param options - Configuration options.
   * @param options.deviceId - Stable client device identifier.
   * @param options.country - Two-letter country code.
   * @param options.continent - Ecovacs server region.
   * @param options.mapDiagnosticsEnabled - Enables extended map diagnostics.
   */
  create(options: {
    deviceId: string;
    country: string;
    continent: string;
    mapDiagnosticsEnabled?: boolean;
  }): CloudSession {
    return new EcovacsCloudSession(options, this.warn, this.timers);
  }
}

/**
 * Generates a stable eight-character device identifier from a seed.
 *
 * @param seed - Stable input used to generate the identifier.
 */
export function createStableDeviceId(seed: string): string {
  return createHash("sha256")
    .update(seed)
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
}
