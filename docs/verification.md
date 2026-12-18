# GitRun 0.2.0 compatibility checks

The [28 fixtures](../tests/matrix.json) use synthetic values. The comparison runs the 0.1 parser at commit 2fa922b and the 0.2 importer against the same inputs. The local runtime test executes only the eligible 0.2 cases on Docker Desktop. It checks HTTP on the web service and tears down the isolated project after each case.

| Group | 0.1 parsed | 0.2 parsed | 0.2 HTTP OK |
| --- | ---: | ---: | ---: |
| Single service | 5/5 | 5/5 | 5/5 |
| Variables | 0/5 | 5/5 | 5/5 |
| Linked files and escaped dollars | 0/5 | 5/5 | 5/5 |
| Two services | 5/5 | 5/5 | 5/5 |
| Busy host port | 3/3 | 3/3 | 3/3 |
| Disallowed configurations | 0/5 | 0/5 | skipped |

The fixtures reuse nginx:alpine, including the second service in multi-service cases. The results describe this corpus. They do not estimate success across GitHub. The old parser accepted the busy-port examples without checking host availability. Missing required input is a separate negative test.

Run the offline matrix with `npm test`. With Docker Desktop and free test ports (8080, 8081, 18880–18885 and 19900–19919), opt in to the runtime test using `cargo test --release --locked --manifest-path src-tauri/Cargo.toml real_matrix -- --ignored --nocapture`. The test may pull nginx:alpine. To run only the public GitHub check use the same command with `github_live` in place of `real_matrix`. These integration cases are excluded from regular CI to avoid dependence on Docker Desktop and upstream repository changes.

## Release procedure

1. Check the version and package inputs, push the release commit and tag that commit with its exact version. The Windows tag build tests the app and produces the unsigned candidates.
2. Review the tag, workflow and build provenance. In a clean checkout of the tagged commit, run `./scripts/release.ps1 -Mode Sign -Run <run-id> -Thumbprint <MSIX-signing-thumbprint> -KeyStore <external-test-keystore>` in PowerShell 7.4+ with the original local signing identities, GitHub CLI, JDK and SDKs. The keystore password file stays beside the keystore. Keep both outside Git. Do not run signing scripts from unreviewed branches.
3. The script validates the signatures and payloads, uploads a draft and dispatches the verification workflow on main. The job checks the tag commit, CI candidates, pinned signing certificates and download digests before publishing. No signing keys enter the runner. Independent rebuilds can differ. Compare downloads against the exact signed artifacts.

MSIX package integrity and installation are separate checks. MSIX installation has not been tested.
