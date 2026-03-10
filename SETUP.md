# diffscope Setup Guide

## Prerequisites

1. **Node.js >= 18**
2. **Claude CLI** — installed and authenticated (Claude Code)
3. **GitHub CLI (`gh`)** — installed and authenticated

## Install

```bash
npm install
npm run build
```

## Basic Usage

```bash
node dist/cli.js https://github.com/owner/repo/pull/123
```

Pipe to a file:

```bash
node dist/cli.js https://github.com/owner/repo/pull/123 > review.md
```

## GitHub CLI Setup

### Single account

```bash
brew install gh
gh auth login
```

Follow the prompts — pick GitHub.com, choose browser auth, done.

### Multiple accounts

Login to each account one by one:

```bash
gh auth login    # login as your-personal-account
gh auth login    # login as your-work-account
```

Verify both are saved:

```bash
gh auth status
```

You'll see something like:

```
github.com
  ✓ Logged in to github.com account personal-user (keyring)
  - Active account: true

  ✓ Logged in to github.com account work-user (keyring)
  - Active account: false
```

## Multi-Account Configuration

If you work with repos across different GitHub accounts, create a `.env` file in the diffscope project root (copy from `.env.example`):

```bash
cp .env.example .env
```

### CLAUDE_CONFIG_DIR — Claude CLI profile

If you have multiple Claude CLI profiles (work/personal), set this to the config directory for the profile diffscope should use.

To find yours, check your shell alias:

```bash
alias cw    # → CLAUDE_CONFIG_DIR=/Users/you/.claude-work claude
```

Then in `.env`:

```env
CLAUDE_CONFIG_DIR=/Users/you/.claude-work
```

Without this, diffscope uses the default Claude profile. If that profile isn't logged in, you'll get "Not logged in" errors.

### GH_ACCOUNT — Auto gh profile switching

Set this to the GitHub username that can access the repos you're reviewing. diffscope will automatically run `gh auth switch -u <account>` before fetching PR data.

```env
GH_ACCOUNT=your-work-username
```

This means you don't need to manually run `gh auth switch` before each review.

### GH_HOST_ALIAS — SSH host alias for cloning

If you have multiple SSH keys configured in `~/.ssh/config` for different GitHub accounts, set this to the host alias that should be used when cloning the repo.

**Example `~/.ssh/config`:**

```
Host github.com-personal
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_ed25519_personal

Host github.com-work
  HostName github.com
  User git
  IdentityFile ~/.ssh/id_ed25519_work
```

**Then in `.env`:**

```env
GH_HOST_ALIAS=github.com-work
```

diffscope will clone using `git@github.com-work:owner/repo.git` instead of the default, so the correct SSH key is used.

### Using both together

For a full multi-account setup, set both:

```env
GH_ACCOUNT=work-user
GH_HOST_ALIAS=github.com-work
```

- `GH_ACCOUNT` handles API authentication (fetching PR metadata and diffs)
- `GH_HOST_ALIAS` handles SSH authentication (cloning the repo)

Both should point to the same GitHub account.

## Example `.env`

```env
# Claude work profile
CLAUDE_CONFIG_DIR=/Users/you/.claude-work

# Review repos from your work account
GH_ACCOUNT=ahmad-work
GH_HOST_ALIAS=github.com-work
```

## Switching between accounts

Just update the `.env` file when you need to review repos from a different account. Or override via environment variables:

```bash
GH_ACCOUNT=personal-user GH_HOST_ALIAS=github.com-personal node dist/cli.js https://github.com/my-repo/pull/5
```

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Review completed |
| 1 | Invalid arguments or URL |
| 2 | `gh` not found, not authenticated, or account switch failed |
| 3 | PR not found or clone failed |
| 4 | Claude CLI not found or not authenticated |
| 5 | All review lenses failed |
