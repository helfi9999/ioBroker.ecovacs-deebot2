# Included legacy protocol sources

These are modified, private source copies, not new releases by their upstream
maintainers. PROVENANCE.json records the original and distributed SHA-256
hashes of every included upstream file. The original npm archives used for
comparison were ecovacs-deebot 0.9.6-beta.12, simple-xmpp 2.3.1 and
node-xmpp-client 3.2.0.

- ecovacs-deebot: GPLv3, Copyright (c) 2025 Sascha Hölzel; original README,
  LICENSE.txt, model catalogue, countries and public protocol certificate retained.
- simple-xmpp: MIT, Copyright (c) 2011 Arunoda Susiripala; original source notice
  also reproduced as LICENSE.
- node-xmpp-client: MIT as declared upstream. Package metadata and source notices
  retained. Its npm archive has no standalone copyright notice; LICENSE
  reproduces the declared MIT terms without assigning a new individual owner.

Local changes:

1. The Ecovacs XML transport imports the included simple-xmpp source.
2. simple-xmpp imports the included node-xmpp-client source.
3. The client's BOSH implementation uses @cypress/request instead of request.
4. Package metadata reflects the updated dependencies, is marked private and
   omits upstream development/publish scripts.
5. The SDK's optional native-canvas raster renderer is disabled. This adapter
   uses its own SVG renderer; raw room geometry and map data remain available.

No protocol stack has been removed. The code for MQTT/XML, XMPP/XML and
MQTT/JSON remains included. The model catalogue retains the original model
information; retaining a catalogue entry is not a hardware compatibility claim.

The adapter's root package.json declares the actual, updated dependencies.
Runtime corrections do not depend on root-only npm overrides or edits to a
user's node_modules. Browser bundles, examples and unused upstream logo assets
are not included. See ../THIRD_PARTY_NOTICES.md and ../doc/DEPENDENCY_SECURITY.md.

## Node.js built-in module imports

On 2026-11-18, imports of Node.js built-in modules in 10 included
vendor JavaScript files were updated to use explicit `node:` prefixes.

Affected modules include crypto, fs, events, path, url, tls,
child_process and buffer.

This change does not intentionally alter the Ecovacs or XMPP
protocol logic. The original upstream SHA-256 values remain
unchanged in PROVENANCE.json; the distributed SHA-256 values
were updated for the affected files.

Compatibility must be verified through the adapter's automated
tests and subsequent hardware testing.

## Native canvas cleanup

On 2026-12-13, the previously disabled native canvas raster renderer
was removed from mapInfo.js and mapTemplate.js.

- No native canvas dependency or installer is required.
- The legacy map image classes remain available for compatibility.
- Legacy PNG generation continues to return null.
- Room geometry and map metadata remain available.
- The LZMA map decompression implementation remains unchanged.
- The adapter continues to use its own SVG renderer.
- Original upstream SHA-256 values remain unchanged.
- Distributed SHA-256 values were updated in PROVENANCE.json.

Automated regression tests and hardware validation are required
before releasing these changes.

## Legacy logging cleanup

On 2026-12-13, the legacy vendor logging was simplified.

- Removed NODE_ENV-dependent development logging.
- Retained legacy logging interfaces for compatibility.
- Disabled uncontrolled MQTT JSON payload logging.
- Retained regular logging functions without colored output.
- Removed the direct chalk dependency.
- MQTT message processing remains unchanged.
- Original upstream SHA-256 values remain unchanged.
- Updated distributed SHA-256 values for the modified files.
- Added automated logging and MQTT regression tests.


## T80 OMNI protocol compatibility

Local protocol changes prepared on 2026-12-14:

- Use GetMapSet_V2 for room lists on T80 device classes
  02qwum, 9eamof and k8qkc7.
- Validate room identifiers and V2 room-list responses.
- Reject malformed room lists without replacing valid room data.
- Handle concurrent and repeated V2 responses.
- Preserve room names, room types and cleaning preferences when
  subsequent room-detail responses omit these fields.
- Normalize identifier comparisons in map lookups and queues.
- Preserve valid cleaning preferences when individual values are missing.
- Add a ten-second timeout for missing T80 room-detail responses.
- Use clean_V2 for T80 pause, stop and resume commands.
- Support customAmount in T80 water information reports and commands.
- Retain the existing waterLevel command for compatibility.
- Reject invalid custom water amounts using a provisional range of 0-50.
- Preserve original upstream SHA-256 values.
- Update distributed SHA-256 values in PROVENANCE.json.
- Add automated protocol and regression tests.

The new command variants, room-detail timeout and custom water amount
range require hardware validation. Automated tests do not establish
full T80 firmware compatibility.

No new upstream release or hardware compatibility guarantee is implied.

## X9 PRO OMNI map compatibility

Extend the experimental V2 room-list workflow to device classes
ilt3k8 and lwmdoj, which inherit V2 support from the DEEBOT X2.

Apply room metadata preservation, cleaning preference validation
and room-detail timeouts to these X9 devices.

Existing X9 control commands and water settings remain unchanged.
Hardware compatibility must be confirmed by the X9 tester.

## Beta 2 map diagnostics

Add structured diagnostic information for V2 map responses,
including parser results, room counts and request matching.

Diagnostic output excludes room names, map coordinates,
raw payloads and actual map identifiers.

These changes are intended to identify the remaining map
integration issue without changing successful robot controls.

## V2 map geometry integration

Experimental T80 and X9 map support includes:

- Native ZSTD decompression when supported by Node.js.
- Existing LZMA decompression retained.
- Version 1 contour decoding.
- Separate room metadata and geometry processing.
- Map and room identifier matching.
- Partial map inventory events.
- Explicit V2 contour requests.

The implementation is validated using synthetic protocol
fixtures. Actual hardware compatibility remains unconfirmed.

## Beta 3 status and room command improvements

- Defensive handling of incomplete CleanInfo payloads.
- Preserve known cleaning types and status values.
- Experimental FreeClean routing for T80 model identifiers
  02qwum, 9eamof and k8qkc7.
- Existing X9 room command routing remains unchanged.

T80 hardware compatibility and cleaning repetition handling
require further validation.

## Beta 4 WorkState integration

- Add getWorkState command support.
- Decode WorkState responses and notifications.
- Normalize robot activity and pause information.
- Keep robot and station activity separate in the decoder.
- Restrict experimental decoding to supported T80 and X9
  model identifiers.
- Retain existing legacy status handling.

Hardware validation remains pending.
