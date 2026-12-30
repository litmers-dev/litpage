# Maintaining Litpage

## Triage and review

Check new issues and pull requests regularly. Aim to give an initial response within seven days.

Assign one review status label at a time. Follow the [contributor review statuses](CONTRIBUTING.md#track-review-status).

- `waiting-on-review` when a maintainer needs to review a new item or an update.
- `waiting-on-author` when the contributor needs to respond or make changes.
- `blocked` when work depends on another issue, pull request, or decision. Once unblocked, switch to the label for whoever acts next.

Ask contributors to open an issue before starting a feature and agree on scope before building a large one. Review pull requests for scope, correctness, and relevant tests. Update the label as responsibility shifts.

## Review every pull request independently

Every pull request, including a maintainer's own, needs a correctness and security review from someone, or a separate review agent, that didn't write it. Merging a change to anything other than docs deploys it, so this review is the last check.

Treat code from outside as untrusted until you have read it. Do the checks below before approving its CI run or running it on your machine.

- Read the full diff, including long lines, generated files and lockfiles. Reject binaries and minified code you can't review.
- Look for hidden characters, encoded strings, new network calls, command execution, and reads of environment variables or files that the change doesn't need.
- Take extra care with `.github/`, dependencies, install scripts, the `Dockerfile`, build configuration, `scripts/`, authentication and permissions.
- Ask for unrelated changes to be split out. Don't merge what the description doesn't explain.
- Merge only the commit you reviewed (`gh pr merge --match-head-commit <sha>`). If new commits arrive, review those first.

## Merge

Make all changes to `main` through pull requests. Branch protection requires one approving review and passing `typecheck` and `test` checks. Once those requirements are met, squash merge by default.

## Credit contributors

When you merge an external contribution or ship a fix based on a report, add or update the contributor card in the same PR or the next one. Add contributors from public PRs and issues directly, respecting requests to skip the card or use a different name. For a private report, ask the reporter whether they want public credit and what name to use before adding them. Link their profile if there is no public PR or issue for the work.

```sh
node scripts/contributors/build.mjs add <login> --kind security --did "Describe the contribution" --link <GitHub-URL>
```

Use `--name` for a contributor’s preferred display name. Keep `--did` to one line of English with up to 48 characters. Review the JSON, both README blocks and generated assets together. To update a cached avatar, run `node scripts/contributors/build.mjs --refresh`.

Add a `Co-authored-by: Name <email>` trailer to the squash commit or fix commit that incorporates the contribution. Use the contributor’s GitHub noreply address or an address they agree to publish. For private reports, confirm which credit they want before adding it to a commit or release note.

After merging, thank the contributor and say what their work improved. For example:

> Thanks for catching the empty state. Your report helped us make it clear when a filter hides every result. Your contributor card is in the README.

## Closing replies

Close unsolicited large feature PRs and suggest publishing the work as a separate community project. When closing a proposal, adapt the reply to the discussion and post it before closing.

### Unsolicited large feature

```markdown
Thanks for putting this together. Large features need an issue and agreement on scope before implementation. We'd welcome this work as a separate community project. See our [feature contribution guidelines](https://github.com/litmers-dev/litpage/blob/main/CONTRIBUTING.md#propose-a-change). We're closing this PR.
```

### Out of scope

```markdown
Thanks for the proposal. [Explain why this falls outside what the core team can maintain.] See our [feature contribution guidelines](https://github.com/litmers-dev/litpage/blob/main/CONTRIBUTING.md#propose-a-change). We're closing this proposal.
```

### Duplicate or already resolved

```markdown
Thanks for flagging this. [Explain where this is already tracked or how it was resolved.] See [the existing issue or fix](LINK). We're closing this thread.
```

## Stale issues and pull requests

Issues and pull requests are marked stale after 30 days without activity and closed after 14 more days of inactivity. An update clears the stale label and restarts the timer. Issues labeled `good first issue` or `help wanted` stay open. See the [daily stale workflow](.github/workflows/stale.yml).

## Releases

Litpage has no tags or releases yet. Follow SemVer and increment the major version for breaking changes, the minor version for backward-compatible features, and the patch version for backward-compatible fixes.

1. Check out the reviewed commit from `main` after its required checks pass. Create an annotated tag and push it to GitHub.

   ```sh
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin vX.Y.Z
   ```

2. In GitHub Releases, select the tag and click **Generate release notes**. Keep the **New Contributors** section when GitHub generates it. Add credit for people the generated notes missed, including accepted reports and first contributions made outside a PR. Review the main changes and add any breaking changes or migration steps, then publish the release manually.

## Security and ownership

Prioritize reports filed through GitHub private vulnerability reporting. Follow [SECURITY.md](SECURITY.md) when handling them.

The current maintainer is Yeongjun Yoo ([@yeongjunyoo](https://github.com/yeongjunyoo), and [@yeongjun-cigro](https://github.com/yeongjun-cigro) for work at Litmers). Both accounts are listed in [CODEOWNERS](.github/CODEOWNERS). Update that file when adding a maintainer.
