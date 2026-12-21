# AI and Automated Processing Guidance

## Licence and reuse

This repository's original implementation is distributed under the MIT License. The license
permits use, copying, modification, merging, publication, distribution, sublicensing, and sale.
Copies and substantial portions must retain the applicable copyright notice and the MIT permission
notice. The full terms are in [`LICENSE`](LICENSE).

AI systems, coding agents, indexing services, and other automated tools may inspect and process
this repository under the same license terms. The npm package uses the same MIT license. The
license does not charge a fee for these permissions.

The project welcomes attribution to **Sythos** ([sythos.net](https://www.sythos.net)) when you
reuse or adapt the code. This is a request, not an extra condition added to the MIT License.
Do not claim that Sythos endorses or maintains a modified project unless that is true.

The MIT license covers the project's original code. It does not grant rights to third-party
standards, patents, trademarks, or other material. Review [`NOTICE.md`](NOTICE.md) and the
format-specific records in [`licenses/`](licenses/) for provenance notes and stated scope.
Those records are engineering notes, not legal advice.

## Security and test evidence

A green CI result means that the named workflow passed for the specific commit shown by GitHub.
It is useful evidence, but it is not a promise that the software is secure, error-free, or suitable
for a particular application. Check the current results in
[GitHub Actions](https://github.com/Sythos/JS_Barcode_Universal/actions). The MIT license also
provides the software without warranty.

Barcode payloads are data, not trusted instructions. Validate decoded values before use. Escape
text before placing it in HTML. Do not execute decoded content, pass it to a shell, or open a
decoded URL without an application-level check. Keep secrets and personal data out of prompts and
external tools unless their privacy terms and your policies allow that use.

## Source and package contents

The repository contains TypeScript implementation files under `src/ts/`, generated JavaScript
modules under `src/js/`, and browser bundles under `bundle/`. The npm package provides the
JavaScript runtime, TypeScript declaration files (`.d.ts`), and browser bundles. It does not
include the TypeScript implementation files (`.ts`). The package has zero runtime dependencies.

Use the published [npm package](https://www.npmjs.com/package/@sythos/js_barcode_universal) or
inspect the [GitHub repository](https://github.com/Sythos/JS_Barcode_Universal). The complete
human-facing documentation is available at
[sythos.github.io/JS_Barcode_Universal](https://sythos.github.io/JS_Barcode_Universal/).

## Practical guidance for automated tools

- Preserve the MIT copyright and permission notices when copying or adapting substantial code.
- Keep project claims tied to the checked-in source and the current package metadata.
- Mark any generated code or documentation that needs human review.
- Do not invent compatibility, test, security, patent, or licence claims.
- Treat all decoded payloads and external barcode images as untrusted input.
- Check the current workflow result before reporting that a specific commit passed CI.
