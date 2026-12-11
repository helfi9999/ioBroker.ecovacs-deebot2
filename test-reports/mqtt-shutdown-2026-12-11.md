# MQTT shutdown – real-world test

Date: 2026-12-11

## Environment

- Adapter: 0.10.123-test.0 (local test build)
- MQTT.js: 5.16.1
- Node.js: 24.22.3
- js-controller: 7.2.5
- Devices: Sky and Luna

## Automated checks

- Unit tests: 121 passed, 0 failed
- ESLint: passed

## Real-world restart test

- Adapter stopped and restarted successfully.
- No "setTimeout called, but adapter is shutting down" warning.
- No "MQTT disconnect timed out" warning.
- No "MQTT unsubscribe failed" warning.

## Device verification

- Adapter connection: true
- Sky connection: true
- Luna connection: true
- Sky battery: 100%, state: charging
- Luna battery: 100%, state: charging
- Battery values updated after restart.

## Result

PASS: MQTT shutdown fixes validated with two real Ecovacs devices.

Limitations:
- No extended stability test.
- No verification on other robot models.
