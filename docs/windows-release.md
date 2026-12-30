# Windows release and signing

[README](../README.md) · [Changelog](../CHANGELOG.md) · [Build instructions](../CONTRIBUTING.md#building-the-portable-windows-desktop-edition-exe)

## Public demo

The [Windows MVP Demo](https://github.com/alexisvalentino/CrucibleFishSwarm/releases/tag/v1.0.2) is the public Windows download. It is an unsigned GitHub prerelease and includes the portable EXE, installer, and checksums. Windows may show an unknown-publisher or SmartScreen warning. The checklist below is for a future signed release.

## Publisher signing

Use a public-trust code-signing identity registered to the intended publisher. Options include a CA-issued code-signing certificate backed by a hardware token or a managed signing service such as Microsoft Artifact Signing, subject to eligibility. Git commit signing and self-signed certificates are not substitutes for publisher Authenticode signing.

Configure the signing identity and a trusted RFC 3161 timestamp server in the Windows build environment. Keep signing credentials and certificate passwords in the signer or CI secret store. Configure electron-builder to sign during packaging so the installer, portable wrapper, and app binaries it packages are signed, and use `--config.forceCodeSigning=true` for the production package build so missing signing configuration is fatal. Use the signing service's documented electron-builder or SignTool integration. Verify the signature on the bundled Python executable as well; if the selected integration does not sign that resource, sign it before packaging.

## Release checklist

1. Pick an unused version and update the project and desktop manifests and lockfiles. Keep the public demo tag pinned so its download links and source snapshot remain stable.
2. Run type checks, the source test suite, and provider fixture tests. Check live provider connections and web search on the direct APIs with release credentials; keep custom gateway web search labeled experimental.
3. Build from the release commit with locked dependencies and signing enabled. Verify both final EXEs and the extracted application and Python payloads. For every signed executable, use `Get-AuthenticodeSignature` and `signtool verify /pa /all /v <file>` to confirm a valid chain, the expected publisher, and a trusted timestamp. A local signature check does not guarantee immediate SmartScreen reputation.
4. Test install, launch, uninstall, and portable launch on a clean Windows machine. Check the bundled project MIT license and third-party notices. Compute SHA-256 hashes from the final signed files.
5. Create a GitHub Release for the new tag from the exact release commit. Attach both signed EXEs, checksums, and the changelog. Do not publish the unsigned smoke-test binaries under the release tag.
