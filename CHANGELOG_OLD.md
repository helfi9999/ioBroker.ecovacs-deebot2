# Older changelog entries

### 0.10.110

- Retain legacy MQTT/XML and XMPP/XML support through included protocol sources with preserved licenses and documented local changes.
- Replace vulnerable HTTP/XML/WebSocket dependencies with updated versions; replace request with the maintained Cypress fork.
- Remove the unused native-canvas dependency; adapter maps continue to use the SVG renderer.
- Verify dependencies in a fresh consumer installation and add protocol compatibility/security checks.

### 0.10.109

- Restore the adapter-level cloud connection indicator required by ioBroker, alongside individual robot connections.
- Wait for account configuration on fresh installations without contacting the cloud.
- Correct the placement of encrypted/protected configuration fields and update license metadata to the current schema.
- Add ioBroker package validation, installation/startup tests and CI commands.

### 0.10.108

- Catch MQTT disconnect failures, including upstream rejection with `false`, even when initiated internally by the library after an authentication error.
- Close remaining MQTT sockets and report robot-specific warnings instead of leaving the rejection unhandled.
- Include the publication license notices, source files and original project icon prepared after 0.10.107.

### 0.10.107

- Prevent vacuum-only station feedback and installed mop hardware from being interpreted as a water cycle or a switch to mopping.
- Preserve explicit dust-emptying reports.
- Project owner subsequently confirmed custom-area operation and history appear to work in practice.

Earlier development versions introduced multi-robot control, map rendering, room and custom-area controls, multi-floor display and cloud-session recovery.
## 0.10.118 (2026-12-05)

- Add Ecovacs API v2 authentication support.
- Support HIGH_RISK email verification for Ecovacs accounts.
- Improve authentication error handling and regression tests.

## 0.10.117 (2026-11-28)

- Fix the ioBroker object hierarchy by creating the `devices` folder.
- Correct map selection state roles.
- Use plain-string object names for ioBroker object structure compatibility.
- Add regression tests for the corrected object structure.

## 0.10.116 (2026-11-28)

- Use official ioBroker GitHub Actions for adapter checks and tests.
- Add the standard test:unit command while preserving existing unit tests.
- Improve compatibility with the ioBroker repository checker.

## 0.10.115 (2026-11-27)

- Fix cloud log retrieval failures when Ecovacs returns HTTP 502.
- Limit MQTT shutdown time to prevent the adapter from hanging during shutdown.
- Manage vendor timers through the ioBroker adapter for reliable cleanup.
- Improve cloud session timer integration.
- Update GitHub Actions concurrency and ioBroker license metadata.

## 0.10.114 (2026-11-22)

- Preserve the driving trail after cleaning finishes.
- Restore saved driving trails after adapter restarts.
- Improve trail tracking when starting custom-area cleaning.
- Add regression tests for trail persistence and invalid saved trails.

## 0.10.113 (2026-11-19)

- Correct the ioBroker news history to list published versions only.
- Use compatible SemVer ranges for 14 runtime dependencies.
- Update release and dependency-security documentation.
- Verify 62 adapter tests, 61 package checks and a clean npm audit.

## 0.10.112

- Wait for the actual MQTT/XMPP ready event before confirming robot connectivity.
- Add connection timeouts and bounded cleanup for failed connection attempts.
- Improve session handling and error recovery.
- Add connection readiness and timeout tests.
- Verify connectivity and status updates with Luna and Sky.

## 0.10.111

- Encrypt session tokens before writing the instance object so controller decryption preserves the original token on restart.
- Clarify that session initialization alone does not confirm device access.
- For an affected existing installation, clear the cached session and re-enter the account password in Admin. This candidate still requires a real cloud login test.
