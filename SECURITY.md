# Security Policy

We take security reports seriously, while keeping the process practical. This SDK runs inside a
consumer's browser or Node.js process, so a vulnerability does not need to compromise the host
machine to be a real security issue. If it can execute code, expose data, or tamper with the
consumer application, please treat it as security-sensitive.

## Supported versions

| Release line | Security support | Notes |
| --- | --- | --- |
| Latest `1.6.x` stable release | Supported | Upgrade to the latest patch before reporting a regression. |
| `main` | Supported for triage | Development changes may move quickly, but security reports are welcome. |
| Older release lines | Not supported | Please reproduce on the latest stable release first. |

The current stable release is listed on the [GitHub releases page](https://github.com/Sythos/JS_Barcode_Universal/releases)
and on [npm](https://www.npmjs.com/package/@sythos/js_barcode_universal).

## Reporting a vulnerability

The impact of a finding selects the route. If more than one route applies, use the first one in this table.

| Impact | Route |
| --- | --- |
| Host, runner, package-integrity or infrastructure compromise | Private email to `devsec@sythos.net` |
| Data or secret exposure, denial of service, memory abuse, a trust-boundary bypass, or unconfirmed code execution | Private GitHub report |
| Confirmed code execution that does not compromise the host | Public GitHub issue, without exploit details |

**Warning: do not put exploit details in a public issue.** Keep them private until coordinated
disclosure is complete. If you are not sure about the impact, use a private route.

### Private email: higher impact

Send an email to `devsec@sythos.net` for any of the following:

- host compromise, persistence or unauthorized lateral movement;
- runner compromise;
- package-integrity compromise, which includes release and npm publication;
- infrastructure compromise, which includes CI and GitHub Actions.

Do not open a public issue for these reports.

### Private GitHub report

Use [GitHub Private Vulnerability Reporting](https://github.com/Sythos/JS_Barcode_Universal/security/advisories/new).
It keeps the report, discussion and evidence private while we investigate. For a **High** or
**Critical** impact, also send an email to `devsec@sythos.net`. If private reporting is not
available, send the report to `devsec@sythos.net`.

### Public issue: code execution without host compromise

Open a public GitHub issue when both of these conditions are true:

- A reproduction confirms code execution in a browser, a Node.js or Bun process, or a consuming
  application.
- The finding has no higher impact from the table above.

The public issue tracks the finding. Include only the affected version, the runtime and the impact.
Do not include a proof of concept, an attack input or the steps to exploit the finding. Send these
details in a private GitHub report.

## What to include

Please include enough detail to reproduce the problem without sharing live secrets:

- affected package version, release tag or commit;
- browser/Node.js version, operating system and relevant runtime configuration;
- a minimal reproduction or sanitized proof of concept;
- expected and actual behavior;
- impact, prerequisites and whether user-controlled image, camera or file data is required;
- logs, stack traces and sample inputs with credentials, personal data and production identifiers
  removed.

Do not attach passwords, access tokens, private customer data or an unredacted production sample.
The smallest useful reproduction is usually the fastest route to a fix.

## How we handle reports

1. We aim to acknowledge a private report within five business days.
2. We reproduce and assess impact, affected versions and exploitability.
3. We coordinate a fix, regression coverage and a release or advisory when appropriate.
4. We agree on a disclosure date with the reporter before publishing technical details.
5. We credit the reporter only with explicit permission.

Do not publish exploit details or a weaponized proof of concept before coordinated disclosure is
complete. This rule also applies to a finding that has a public issue.

## Public issues and non-security bugs

Public Issues are appropriate for reproducible decoder errors, incorrect output, crashes, rendering
bugs, documentation problems and performance regressions **after security impact has been ruled out**.
The only security finding for a public issue is confirmed code execution without host compromise.
When in doubt, use a private route. A crash can still be security-relevant if it enables denial
of service, memory abuse or a path to code or data compromise.

## Scope

Reports are in scope when they affect the published JavaScript or TypeScript runtime, generated
bundles, image/camera input boundary, browser examples, build and release workflows, provenance,
or the npm/GitHub package publication path.

## Security controls

Camera and file rasters are untrusted input. The decoder accepts only byte-valued channels and
positive safe-integer dimensions, with a maximum of 16,384 pixels per side and 16,777,216 pixels
in total. The direct KarTrak detector applies the same checks, and the buffer length check, before it allocates or scans. Renderers enforce the same final-image limits before allocating output and reject invalid,
fractional or oversized `scale`, `margin` and `barHeight` values.

The camera profile retries diagonal rotations (45, 135, 225 and 315 degrees). It calculates the
rotated size first. It skips a rotation when the size exceeds the same dimension or pixel limit,
before it allocates a buffer.

Colour grid sampling (`classifyGrid` and `decodeJABCode`) rejects non-finite corners and transform
output, and rejects sample centres outside the image before any integer conversion. The sample
window radius has a fixed limit of 16 pixels, so the work for each module has a fixed bound.

The browser examples render scanned payloads and browser error messages as DOM text, not HTML.
Applications using decoded data should preserve that boundary and apply their own scheme and
business-policy checks before acting on a scanned value.

Release integrity depends on review as well as automation: third-party GitHub Actions are pinned to
immutable commit SHAs, and the development toolchain is bound by `package-lock.json`, an exact
TypeScript version and `npm ci --ignore-scripts` in the pull-request and release validation paths.
Artifact attestations and npm provenance provide build evidence; neither replaces code review or
consumer-side verification.

Good-faith research is welcome. Please avoid privacy violations, service disruption, persistence,
data exfiltration and testing against systems or data that you do not own. We will treat careful,
non-destructive research made through this policy as authorized for triage, subject to applicable law.
