/*
 * SPDX-License-Identifier: GPL-3.0-only
 * Copyright (c) 2026 Thomas H.
 * See THIRD_PARTY_NOTICES.md for upstream components and retained notices.
 */

import type * as utils from "@iobroker/adapter-core";
import {
  DeviceManagement,
  type DeviceInfo,
  type DeviceLoadContext,
} from "@iobroker/dm-utils";
import type { DeviceManager } from "../core/DeviceManager";
import type { RobotCommand } from "../domain/types";
import type { StateProjector } from "./StateProjector";

type AdapterInstance = InstanceType<typeof utils.Adapter>;

/** Exposes managed Ecovacs robots to the ioBroker Device Manager. */
export class EcovacsDeviceManagement extends DeviceManagement<AdapterInstance> {
  /**
   * Creates the ioBroker Device Manager integration.
   *
   * @param adapter - ioBroker adapter instance.
   * @param getDevices - Provides the current internal device manager.
   * @param getProjector - Provides the current state projector.
   */
  constructor(
    adapter: AdapterInstance,
    private readonly getDevices: () => DeviceManager | null,
    private readonly getProjector: () => StateProjector | null,
  ) {
    super(adapter);
  }

  /**
   * Creates the supported robot control actions.
   */
  private createActions(): DeviceInfo<string>["actions"] {
    const commands: Array<{
      id: string;
      icon: string;
      description: ioBroker.StringOrTranslated;
      command: RobotCommand;
    }> = [
      {
        id: "cleanAll",
        icon: "play",
        description: {
          en: "Start cleaning",
          de: "Reinigung starten",
          ru: "Начать уборку",
          pt: "Iniciar limpeza",
          nl: "Reiniging starten",
          fr: "Démarrer le nettoyage",
          it: "Avvia pulizia",
          es: "Iniciar limpieza",
          pl: "Rozpocznij sprzątanie",
          uk: "Почати прибирання",
          "zh-cn": "开始清扫",
        },
        command: { type: "cleanAll" },
      },
      {
        id: "pause",
        icon: "pause",
        description: {
          en: "Pause",
          de: "Pausieren",
          ru: "Пауза",
          pt: "Pausar",
          nl: "Pauzeren",
          fr: "Mettre en pause",
          it: "Metti in pausa",
          es: "Pausar",
          pl: "Wstrzymaj",
          uk: "Призупинити",
          "zh-cn": "暂停",
        },
        command: { type: "pause" },
      },
      {
        id: "resume",
        icon: "forward",
        description: {
          en: "Resume cleaning",
          de: "Reinigung fortsetzen",
          ru: "Продолжить уборку",
          pt: "Retomar limpeza",
          nl: "Reiniging hervatten",
          fr: "Reprendre le nettoyage",
          it: "Riprendi pulizia",
          es: "Reanudar limpieza",
          pl: "Wznów sprzątanie",
          uk: "Продовжити прибирання",
          "zh-cn": "继续清扫",
        },
        command: { type: "resume" },
      },
      {
        id: "stop",
        icon: "stop",
        description: {
          en: "Stop cleaning",
          de: "Reinigung stoppen",
          ru: "Остановить уборку",
          pt: "Parar limpeza",
          nl: "Reiniging stoppen",
          fr: "Arrêter le nettoyage",
          it: "Interrompi pulizia",
          es: "Detener limpieza",
          pl: "Zatrzymaj sprzątanie",
          uk: "Зупинити прибирання",
          "zh-cn": "停止清扫",
        },
        command: { type: "stop" },
      },
      {
        id: "charge",
        icon: "batteryCharging",
        description: {
          en: "Return to charging station",
          de: "Zur Ladestation",
          ru: "Вернуться на зарядную станцию",
          pt: "Voltar à estação de carregamento",
          nl: "Terug naar laadstation",
          fr: "Retour à la station de charge",
          it: "Torna alla stazione di ricarica",
          es: "Volver a la estación de carga",
          pl: "Wróć do stacji ładowania",
          uk: "Повернутися до зарядної станції",
          "zh-cn": "返回充电座",
        },
        command: { type: "charge" },
      },
    ];

    return commands.map(({ id, icon, description, command }) => ({
      id,
      icon,
      description,
      handler: (deviceId) => {
        const devices = this.getDevices();
        if (!devices) {
          throw new Error("Robot management is not available");
        }

        devices.execute(deviceId, command);
        return { refresh: "none" };
      },
    }));
  }

  protected loadDevices(context: DeviceLoadContext<string>): void {
    const devices = this.getDevices()?.all() ?? [];
    const projector = this.getProjector();
    const entries: DeviceInfo<string>[] = [];

    for (const robot of devices) {
      const objectId = projector?.getRobotObjectId(robot.id);
      if (!objectId) {
        continue;
      }

      const base = `${this.adapter.namespace}.devices.${objectId}.info`;

      entries.push({
        id: robot.id,
        name: robot.name,
        manufacturer: "Ecovacs",
        model: robot.descriptor.model,
        icon: { stateId: `${base}.device.deviceImageURL` },
        actions: this.createActions(),
        status: {
          connection: {
            stateId: `${base}.connection`,
            mapping: {
              true: "connected",
              false: "disconnected",
            },
          },
          battery: { stateId: `${base}.battery` },
        },
      });
    }

    context.setTotalDevices(entries.length);

    for (const entry of entries) {
      context.addDevice(entry);
    }
  }
}
