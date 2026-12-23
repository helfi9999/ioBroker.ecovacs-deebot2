# Ecovacs Deebot 2

An ioBroker adapter for controlling multiple Ecovacs DEEBOT robots through one cloud account, with maps and room controls in the same adapter. Manufacturer: [Ecovacs](https://www.ecovacs.com/).

## Release status

The adapter has been included in the ioBroker Latest repository since December 9, 2026. The project owner uses DEEBOT 900 and T30 OMNI for hardware testing. Compatibility with every Ecovacs model is not guaranteed. Additional testers are welcome.

## Features

- Separate device trees and connections for multiple robots in one instance.
- Whole-home, room, room-group and custom-area cleaning, with pause, resume, stop and return-to-station commands where supported.
- Cleaning settings such as suction, water and cleaning mode, depending on model feedback.
- SVG and HTML maps with rooms, robot and station positions, map rotation and cleaning trails.
- Clickable room selection and movable/resizable custom-area rectangles in compatible VIS environments.
- Writable local room names and room groups.
- Multiple stored floor maps when supplied by the robot.
- Combined live report and persistent cleaning history.
- Model-dependent battery, consumables, cleaning statistics, device and station information, water warnings and other settings.
- Ecovacs e-mail verification and session renewal after rejected authentication tokens.
- Integration with the ioBroker Device Manager, including live device information and basic robot controls.

Only data supplied by a model can be displayed. Station activity, cleaning phases and history may require additional validation on other models. Water warnings are status/error reports, not a measured tank percentage.

## Requirements and setup

The current development version requires Node.js 22 or later, js-controller 6.0.11 or later and Admin 7.8.1 or later. The CI workflow targets Node.js 22, 24 and 26.

Configure the Ecovacs account, two-letter country code and continent in the instance settings. If `auth.status` reports `verificationRequired`, enter the Ecovacs e-mail code in the adapter settings and save. Keep the configured or automatically derived client ID unchanged after verification.

The adapter communicates through the Ecovacs cloud using an included, modified copy of the `ecovacs-deebot` 0.9.6-beta.12 protocol library. An internet connection and a working Ecovacs account are required.

The release package contains compiled JavaScript. Direct GitHub installation is disabled with `common.nogit`; npm publication is required before ordinary installation through the ioBroker repositories.

## ioBroker Device Manager

The adapter integrates with the official ioBroker Device Manager using the Device Manager API v3.

The integration provides:

- An overview of the robots managed by each adapter instance.
- Device name, manufacturer, model and device image when available.
- Live connection status and battery level using existing ioBroker states.
- Start, pause, resume, stop and return-to-station actions.
- Action descriptions in all eleven supported ioBroker languages.
- Unique device identification, including robots with identical names.

The integration reuses the existing device management and command interfaces without introducing additional Ecovacs cloud requests for the device overview.

Existing object trees, interactive maps, room controls and cleaning history remain available.

The Device Manager integration has passed automated tests and hardware validation with DEEBOT 900 Series and T30 OMNI using ioBroker Admin 8.3.15. All five control actions, live battery and connection status, and device availability after adapter restart were successfully tested.

Admin 7.8.1 is the declared minimum based on Device Manager API v3 compatibility. Earlier Admin v3 implementations have not been independently hardware-tested.

## Objects and maps

Each robot has its own tree under `devices.<robot-name>`:

| Channel      | Purpose                                                 |
| ------------ | ------------------------------------------------------- |
| `info`       | Device details and model-dependent telemetry            |
| `status`     | Detection and compatibility information                 |
| `control`    | Cleaning commands and settings                          |
| `rooms`      | Rooms of the displayed map, names, groups and selection |
| `customArea` | Custom-area coordinates, display and start command      |
| `map`        | SVG/HTML map and floor selection                        |
| `history`    | Current report and stored events                        |
| `appearance` | Map appearance settings                                 |

Use `devices.<robot>.map.html` for the interactive HTML map in a compatible VIS HTML widget. Select rooms on the map or through their `selected` states, then use the appropriate cleaning control. Custom-area editing uses `customArea.active` and `customArea.values`.

Use `map.multiFloor.selectedId` to select the map **displayed by the adapter**. An empty value follows the latest map automatically. The switch `map.multiFloor.autoFollow` mirrors this choice. Turn it on to release a manual selection and immediately follow the active map. Turn it off to pin the current map once one is available. Selecting a floor manually turns following off. The saved selection survives restart. `map.multiFloor.list` lists known maps. The selected ID does not issue a physical floor-switch, restore or overwrite command to the robot. Move the robot to the desired floor and let it localize as required by its model. The expert `map.floors` objects retain individual map snapshots; ordinary room controls are under `rooms`.

`history.current` contains the current live report; `history.events` contains the stored event list. History describes reported or inferred transitions, with availability and accuracy depending on the robot's telemetry.

## Testing and feedback

For reports, include the adapter version, robot model, cleaning mode, whether the command came from ioBroker or the Ecovacs app, and the event sequence annotated with actual behavior. Remove account credentials, tokens and personal information before sharing exports.

## Development

Developer setup and testing instructions are available in [DEVELOPMENT.md](DEVELOPMENT.md).

## Changelog

### 0.10.128-beta.2 (2026-12-16)

- Preserve hardware-confirmed T80 pause, resume and stop support.
- Preserve hardware-confirmed customWaterAmount support.
- Ignore invalid classic water level reports.
- Add privacy-preserving V2 map parser diagnostics.
- Report decompression, parsing and room-list rejection reasons.
- Report map request matching and routing decisions.
- Register map requests before sending them.
- Publish partial map inventories independently of room details.
- Preserve existing rooms during partial map updates.
- Support LZMA and native ZSTD map decompression.
- Decode version 1 V2 map geometry.
- Request V2 contours for all supported T80 and X9 models.
- Merge room geometry using map and room identifiers.
- Render outlines, block lines and room polygons.
- Validate robot and charging station coordinates.
- Preserve floor isolation and support map rotation.
- Clean up cached geometry and stale floor positions.
- Add 64 automated regression and integration tests.
- Validate simulated V2 geometry through SVG and HTML states.
- Further T80 and X9 map hardware validation required.


### 0.10.128-beta.1 (2026-12-15)

- Experimental T80 OMNI compatibility improvements for issue #13.
- Extend experimental V2 map support to X9 PRO OMNI.
- Preserve existing X9 control commands and water settings.
- Add V2 room-list requests for known T80 device classes.
- Improve map and room identifier handling.
- Validate room lists and preserve valid room metadata.
- Handle concurrent, duplicate and incomplete map responses.
- Add a timeout for missing T80 room-detail responses.
- Improve room geometry and cleaning preference validation.
- Use V2 pause, stop and resume commands for T80 devices.
- Add a separate customWaterAmount cleaning setting.
- Preserve classic waterLevel behavior for existing devices.
- Update vendor documentation and source checksums.
- Add 67 automated regression tests covering T80 and X9.
- Pass all 209 automated tests.
- T80 hardware compatibility remains to be verified.


### 0.10.127 (2026-12-13)

- Remove legacy NODE_ENV-dependent vendor debug logging.
- Remove uncontrolled MQTT JSON payload logging.
- Preserve legacy logging interfaces without colored output.
- Remove chalk as a direct runtime dependency.
- Preserve configurable extended map diagnostics and environment fallback compatibility.
- Update three vendor source checksums.
- Add four automated logging and MQTT regression tests.
- Validate runtime dependencies without development packages.
- Validate robot controls, maps, rooms, positions and Device Manager on DEEBOT 900 Series and T30 OMNI.
- Verify extended map diagnostics on both robots.
- Pass all 142 automated tests.

### 0.10.126 (2026-12-13)

- Remove the previously disabled native canvas raster renderer.
- Preserve legacy map interfaces, room geometry and LZMA decompression.
- Retain the adapter's SVG map renderer.
- Update seven vendor source checksums.
- Add automated vendor checksum and canvas compatibility tests.
- Reduce npm package size.
- Validate maps, rooms, robot positions and Device Manager on DEEBOT 900 Series and T30 OMNI.
- Pass all 138 automated tests.

### 0.10.125 (2026-12-13)

- Add integration with the official ioBroker Device Manager API v3.
- Display robot images, model information, battery and connection status.
- Add start, pause, resume, stop and return-to-station actions.
- Provide action descriptions in all eleven supported languages.
- Support unique device identification for robots with identical names.
- Require ioBroker Admin 7.8.1 or later.
- Prevent new adapter-managed timers during shutdown.
- Add Device Manager and shutdown regression tests.
- Validate all five control actions on DEEBOT 900 Series and T30 OMNI.
- Pass all 136 automated tests.

### 0.10.124 (2026-12-13)

- Add configurable extended map diagnostics in the adapter settings.
- Keep diagnostics disabled by default.
- Preserve support for ECOVACS_MAP_DIAGNOSTICS=1.
- Improve privacy-conscious map event and room contour diagnostics.
- Preserve map retries after empty MapDataObject responses.
- Extend automated tests for diagnostic configuration.

### 0.10.123 (2026-12-11)

- Fix MQTT disconnect handling during adapter shutdown and restart.
- Prevent ioBroker shutdown timer warnings by using native Node.js timers.
- Improve MQTT unsubscribe error handling and socket cleanup.
- Update MQTT.js to 5.16.1 and refresh dependencies.
- Verify clean adapter restarts with two real Ecovacs robots.

### 0.10.122 (2026-12-10)

- Add a multilingual `info.unreachable` maintenance indicator for each robot, reflecting the inverse of its connection state.
- Move developer setup and testing instructions to `DEVELOPMENT.md`.
- Update ioBroker testing tools and pin `cross-spawn` to a patched version.

### 0.10.121 (2026-12-07)

- Add multilingual names for additional cleaning and auto-empty telemetry states.
- Add 11-language translations for Ecovacs system telemetry.
- Preserve individual floor names across all 11 ioBroker languages.

### 0.10.120 (2026-12-07)

- Add object name translations for all 11 supported ioBroker languages.
- Translate 185 object labels, including authentication and connection states.
- Add regression tests for multilingual object names and translation completeness.

### 0.10.119 (2026-12-05)

- Add German and English translations for ioBroker object names.
- Add regression tests for multilingual object names.
- Reduce npm package size by excluding TypeScript sources and tsconfig.json.

Earlier releases are documented in [CHANGELOG_OLD.md](CHANGELOG_OLD.md).

## Dependency security

See [dependency security checks](doc/DEPENDENCY_SECURITY.md) for the tested
versions, audit results and remaining hardware/CI validation. `npm run
test:security:all` checks the development dependency tree. This is an audit
snapshot, not a guarantee that no vulnerabilities exist. The older protocol
sources are locally maintained so that models such as DEEBOT 900 remain
available for testing.

## License

Copyright (c) 2026 Thomas H. (helfi9999@gmail.com). Distributed under **GPL-3.0-only**;
see [LICENSE](LICENSE). Original MIT notices for the earlier map project and
the Ecovacs adapter reference are preserved in [licenses](licenses).

This adapter uses Sascha Hölzel's GPL-licensed `ecovacs-deebot.js` library.
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for component origins,
retained notices, source availability and the original project icon.

This is an independent community project, not an official Ecovacs product.

### 0.10.128-beta.3

Experimental T80 and X9 OMNI improvements:

- Serialize map projection independently for each robot.
- Store floor signatures only after successful projection.
- Harden V2 cleaning status processing.
- Preserve valid cleaning types in incomplete status reports.
- Add experimental FreeClean room commands for T80.
- Preserve room identifier zero.
- Improve cleaning status classification.
- Extend position polling for additional cleaning modes.
- Prevent driving trails from mixing different floors.
- Add optional privacy-preserving status diagnostics.
- Add 23 automated regression tests.

Hardware validation of the new fixes remains pending.
Native V2 driving trace processing is not implemented.
The ioBroker-specific installation issue remains under investigation.

### 0.10.128-beta.4

Experimental WorkState integration for T80 and X9 OMNI:

- Add GetWorkState command and MQTT response processing.
- Decode robot state and pause information.
- Prefer valid WorkState reports over conflicting legacy reports.
- Restore legacy status processing after 75 seconds.
- Preserve existing dock and cleaning completion safeguards.
- Add WorkState diagnostics.
- Validate continuous driving trails, pause and resume.
- Validate returning, charging and delayed cleaning completion.
- Add 25 automated regression and integration tests.

Actual WorkState hardware compatibility remains unconfirmed.
Native V2 driving trace processing is not implemented.
The ioBroker-specific installation issue remains open.

### 0.10.128-beta.5

- Prevent conflicting legacy charge telemetry during valid WorkState reports.
- Reset stale charging status during cleaning, pause and return.
- Add normalized WorkState station diagnostics.
- Preserve existing driving trail and cleaning completion safeguards.
- Add six automated regression tests.

Continuous driving trails were confirmed on a T80 OMNI with beta 4.
Further hardware validation of runtime status is required.
Native V2 driving trace processing remains unimplemented.
The ioBroker-specific installation issue remains open.


### 0.10.128-beta.6

- Recognize returning from WorkState station activity.
- Integrate automatic dust emptying, mop washing and drying.
- Calculate remaining drying time.
- Preserve driving trails during intermediate station cycles.
- Suppress conflicting legacy station reports.
- Retain legacy fallback and model-specific safeguards.
- Add 21 automated regression and integration tests.

Hardware validation of the new station integration remains pending.
Live position latency, configurable map colors and cleaning type
require further investigation.
Native V2 driving trace processing remains unimplemented.

### 0.10.128-beta.7

Experimental T80 and X9 OMNI update.

- Process explicit WorkState washing and drying reports when the dock position is delayed.
- Close the trail after a return, wash and confirmed final drying. Preserve intermediate cycles.
- Add numeric error diagnostics for supported models when map diagnostics are enabled.
- Add per-robot trail, room opacity, border and label settings under `devices.<robot>.appearance`.
- Customize room fill and border using `rooms.<id>.color` and `rooms.<id>.borderColor`.
  Use #RRGGBB or clear the value to restore automatic colors. Colors are stored per floor.
- Configure `outlineColor`, `outlineWidth`, `blockLineColor` and `blockLineWidth`.
  Width 0 hides a line without changing the map or robot settings.
- Refresh inactive floor images on appearance changes and translate new appearance controls.
- Remove redundant customWaterAmount validation. The integer range remains 0 to 50.
- Stop repeated idle reports from extending position polling indefinitely.
- Skip trail jitter during stationary washing or drying after return or at the dock.
- Use a recent detailed cleaning report for missing statistics mode during confirmed cleaning.
- Request errors during T80/X9 runtime polling and avoid an artificial initial all-clear.
- With diagnostics enabled, log statistics updates and slow map projection (at least one second).

Hardware and VIS2 validation is pending, including both tank warnings and long-running delays.
The trail still uses position samples. Native V2 trace decoding is not included.

### 0.10.128-beta.8

- Display rectangular T30 virtual walls as dashed red zones in SVG and HTML on supported floors without mop-only zones. Map diagnostics can stay disabled.
- Merge identical pending map updates per robot while preserving position and floor changes.
- Clear stale descriptions when a different error code arrives without a new message.

Automatic carpet rendering remains open. Missing station alerts and long-running delays still need hardware verification.
